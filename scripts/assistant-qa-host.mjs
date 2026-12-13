// This runner intentionally cannot select another profile, account, host or deployment.
import { createClient } from "@supabase/supabase-js";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { loadQA } from "../tests/cloud/profile.ts";
import { assistant, AssistantError } from "../lib/server/assistant.ts";
import {
  endpoint,
  port,
  seal,
  unpack,
  pairing,
} from "../plugins/fieldwork-qa/scripts/channel.mjs";

process.env.FIELDWORK_QA_PAIR = "regression";
const qa = loadQA();
const db = createClient(qa.url, qa.key, {
  auth: {
    persistSession: false,
    detectSessionInUrl: false,
    autoRefreshToken: false,
  },
});
const session = await db.auth.signInWithPassword(qa.credentials("B"));
if (session.error || session.data.user?.email !== qa.credentials("B").email)
  throw Error("qa_auth_failed");
const key = randomBytes(32),
  recent = new Map();
let inFlight = 0;
const server = createServer(
  { maxHeaderSize: 4096, requestTimeout: 15000, headersTimeout: 10000 },
  async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const reject = (status = 403) => {
      res.writeHead(status);
      res.end();
    };
    if (
      req.socket.remoteAddress !== "127.0.0.1" ||
      req.headers.host !== endpoint ||
      req.headers.origin ||
      req.headers["sec-fetch-site"] ||
      req.method !== "POST" ||
      req.url !== "/v1/assistant" ||
      req.headers["content-type"] !== "application/octet-stream" ||
      !(
        Number(req.headers["content-length"]) > 0 &&
        Number(req.headers["content-length"]) <= 69000
      )
    )
      return reject();
    let nonce, input;
    try {
      let raw = "";
      for await (const buf of req) {
        raw += buf.toString("ascii");
        if (raw.length > 69000) throw Error();
      }
      const frame = unpack(key, "qa:request", raw);
      const now = Date.now();
      for (const [k, v] of recent) if (v < now) recent.delete(k);
      nonce = frame.nonce;
      input = frame.input;
      if (
        typeof nonce !== "string" ||
        nonce.length !== 36 ||
        !Number.isSafeInteger(frame.time) ||
        Math.abs(now - frame.time) > 30000 ||
        recent.has(nonce) ||
        recent.size >= 120 ||
        inFlight >= 3
      )
        return reject();
      recent.set(nonce, now + 65000);
    } catch {
      return reject();
    }
    inFlight++;
    let out;
    try {
      const data = await assistant(db, input);
      out = { ok: true, environment: "fieldwork-qa", data };
    } catch (e) {
      out = {
        ok: false,
        error: e instanceof AssistantError ? e.message : "request_failed",
      };
    } finally {
      inFlight--;
    }
    res.writeHead(200, { "Content-Type": "application/octet-stream" });
    res.end(seal(key, "qa:response:" + nonce, out));
  },
);
server.on("error", () => {
  console.error("QA host could not bind.");
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  try {
    pairing(key);
  } catch {
    server.close();
    console.error("QA pairing failed");
    process.exitCode = 1;
    return;
  }
  console.log(
    "Fieldwork QA assistant ready on loopback. This session lasts at most 8 hours.",
  );
  process.send?.("ready");
  setTimeout(() => server.close(), 8 * 3600000).unref();
});
if (process.send) process.on("disconnect", () => server.close());

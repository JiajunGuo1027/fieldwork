// Manual checkpoints, no scheduler. Local Netlify module with real regression
// QA A Auth + Postgres. One read-only device, zero work records. No owner
// session, password or plaintext credential is persisted or printed.
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, stat, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { profile, withQA } from "../qa-portal/profile.mjs";
import { portal } from "../cloud-assistant/portal.mjs";

const mode = process.argv[2];
const qa = profile();
const siteURL = "https://fieldwork-qa-assistant.netlify.app";
const now = () => new Date().toISOString();
const assert = (ok, code) => {
  if (!ok) throw new Error(code);
};
function protect(data, op) {
  const command =
    "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());[Console]::Out.Write([Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::" +
    op +
    "($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)))";
  const result = execFileSync(
    join(
      process.env.SystemRoot,
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    ),
    ["-NoProfile", "-NonInteractive", "-Command", command],
    {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      input: data.toString("base64"),
      timeout: 15000,
    },
  );
  return Buffer.from(result.toString(), "base64");
}
async function rpc(db, name, args = {}) {
  const { data, error } = await db.rpc(name, args);
  assert(!error, "qa_control");
  return data;
}
let renewals = 0;
const original = globalThis.fetch;
async function invoke(state, body) {
  if (body.action === "assistant") body.device = state.id.slice(0, 8);
  const url = siteURL + "/.netlify/functions/assistant";
  const req = new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: siteURL,
      "sec-fetch-site": "same-origin",
      ...(state.cookie ? { cookie: state.cookie } : {}),
    },
    body: JSON.stringify(body),
  });
  const r = await portal(req, state.site, state.config, "production");
  if (r.status !== 200) {
    const e = (await r.json()).error;
    throw Error(
      e === "sign_in"
        ? "check_login"
        : e === "device_inactive"
          ? "grant_inactive"
          : "qa_handler",
    );
  }
  const cookie = r.headers.get("set-cookie");
  assert(
    cookie?.includes("HttpOnly") &&
      cookie.includes("SameSite=Strict") &&
      cookie.includes("Secure"),
    "cookie_flags",
  );
  state.cookie = cookie.split(";")[0];
  return r.json();
}
async function run() {
  assert(
    process.platform === "win32" &&
      process.env.LOCALAPPDATA &&
      ["start", "check", "finish"].includes(mode),
    "arguments",
  );
  assert(qa.url === "https://mfpaslmieuhdradwvynv.supabase.co", "target");
  globalThis.fetch = async (url, options) => {
    const u = new URL(typeof url === "string" ? url : url.url || url.href);
    assert(u.origin === qa.url, "target");
    const response = await original(url, options);
    if (
      response.ok &&
      u.pathname === "/auth/v1/token" &&
      u.searchParams.get("grant_type") === "refresh_token"
    )
      renewals++;
    return response;
  };
  const folder = join(process.env.LOCALAPPDATA, "Fieldwork", "QA-Duration");
  const path = join(folder, "read-grant.dpapi");
  await mkdir(folder, { recursive: true });
  const save = async (s) => {
    const temp = path + "." + randomUUID();
    await writeFile(temp, protect(Buffer.from(JSON.stringify(s)), "Protect"), {
      flag: "wx",
    });
    await rename(temp, path);
  };
  const exists = await stat(path).then(
    () => true,
    (e) => {
      if (e.code !== "ENOENT") throw e;
      return false;
    },
  );
  let state = exists
    ? JSON.parse(protect(await readFile(path), "Unprotect").toString("utf8"))
    : null;
  if (mode === "start") {
    assert(!state || state.closed, "already_active");
    await withQA("A", async (db, user) => {
      const h = await rpc(db, "assistant_owner", { action: "list" });
      const w = await rpc(db, "workspace_snapshot");
      assert(
        h.mode === "off" &&
          !h.batches.some((b) => b.state === "pending") &&
          !w.tasks.length &&
          !w.blocks.length &&
          !w.projects.length,
        "not_empty",
      );
      const cred = qa.credentials("A"),
        site = randomUUID();
      state = {
        site,
        started: Date.now(),
        history: [],
        config: Buffer.from(
          JSON.stringify({
            key: qa.key,
            user,
            site,
            environment: "qa",
            emailHash: createHash("sha256").update(cred.email).digest("hex"),
            seal: randomBytes(32).toString("hex"),
          }),
        ).toString("base64url"),
      };
      await rpc(db, "assistant_owner", { action: "review" });
      try {
        const request = await invoke(state, {
          action: "login",
          agent: "Work",
          email: cred.email,
          password: cred.password,
        });
        const rows = await rpc(db, "assistant_devices");
        assert(
          rows.length === 1 &&
            rows[0].id.startsWith(request.code) &&
            rows[0].level === "pending",
          "pairing",
        );
        state.id = rows[0].id;
        await rpc(db, "assistant_devices", {
          action: "approve",
          target: state.id,
          permission: "read",
          valid_days: 1,
        });
        const active = await invoke(state, { action: "status" });
        assert(active.state === "read", "wrong_grant");
        state.started = Date.now();
        await save(state);
      } catch (e) {
        if (state?.cookie)
          await invoke(state, { action: "logout" }).catch(() => {});
        await rpc(db, "assistant_owner", { action: "off" });
        throw e;
      }
    });
  } else assert(state?.started && !state.closed, "not_active");
  if (mode === "finish") {
    await withQA("A", async (db) => {
      const grants = await rpc(db, "assistant_devices"),
        h = await rpc(db, "assistant_owner", { action: "list" });
      assert(
        h.mode === "review" &&
          !h.batches.some((b) => b.state === "pending") &&
          grants.every((g) => g.id === state.id),
        "changed",
      );
      if (grants.length)
        await rpc(db, "assistant_devices", {
          action: "revoke",
          target: state.id,
        });
      await invoke(state, { action: "logout" }).catch(() => {});
      await rpc(db, "assistant_owner", { action: "off" });
      assert((await rpc(db, "assistant_devices")).length === 0, "active");
    });
    await save({ closed: true, finished: now(), history: state.history });
    console.log(
      "PASS closed QA grant, assistant off and sealed test session removed",
    );
    return;
  }
  const response = await invoke(state, {
    action: "assistant",
    request: { action: "read", days: 1 },
  });
  assert(
    response.device?.state === "read" && response.result?.records.length === 0,
    "unexpected",
  );
  const row = {
    at: now(),
    elapsedSeconds: Math.floor((Date.now() - state.started) / 1000),
    status: 200,
    refreshSuccess: renewals,
  };
  state.history.push(row);
  await save(state);
  console.log(row);
}
run()
  .catch((e) => {
    const safe = [
      "arguments",
      "target",
      "already_active",
      "not_active",
      "not_empty",
      "changed",
      "unexpected",
      "qa_control",
      "qa_handler",
      "check_login",
      "grant_inactive",
      "cookie_flags",
      "pairing",
      "wrong_grant",
      "active",
    ];
    console.error(
      "QA session check stopped",
      safe.includes(e.message) ? e.message : "local_error",
    );
    process.exitCode = 1;
  })
  .finally(() => {
    globalThis.fetch = original;
  });

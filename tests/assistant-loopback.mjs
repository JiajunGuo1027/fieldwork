// Terminal-only QA transport. No live website, certificate override or test
// switch in a deployed module. Bind one ephemeral local socket. Only the QA
// origin literal in the two in-memory modules is changed for this run.
import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { Readable } from "node:stream";
import { qaSite } from "../qa-portal/project.mjs";

const qaHost = "https://fieldwork-qa-assistant.netlify.app";
const types = {
  css: "text/css",
  js: "text/javascript",
  html: "text/html",
  svg: "image/svg+xml",
};
const files = new Map([
  ["/", "index.html"],
  ["/app.js", "app.js"],
  ["/cloud.css", "cloud.css"],
  ["/style.css", "style.css"],
  ["/mark.svg", "mark.svg"],
]);
function localOrigin(text, host) {
  if (text.split(qaHost).length !== 2) throw Error("QA origin changed");
  return text.replace(qaHost, host);
}

async function loadPortal(host) {
  const url = new URL("../cloud-assistant/portal.mjs", import.meta.url);
  url.searchParams.set("loopback", new URL(host).port);
  const hooks = registerHooks({
    load(specifier, context, next) {
      const result = next(specifier, context);
      if (specifier !== url.href) return result;
      return {
        ...result,
        source: localOrigin(Buffer.from(result.source).toString(), host),
      };
    },
  });
  try {
    return (await import(url.href)).portal;
  } finally {
    hooks.deregister();
  }
}

export async function openTestGateway(site, cfg, forbidden) {
  const config = JSON.parse(Buffer.from(cfg, "base64url").toString());
  const restricted = site === qaSite;
  if (restricted
    ? !config.project || config.environment || config.site
    : config.environment !== "qa" || config.site !== site)
    throw Error("QA only");
  const headers = Object.fromEntries(
    (await readFile("qa-portal/public/_headers", "utf8"))
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((line) => {
        const i = line.indexOf(":");
        return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
      }),
  );
  const results = [];
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const host = "http://127.0.0.1:" + server.address().port;
  const close = () => {
    server.close();
    server.closeAllConnections();
  };
  let portal;
  try {
    portal = await loadPortal(host);
  } catch (e) {
    close();
    throw e;
  }
  server.on("request", async (req, res) => {
    try {
      if (req.headers.host !== new URL(host).host)
        return res.writeHead(403).end();
      const file = files.get(req.url);
      if (req.method === "GET" && file) {
        const folder = ["style.css", "mark.svg"].includes(file)
          ? "qa-portal"
          : "cloud-assistant";
        const data = await readFile(folder + "/public/" + file, "utf8");
        const body = file === "app.js" ? localOrigin(data, host) : data;
        return res
          .writeHead(200, {
            ...headers,
            "Content-Type": types[file.split(".").pop()] + "; charset=utf-8",
          })
          .end(body);
      }
      if (req.url !== "/.netlify/functions/assistant" || req.method !== "POST")
        return res.writeHead(404).end();
      const request = new Request(host + req.url, {
        method: req.method,
        headers: req.headers,
        body: Readable.toWeb(req),
        duplex: "half",
      });
      const r = await portal(request, site, cfg, restricted ? "qa-preview" : "production");
      const body = await r.text();
      if (forbidden.some((s) => body.includes(s))) throw Error("private");
      results.push({
        status: r.status,
        sameOrigin:
          req.headers["sec-fetch-site"] === "same-origin" &&
          req.headers.origin === host,
        private: r.headers.get("cache-control") === "private, no-store",
      });
      res.writeHead(r.status, Object.fromEntries(r.headers)).end(body);
    } catch {
      results.push({ status: 500 });
      res.writeHead(500).end();
    }
  });
  return { host, close, results };
}

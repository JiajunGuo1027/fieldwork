// Run against the isolated local bundle and the two existing synthetic accounts.
// This check does not submit a batch. Never include request bodies in errors.
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { profile, settings, withQA } from "./profile.mjs";

const { portal, origin, site } = await import(
  pathToFileURL(resolve(process.argv[2]))
);
const qa = profile();
const cfg = await settings();
const url = origin + "/.netlify/functions/assistant";
const read = { action: "read", day: "2026-12-15" };
let cookie = "";
function post(body, extra = {}, id = site, config = cfg) {
  return portal(
    new Request(url, {
      method: "POST",
      headers: {
        origin,
        "Sec-Fetch-Site": "same-origin",
        "Content-Type": "application/json",
        cookie,
        ...extra,
      },
      body: JSON.stringify(body),
    }),
    id,
    config,
  );
}
function ok(test, label) {
  if (!test) throw Error(label);
  console.log("PASS", label);
}
ok((await post(read, {}, "another-site")).status === 403, "site pin");
ok(
  (await post(read, { origin: "https://example.org" })).status === 403,
  "foreign origin",
);
ok((await post(read)).status === 401, "anonymous read");
ok(
  (await post({ action: "preview", titles: ["example"] })).status === 401,
  "anonymous write",
);
await withQA("A", async (db, other) => {
  const r = await db.rpc("assistant_context", { receipt_id: null });
  ok(
    !JSON.stringify(r.data).includes(
      JSON.parse(Buffer.from(cfg, "base64url")).project,
    ) &&
      (!r.error || r.error.message.includes("assistant_off")),
    "separate QA A access",
  );
  ok(
    (
      await post({
        action: "login",
        email: qa.credentials("A").email,
        password: "ignored",
      })
    ).status === 401,
    "QA A excluded by portal",
  );
});
const response = await post({ action: "login", ...qa.credentials("B") });
ok(response.status === 200, "normal B login");
const header = response.headers.get("set-cookie");
ok(
  ["HttpOnly", "Secure", "SameSite=Strict", "Max-Age=1800"].every((part) =>
    header.includes(part),
  ),
  "private short session",
);
cookie = header.split(";")[0];
try {
  const r = await post(read);
  const result = await r.json();
  ok(
    r.status === 200 &&
      result.project === "海岸观测" &&
      result.tasks.some(
        (t) =>
          t.title === "检查传感器数据" &&
          t.priority === "P1" &&
          t.minutes === 90,
      ) &&
      result.blocks.some((b) => b.start.endsWith("T10:00")),
    "real QA project, tasks and time block",
  );
  ok(
    !/sb_publishable_|access_token|refresh_token|@example.test|[a-f0-9]{8}-[a-f0-9]{4}-/i.test(
      JSON.stringify(result),
    ),
    "minimal return",
  );
  ok(
    (await post(read, { cookie: cookie.slice(0, -15) + "X" })).status === 401,
    "invalid session",
  );
  ok((await post({ action: "approve" })).status === 400, "no owner action");
  ok((await post({ action: "submit" })).status === 400, "no direct write");
  ok(
    (await post({ action: "preview", titles: ["模拟"], project: "other" }))
      .status === 400,
    "no target override",
  );
  ok(
    (await post({ action: "preview", titles: ["a", "a"] })).status === 400,
    "repeated titles",
  );
  const now = Date.now;
  try {
    Date.now = () => now() + 1801000;
    ok((await post(read)).status === 401, "session timeout");
  } finally {
    Date.now = now;
  }
} finally {
  ok(
    (await post({ action: "logout" })).headers
      .get("set-cookie")
      ?.includes("Max-Age=0"),
    "logout",
  );
}

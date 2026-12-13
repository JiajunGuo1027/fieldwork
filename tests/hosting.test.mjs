import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { checkHosting } from "../scripts/hosting.mjs";

const qa = "mfpaslmieuhdradwvynv";
const prod = "mwqbkkzzgxjoddhlfzhc";
const url = (ref) => "https://" + ref + ".supabase.co";
const credentials = {
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
};
for (const host of ["Netlify", "Vercel"]) {
  test(
    host + " separates the release branch, QA and client configuration",
    () => {
      const context = (preview, branch) =>
        host === "Netlify"
          ? {
              NETLIFY: "true",
              CONTEXT: preview ? "deploy-preview" : "production",
              BRANCH: branch,
            }
          : {
              VERCEL: "1",
              VERCEL_ENV: preview ? "preview" : "production",
              VERCEL_GIT_COMMIT_REF: branch,
            };
      const release = {
        ...context(false, "production"),
        ...credentials,
        NEXT_PUBLIC_SUPABASE_URL: url(prod),
      };
      const preview = {
        ...context(true, "codex/phase-3-deployment"),
        ...credentials,
        NEXT_PUBLIC_SUPABASE_URL: url(qa),
      };
      assert.doesNotThrow(() => checkHosting(release));
      assert.doesNotThrow(() => checkHosting({
        ...release,
        FIELDWORK_GOOGLE_ENV: "production",
        GOOGLE_REDIRECT_URI: "https://fieldwork-personal-beta.netlify.app/api/google/callback",
      }));
      assert.doesNotThrow(() => checkHosting(preview));
      assert.doesNotThrow(() => checkHosting({
        ...release, NEXT_PUBLIC_FIELDWORK_ASSISTANT: "production",
        FIELDWORK_ASSISTANT_ENV: "production",
        FIELDWORK_ASSISTANT_ORIGIN: "https://fieldwork-personal-beta.netlify.app",
      }));
      for (const invalid of [
        { ...preview, NEXT_PUBLIC_FIELDWORK_ASSISTANT: "production" },
        { ...preview, FIELDWORK_ASSISTANT_ORIGIN: "https://fieldwork-personal-beta.netlify.app" },
        { ...release, FIELDWORK_ASSISTANT_ORIGIN: "https://staging.netlify.app" },
        { ...release, ...context(false, "codex/phase-3-deployment") },
        { ...release, NEXT_PUBLIC_SUPABASE_URL: url(qa) },
        { ...preview, NEXT_PUBLIC_SUPABASE_URL: url(prod) },
        { ...preview, GOOGLE_CLIENT_SECRET: "fixture" },
        { ...preview, GOOGLE_TOKEN_ENCRYPTION_KEY: "fixture" },
        { ...preview, SUPABASE_SECRET_KEY: "fixture" },
        { ...preview, FIELDWORK_GOOGLE_ENV: "production" },
        { ...release, FIELDWORK_GOOGLE_ENV: "qa" },
        { ...release, GOOGLE_REDIRECT_URI: "http://127.0.0.1:3000/api/google/callback" },
        { ...release, NEXT_PUBLIC_SUPABASE_URL: url("p".repeat(20)) },
        { ...release, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "invalid" },
        { ...release, NEXT_PUBLIC_DB_PASSWORD: "fixture" },
        { ...preview, NEXT_PUBLIC_GOOGLE_TOKEN_ENCRYPTION_KEY: "fixture" },
        { ...preview, NEXT_PUBLIC_EXAMPLE: "GOCSPX-fixture" },
        { ...release, FIELDWORK_STATIC_EXPORT: "1" },
      ])
        assert.throws(() => checkHosting(invalid));
    },
  );
}
test("local demo and local static QA builds keep their existing defaults", () => {
  assert.doesNotThrow(() => checkHosting({}));
  assert.doesNotThrow(() => checkHosting({ FIELDWORK_STATIC_EXPORT: "1" }));
});

test("the public QA homepage identifies the OAuth app and preserves its ownership and privacy links", async () => {
  const directory = new URL("../docs/oauth-site/", import.meta.url);
  const [home, privacy] = await Promise.all(
    ["index.html", "privacy/index.html"].map((file) => readFile(new URL(file, directory), "utf8")),
  );
  const origin = "https://fieldwork-qa-info.netlify.app/";
  const head = home.match(/<head>([\s\S]*?)<\/head>/i)?.[1] ?? "";
  assert.equal([...head.matchAll(/<meta\s+name="google-site-verification"\s+content="[^"\s]+"/gi)].length, 1);
  assert.match(home, /<h1>Fieldwork QA<\/h1>/);
  assert.match(privacy, /<h1>Fieldwork QA 隐私权政策<\/h1>/);
  const links = [...home.matchAll(/<a\s[^>]*?href="([^"]+)"/gi)].map((m) => new URL(m[1], origin).href);
  assert.ok(links.includes(origin + "privacy/"));
});

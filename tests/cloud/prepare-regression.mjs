// A separate empty pair lets the regression suite retain its empty-workspace
// precondition while a different QA owner has a live Google connection.
import { readFile, writeFile, access } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { loadQA } from "./profile.ts";
const filename = ".env.fieldwork-qa-regression";
const exists = await access(filename).then(
  () => true,
  () => false,
);
if (!exists) {
  const source = parseEnv(await readFile(".env.fieldwork-qa", "utf8")),
    qa = loadQA();
  const env = parseEnv(await readFile(".env.local", "utf8"));
  if (
    qa.url !== "https://mfpaslmieuhdradwvynv.supabase.co" ||
    qa.url !== env.NEXT_PUBLIC_SUPABASE_URL
  )
    throw Error("QA configuration mismatch");
  const db = createClient(qa.url, env.SUPABASE_SECRET_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const rows = {
    FIELDWORK_QA_PROJECT_REF: source.FIELDWORK_QA_PROJECT_REF,
    FIELDWORK_QA_URL: qa.url,
    FIELDWORK_QA_PUBLIC_KEY: qa.key,
  };
  const created = [];
  try {
    for (const label of ["A", "B"]) {
      const email =
          "fieldwork-qa-regression-" + label.toLowerCase() + "@example.test",
        password = randomBytes(32).toString("base64url");
      const r = await db.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (r.error || !r.data.user)
        throw Error("Could not provision the isolated QA pair");
      created.push(r.data.user.id);
      rows["FIELDWORK_QA_EMAIL_" + label] = email;
      rows["FIELDWORK_QA_PASSWORD_" + label] = password;
    }
    await writeFile(
      filename,
      Object.entries(rows)
        .map(([k, v]) => k + "=" + v)
        .join("\n") + "\n",
      { flag: "wx", mode: 0o600 },
    );
  } catch (e) {
    for (const id of created) await db.auth.admin.deleteUser(id);
    throw e;
  }
}
console.log("Dedicated QA regression profile ready");

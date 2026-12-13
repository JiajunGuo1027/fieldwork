// Local QA operator only. Never package this module, the credentials or tests.
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { loadQA } from "../tests/cloud/profile.ts";

export function profile() {
  process.env.FIELDWORK_QA_PAIR = "regression";
  return loadQA();
}

export async function withQA(label, fn) {
  const qa = profile();
  const db = createClient(qa.url, qa.key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
  const { data, error } = await db.auth.signInWithPassword(
    qa.credentials(label),
  );
  if (error || data.user?.email !== qa.credentials(label).email)
    throw Error("QA login failed");
  try {
    return await fn(db, data.user.id);
  } finally {
    await db.auth.signOut({ scope: "local" });
  }
}

export async function settings() {
  return withQA("B", async (db, user) => {
    const { data, error } = await db.rpc("assistant_context", {
      receipt_id: null,
    });
    const matches = data?.workspace?.projects?.filter(
      (p) => p.title === "海岸观测" && !p.archived_at,
    );
    if (error || matches?.length !== 1)
      throw Error("Synthetic project unavailable");
    return Buffer.from(
      JSON.stringify({
        key: profile().key,
        user,
        project: matches[0].id,
        seal: randomBytes(32).toString("hex"),
      }),
    ).toString("base64url");
  });
}

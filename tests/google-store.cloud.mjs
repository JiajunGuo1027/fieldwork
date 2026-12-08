import { it } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { loadQA } from "./cloud/profile.ts";

// Explicit opt-in command: node --test tests/google-store.cloud.mjs. The profile checks
// the exact QA ref and the two fixed synthetic identities before opening a connection.
it("real QA anonymous and both signed-in users have no access to the Google storage RPC", async (t) => {
  const qa = loadQA();
  const make = () =>
    createClient(qa.url, qa.key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  const clients = [make(), make()];
  const owners = [];
  for (const [index, who] of ["A", "B"].entries()) {
    const { data, error } = await clients[index].auth.signInWithPassword(
      qa.credentials(who),
    );
    assert.ok(!error && data.user, "Dedicated QA account login failed");
    owners.push(data.user.id);
    t.after(() => clients[index].auth.signOut({ scope: "local" }));
    const snapshot = await clients[index].rpc("workspace_snapshot");
    assert.equal(snapshot.error, null);
    assert.ok(
      !Object.keys(snapshot.data).some((key) =>
        /google|credential|token/i.test(key),
      ),
    );
  }
  assert.notEqual(owners[0], owners[1]);
  for (const client of [make(), ...clients]) {
    for (const expected_owner of owners) {
      for (const fn of [
        "google_calendar_store",
        "google_sync_target",
        "google_event_mapping",
        "google_calendar_job",
      ]) {
        const { error, data } = await client.rpc(fn, {
          expected_owner,
          operation: "status",
          payload: {},
        });
        assert.equal(error?.code, "42501");
        assert.equal(data, null);
      }
    }
  }
});

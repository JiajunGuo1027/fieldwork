// Run only against the dedicated local Fieldwork test stack. Creates two fictional users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
const url = "http://127.0.0.1:55431",
  key = process.env.FIELDWORK_TEST_PUBLIC_KEY;
test("two independent Auth sessions, persistence after sign-out/sign-in, RLS via PostgREST", async () => {
  assert.ok(
    key,
    "Set FIELDWORK_TEST_PUBLIC_KEY to the local test stack publishable key.",
  );
  const client = () =>
    createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  async function account() {
    const api = client(),
      email = crypto.randomUUID() + "@example.test",
      password = crypto.randomUUID();
    const { data, error } = await api.auth.signUp({ email, password });
    assert.ifError(error);
    assert.ok(data.session, "local test email confirmation must be disabled");
    return { api, email, password, id: data.user.id };
  }
  const a = await account(),
    b = await account();
  const project = await a.api
    .from("projects")
    .insert({ title: "Test project" })
    .select("id")
    .single();
  assert.ifError(project.error);
  const task = await a.api
    .from("tasks")
    .insert({ title: "Persist", project_id: project.data.id })
    .select("id")
    .single();
  assert.ifError(task.error);
  const other = await b.api.from("tasks").select("id").eq("id", task.data.id);
  assert.ifError(other.error);
  assert.deepEqual(other.data, []);
  const invalid = await b.api
    .from("tasks")
    .insert({ owner_id: a.id, title: "Invalid" });
  assert.ok(invalid.error);
  const changed = await b.api
    .from("tasks")
    .update({ title: "Invalid" })
    .eq("id", task.data.id)
    .select();
  assert.ifError(changed.error);
  assert.deepEqual(changed.data, []);
  const linked = await b.api
    .from("tasks")
    .insert({ project_id: project.data.id, title: "Invalid" });
  assert.ok(linked.error);
  assert.ifError((await a.api.auth.signOut()).error);
  const again = client();
  assert.ifError(
    (
      await again.auth.signInWithPassword({
        email: a.email,
        password: a.password,
      })
    ).error,
  );
  const restored = await again.rpc("workspace_snapshot");
  assert.ifError(restored.error);
  assert.equal(restored.data.tasks[0].id, task.data.id);
  assert.equal(restored.data.projects[0].id, project.data.id);
});

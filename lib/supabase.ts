import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Workspace, Project, TaskRecord } from "./workspace";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const configured = Boolean(url && key);
let browserClient: SupabaseClient | null = null;
export function getBrowserClient() {
  if (typeof window === "undefined" || !url || !key) return null;
  browserClient ??= createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  return browserClient;
}
export type Client = SupabaseClient;
export async function snapshot(client: Client): Promise<Workspace> {
  const { data, error } = await client.rpc("workspace_snapshot");
  if (error) throw Error(error.message);
  if (data?.version !== 4) throw Error("Unsupported database version");
  return data;
}

export function repository(client: Client, owner: string) {
  return {
    async createProject(project: Project) {
      await client
        .from("projects")
        .insert({ ...project, owner_id: owner })
        .throwOnError();
    },
    async createTask(task: TaskRecord) {
      await client
        .from("tasks")
        .insert({ ...task, owner_id: owner })
        .throwOnError();
    },
    async complete(task: TaskRecord, status: string) {
      const { error } = await client
        .from("tasks")
        .update({ status })
        .eq("owner_id", owner)
        .eq("id", task.id)
        .eq("updated_at", task.updated_at)
        .select("id")
        .single();
      if (error) throw Error("Task changed or save failed. Reload to review.");
    },
    async preference(field: "theme" | "locale", value: string) {
      await client
        .from("preferences")
        .upsert({ owner_id: owner, [field]: value })
        .throwOnError();
    },
    async review(id: string, accept: boolean) {
      await client
        .rpc("review_suggestion", {
          expected_owner: owner,
          suggestion_id: id,
          accept,
        })
        .throwOnError();
    },
    async restore(backup: unknown) {
      await client
        .rpc("restore_workspace", { expected_owner: owner, backup })
        .throwOnError();
    },
  };
}

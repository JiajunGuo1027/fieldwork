import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";
import { loadQA } from "./profile";

test("a reviewed assistant batch renders A B C even with descending IDs", async ({
  page,
}) => {
  const qa = loadQA();
  test.skip(
    process.env.FIELDWORK_QA_PAIR !== "regression",
    "Dedicated QA regression account only",
  );
  const db = createClient(qa.url, qa.key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data } = await db.auth.signInWithPassword(qa.credentials("A"));
  expect(data.user?.email).toBe("fieldwork-qa-regression-a@example.test");
  const rpc = async (name: string, args: Record<string, unknown> = {}) =>
    (await db.rpc(name, args).throwOnError()).data;
  const owner = (action: string, target?: string) =>
    rpc("assistant_owner", { action, target });
  const before = await owner("list");
  expect(before.mode).toBe("off");
  expect(await rpc("assistant_pending_count")).toBe(0);
  const project = randomUUID(),
    root = randomUUID();
  const prefix = project.slice(0, 8);
  const ids = [randomUUID(), randomUUID(), randomUUID()].sort().reverse();
  const changes = [
    { kind: "project", id: project, fields: { title: prefix + " project" } },
    {
      kind: "task",
      id: root,
      fields: { title: prefix + " parent", project_id: project },
    },
    ...ids.map((id, i) => ({
      kind: "task",
      id,
      fields: {
        title: prefix + " " + "ABC"[i],
        project_id: project,
        parent_id: root,
        priority: ["P3", "P2", "P1"][i],
      },
    })),
  ].map((op) => ({
    ...op,
    key: op.id,
    create: true,
    certain: true,
    evidence: "Synthetic sequence",
  }));
  const expected = ["A", "B", "C"].map((letter) => prefix + " " + letter);
  let receipt: string | undefined;
  await page.route("**/*", (route) =>
    ["http://127.0.0.1:3141", qa.url].includes(
      new URL(route.request().url()).origin,
    )
      ? route.continue()
      : route.abort(),
  );
  await owner("review");
  try {
    const payload = {
      request_id: "order." + project,
      digest: createHash("sha256")
        .update(JSON.stringify(changes))
        .digest("hex"),
      source_label: "QA order",
      expected_basis: (await rpc("assistant_context")).basis,
      changes,
      flags: ["preview"],
    };
    const r = await rpc("assistant_submit", payload);
    receipt = r.batch;
    expect(r.state).toBe("pending");
    await owner("approve", receipt);
    expect((await rpc("assistant_submit", payload)).replayed).toBe(true);
    await page.goto("/");
    await page.getByLabel("邮箱").fill(qa.credentials("A").email);
    await page.getByLabel("密码").fill(qa.credentials("A").password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.locator("mark")).toHaveText("QA workspace");
    const check = async () => {
      await page
        .locator("nav")
        .getByRole("button", { name: "Research", exact: true })
        .click();
      await expect(
        page
          .locator(".taskrow .recordTitle")
          .filter({ hasText: new RegExp("^" + prefix + " [ABC]$") }),
      ).toHaveText(expected);
    };
    await check();
    await page.reload();
    await check();
    const items = (await rpc("assistant_context")).workspace.tasks as {
      parent_id: string | null;
      title: string;
    }[];
    expect(
      items.filter((t) => t.parent_id === root).map((t) => t.title),
    ).toEqual(expected);
  } finally {
    if (receipt) {
      const state = (await owner("list")).batches.find(
        (b: { id: string }) => b.id === receipt,
      )?.state;
      if (state === "applied") await owner("undo", receipt);
      if (state === "pending") await owner("dismiss", receipt);
    }
    if ((await rpc("assistant_pending_count")) === 0) await owner("off");
    await db.auth.signOut({ scope: "local" });
  }
});

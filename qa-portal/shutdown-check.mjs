// Read-only evidence for the 2026-12-14 QA B shutdown test. Never output
// workspace content, complete account/receipt IDs, or logon information.
import { withQA } from "./profile.mjs";
const expected = new Map([
  ["Dot", "离线验证 · 潮位时标 1214 D"],
  ["Work", "离线验证 · 浮标时标 1214 W"],
  ["Dot scheduled", "定时核验 · 观测时标 1214 S"],
]);
const when = (iso) =>
  new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Hong_Kong",
    dateStyle: "short",
    timeStyle: "medium",
    hourCycle: "h23",
  }).format(new Date(iso));
async function inspect() {
  await withQA("B", async (db) => {
    const { data: h, error } = await db.rpc("assistant_owner", {
      action: "list",
    });
    const { data: w, error: err } = await db.rpc("workspace_snapshot");
    if (error || err || !h?.batches || !w) throw Error();
    const p = w.projects.find((x) => x.title === "海岸观测");
    if (!p) throw Error();
    console.log({
      projects: w.projects.length,
      tasks: w.tasks.length,
      blocks: w.blocks.length,
      pending: h.batches.filter((b) => b.state === "pending").length,
    });
    for (const [agent, title] of expected) {
      const matches = h.batches.filter((b) =>
        b.plan.some((op) => op.fields?.title === title),
      );
      const m = matches[0],
        op = m?.plan[0];
      const paired = /^(Dot|Work) · [0-9a-f]{8} · 独立 QA · 海岸观测$/.exec(m?.source);
      const expectedSource = paired
        ? paired[1] === agent.split(" ")[0]
        : !agent.includes("scheduled") && m?.source === "独立 QA · 海岸观测";
      const ok =
        matches.length === 1 &&
        expectedSource &&
        m.state === "pending" &&
        m.plan.length === 1 &&
        op.kind === "task" &&
        op.create === true &&
        op.fields?.project_id === p.id &&
        !w.tasks.some((t) => t.title === title);
      console.log({
        agent,
        validPreview: ok,
        paired: Boolean(paired),
        matches: matches.length,
        receipt: m?.id.slice(0, 8),
        state: m?.state,
        createdHK: m ? when(m.created_at) : undefined,
      });
    }
  });
}
inspect().catch(() => {
  console.error("Could not verify QA-only receipts.");
  process.exitCode = 1;
});

import type { Workspace } from "./workspace";
const normalize = (s: string) => s.normalize("NFKC").toLowerCase();
export function searchWorkspace(w: Workspace, query: string) {
  const terms = normalize(query.trim()).split(/\s+/);
  if (!terms[0]) return [];
  const rows = [
    ...w.projects.map((row) => ({
      kind: "projects" as const,
      row,
      detail: row.objective,
    })),
    ...w.milestones.map((row) => ({
      kind: "milestones" as const,
      row,
      detail: w.projects.find((p) => p.id === row.project_id)?.title ?? "",
    })),
    ...w.tasks.map((row) => ({
      kind: "tasks" as const,
      row,
      detail: [row.notes, row.source, ...row.reference_links].join(" "),
    })),
    ...w.blocks.map((row) => ({
      kind: "blocks" as const,
      series: true,
      row: { ...row, ordinal: 0 },
      detail: row.location,
    })),
    ...w.exceptions
      .filter((e) => !e.cancelled)
      .flatMap((e) => {
        const b = w.blocks.find((x) => x.id === e.block_id);
        return b
          ? [
              {
                kind: "blocks" as const,
                series: false,
                row: { ...b, ...e, ordinal: e.ordinal },
                detail: e.location,
              },
            ]
          : [];
      }),
  ];
  return rows
    .filter(({ row, detail }) =>
      terms.every((q) =>
        normalize([row.title, row.description, detail].join(" ")).includes(q),
      ),
    )
    .sort(
      (a, b) =>
        a.row.title.localeCompare(b.row.title) ||
        a.row.id.localeCompare(b.row.id),
    );
}

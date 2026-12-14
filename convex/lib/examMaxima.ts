import { v } from "convex/values";
import { Id } from "../_generated/dataModel";
import { MutationCtx, QueryCtx } from "../_generated/server";

export const MARK_CAP = 1000;
export const DEFAULT_WRITTEN_MAX = 80;
export const DEFAULT_PERIODIC_TEST_MAX = 20;
export const DEFAULT_NOTEBOOK_MAX = 5;
export const DEFAULT_ENRICHMENT_MAX = 5;

const categoryKind = {
  class_test_1: "periodic",
  notebook_1: "notebook",
  enrichment_1: "enrichment",
  written_1: "written",
  class_test_2: "periodic",
  notebook_2: "notebook",
  enrichment_2: "enrichment",
  written_2: "written",
} as const;

export type ReportCategoryId = keyof typeof categoryKind;
type PartKind = (typeof categoryKind)[ReportCategoryId];

export const categoryMaximaValidator = v.object({
  class_test_1: v.number(),
  notebook_1: v.number(),
  enrichment_1: v.number(),
  written_1: v.number(),
  class_test_2: v.number(),
  notebook_2: v.number(),
  enrichment_2: v.number(),
  written_2: v.number(),
});

type SubjectMaxima = {
  writtenMax: number;
  periodicTestMax: number;
  enrichmentMax?: number;
  notebookMax?: number;
};

export type ClassMaxima = {
  includesEnrichmentAndNotebook: boolean;
  bySubject: Map<string, SubjectMaxima>;
};

function defaultMaxFor(kind: PartKind) {
  switch (kind) {
    case "written":
      return DEFAULT_WRITTEN_MAX;
    case "periodic":
      return DEFAULT_PERIODIC_TEST_MAX;
    case "notebook":
      return DEFAULT_NOTEBOOK_MAX;
    case "enrichment":
      return DEFAULT_ENRICHMENT_MAX;
  }
}

export async function loadClassMaxima(
  ctx: QueryCtx | MutationCtx,
  classId: Id<"classes">,
): Promise<ClassMaxima | null> {
  const membership = await ctx.db
    .query("maxMarkGroupClasses")
    .withIndex("by_class", (q) => q.eq("classId", classId))
    .unique();
  if (!membership) {
    return null;
  }
  const group = await ctx.db.get("maxMarkGroups", membership.groupId);
  if (!group) {
    return null;
  }
  const bySubject = new Map<string, SubjectMaxima>();
  for (const row of group.subjects) {
    bySubject.set(row.subjectId, row);
  }
  return {
    includesEnrichmentAndNotebook: group.includesEnrichmentAndNotebook,
    bySubject,
  };
}

export function maxForCategory(
  group: ClassMaxima | null,
  subjectId: Id<"subjects">,
  category: ReportCategoryId,
) {
  const kind = categoryKind[category];
  const fallback = defaultMaxFor(kind);
  if (!group) {
    return fallback;
  }
  const row = group.bySubject.get(subjectId);
  if (!row) {
    return fallback;
  }
  if (kind === "written") {
    return row.writtenMax;
  }
  if (kind === "periodic") {
    return row.periodicTestMax;
  }
  if (!group.includesEnrichmentAndNotebook) {
    return fallback;
  }
  if (kind === "notebook") {
    return row.notebookMax ?? fallback;
  }
  return row.enrichmentMax ?? fallback;
}

export function maximaForSubject(
  group: ClassMaxima | null,
  subjectId: Id<"subjects">,
) {
  return {
    class_test_1: maxForCategory(group, subjectId, "class_test_1"),
    notebook_1: maxForCategory(group, subjectId, "notebook_1"),
    enrichment_1: maxForCategory(group, subjectId, "enrichment_1"),
    written_1: maxForCategory(group, subjectId, "written_1"),
    class_test_2: maxForCategory(group, subjectId, "class_test_2"),
    notebook_2: maxForCategory(group, subjectId, "notebook_2"),
    enrichment_2: maxForCategory(group, subjectId, "enrichment_2"),
    written_2: maxForCategory(group, subjectId, "written_2"),
  };
}

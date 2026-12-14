import { ConvexError, v } from "convex/values";
import { Id } from "./_generated/dataModel";
import { MutationCtx, QueryCtx, mutation, query } from "./_generated/server";
import { MARK_CAP } from "./lib/examMaxima";
import { rejectObserver, requireRoles } from "./lib/auth";

const CLASS_LIMIT = 40;
const GROUP_SCAN = 100;
const SLOT_SCAN = 80;

const subjectMaxValidator = v.object({
  subjectId: v.id("subjects"),
  writtenMax: v.number(),
  periodicTestMax: v.number(),
  enrichmentMax: v.optional(v.number()),
  notebookMax: v.optional(v.number()),
});

function classLabel(classroom: { name: string; section: string }) {
  return `${classroom.name} ${classroom.section}`.trim();
}

function compareLabels(left: string, right: string) {
  return left.localeCompare(right, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

function assertMax(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0 || value > MARK_CAP) {
    throw new ConvexError(
      `${label} must be greater than 0 and at most ${MARK_CAP}`,
    );
  }
}

async function requireExamStaff(ctx: QueryCtx | MutationCtx) {
  return await requireRoles(ctx, ["super_admin", "teacher"]);
}

async function subjectsTaughtIn(
  ctx: QueryCtx | MutationCtx,
  classIds: Id<"classes">[],
) {
  const ids = new Set<Id<"subjects">>();
  for (const classId of classIds) {
    const slots = await ctx.db
      .query("timetables")
      .withIndex("by_class", (q) => q.eq("classId", classId))
      .take(SLOT_SCAN);
    for (const slot of slots) {
      ids.add(slot.subjectId);
    }
  }
  const subjects = [];
  for (const subjectId of ids) {
    const subject = await ctx.db.get("subjects", subjectId);
    if (!subject) {
      continue;
    }
    subjects.push({
      subjectId: subject._id,
      subjectName: subject.name,
    });
  }
  subjects.sort((left, right) =>
    compareLabels(left.subjectName, right.subjectName),
  );
  return subjects;
}

async function groupClassLabels(
  ctx: QueryCtx | MutationCtx,
  groupId: Id<"maxMarkGroups">,
) {
  const memberships = await ctx.db
    .query("maxMarkGroupClasses")
    .withIndex("by_group", (q) => q.eq("groupId", groupId))
    .take(CLASS_LIMIT);
  const labels = [];
  for (const membership of memberships) {
    const classroom = await ctx.db.get("classes", membership.classId);
    if (classroom) {
      labels.push(classLabel(classroom));
    }
  }
  labels.sort(compareLabels);
  return labels;
}

export const list = query({
  args: {},
  returns: v.array(
    v.object({
      groupId: v.id("maxMarkGroups"),
      includesEnrichmentAndNotebook: v.boolean(),
      classes: v.array(
        v.object({
          classId: v.id("classes"),
          classLabel: v.string(),
        }),
      ),
      subjects: v.array(
        v.object({
          subjectId: v.id("subjects"),
          subjectName: v.string(),
          writtenMax: v.number(),
          periodicTestMax: v.number(),
          enrichmentMax: v.optional(v.number()),
          notebookMax: v.optional(v.number()),
        }),
      ),
    }),
  ),
  handler: async (ctx) => {
    await requireExamStaff(ctx);
    const groups = await ctx.db.query("maxMarkGroups").take(GROUP_SCAN);
    groups.sort((left, right) => left._creationTime - right._creationTime);
    const rows = [];
    for (const group of groups) {
      const memberships = await ctx.db
        .query("maxMarkGroupClasses")
        .withIndex("by_group", (q) => q.eq("groupId", group._id))
        .take(CLASS_LIMIT);
      const classes = [];
      for (const membership of memberships) {
        const classroom = await ctx.db.get("classes", membership.classId);
        classes.push({
          classId: membership.classId,
          classLabel: classroom ? classLabel(classroom) : "Unknown class",
        });
      }
      classes.sort((left, right) =>
        compareLabels(left.classLabel, right.classLabel),
      );
      const subjects = [];
      for (const row of group.subjects) {
        const subject = await ctx.db.get("subjects", row.subjectId);
        subjects.push({
          subjectId: row.subjectId,
          subjectName: subject?.name ?? "Unknown subject",
          writtenMax: row.writtenMax,
          periodicTestMax: row.periodicTestMax,
          ...(row.enrichmentMax !== undefined
            ? { enrichmentMax: row.enrichmentMax }
            : {}),
          ...(row.notebookMax !== undefined
            ? { notebookMax: row.notebookMax }
            : {}),
        });
      }
      subjects.sort((left, right) =>
        compareLabels(left.subjectName, right.subjectName),
      );
      rows.push({
        groupId: group._id,
        includesEnrichmentAndNotebook: group.includesEnrichmentAndNotebook,
        classes,
        subjects,
      });
    }
    return rows;
  },
});

export const subjectsForClasses = query({
  args: { classIds: v.array(v.id("classes")) },
  returns: v.array(
    v.object({
      subjectId: v.id("subjects"),
      subjectName: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    await requireExamStaff(ctx);
    if (args.classIds.length === 0 || args.classIds.length > CLASS_LIMIT) {
      throw new ConvexError("Select between 1 and 40 classes");
    }
    const seen = new Set<string>();
    for (const classId of args.classIds) {
      if (seen.has(classId)) {
        throw new ConvexError("Each class can be selected only once");
      }
      seen.add(classId);
      const classroom = await ctx.db.get("classes", classId);
      if (!classroom) {
        throw new ConvexError("Class not found");
      }
    }
    return await subjectsTaughtIn(ctx, args.classIds);
  },
});

export const create = mutation({
  args: {
    classIds: v.array(v.id("classes")),
    includesEnrichmentAndNotebook: v.boolean(),
    subjects: v.array(subjectMaxValidator),
  },
  returns: v.id("maxMarkGroups"),
  handler: async (ctx, args) => {
    const user = await requireExamStaff(ctx);
    rejectObserver(user);
    if (args.classIds.length === 0) {
      throw new ConvexError("Select at least one class");
    }
    if (args.classIds.length > CLASS_LIMIT) {
      throw new ConvexError("Select at most 40 classes");
    }
    const seenClasses = new Set<string>();
    const conflicts: string[] = [];
    for (const classId of args.classIds) {
      if (seenClasses.has(classId)) {
        throw new ConvexError("Each class can be selected only once");
      }
      seenClasses.add(classId);
      const classroom = await ctx.db.get("classes", classId);
      if (!classroom) {
        throw new ConvexError("Class not found");
      }
      const membership = await ctx.db
        .query("maxMarkGroupClasses")
        .withIndex("by_class", (q) => q.eq("classId", classId))
        .unique();
      if (membership) {
        const labels = await groupClassLabels(ctx, membership.groupId);
        const groupLabel =
          labels.length > 0 ? labels.join(", ") : "another group";
        conflicts.push(
          `${classLabel(classroom)} is already in the group for ${groupLabel}`,
        );
      }
    }
    if (conflicts.length > 0) {
      throw new ConvexError(conflicts.join(". "));
    }

    const taught = await subjectsTaughtIn(ctx, args.classIds);
    if (taught.length === 0) {
      throw new ConvexError(
        "No subjects are on the timetable for the selected classes",
      );
    }
    const taughtIds = new Set(taught.map((subject) => subject.subjectId));
    const names = new Map(
      taught.map((subject) => [subject.subjectId, subject.subjectName]),
    );
    if (args.subjects.length !== taught.length) {
      throw new ConvexError(
        "Enter max marks for every subject taught in the selected classes",
      );
    }
    const seenSubjects = new Set<string>();
    const stored = [];
    for (const row of args.subjects) {
      if (seenSubjects.has(row.subjectId) || !taughtIds.has(row.subjectId)) {
        throw new ConvexError(
          "Enter max marks for every subject taught in the selected classes",
        );
      }
      seenSubjects.add(row.subjectId);
      const subjectName = names.get(row.subjectId) ?? "Subject";
      assertMax(row.writtenMax, `${subjectName} written max marks`);
      assertMax(row.periodicTestMax, `${subjectName} periodic test max marks`);
      if (args.includesEnrichmentAndNotebook) {
        if (row.enrichmentMax === undefined || row.notebookMax === undefined) {
          throw new ConvexError(
            `Enter subject enrichment and notebook max marks for ${subjectName}`,
          );
        }
        assertMax(
          row.enrichmentMax,
          `${subjectName} subject enrichment max marks`,
        );
        assertMax(row.notebookMax, `${subjectName} notebook max marks`);
        stored.push({
          subjectId: row.subjectId,
          writtenMax: row.writtenMax,
          periodicTestMax: row.periodicTestMax,
          enrichmentMax: row.enrichmentMax,
          notebookMax: row.notebookMax,
        });
      } else {
        stored.push({
          subjectId: row.subjectId,
          writtenMax: row.writtenMax,
          periodicTestMax: row.periodicTestMax,
        });
      }
    }

    const groupId = await ctx.db.insert("maxMarkGroups", {
      includesEnrichmentAndNotebook: args.includesEnrichmentAndNotebook,
      subjects: stored,
    });
    for (const classId of args.classIds) {
      await ctx.db.insert("maxMarkGroupClasses", { groupId, classId });
    }
    return groupId;
  },
});

export const remove = mutation({
  args: { groupId: v.id("maxMarkGroups") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireExamStaff(ctx);
    rejectObserver(user);
    const group = await ctx.db.get("maxMarkGroups", args.groupId);
    if (!group) {
      throw new ConvexError("Group not found");
    }
    const memberships = await ctx.db
      .query("maxMarkGroupClasses")
      .withIndex("by_group", (q) => q.eq("groupId", args.groupId))
      .take(CLASS_LIMIT);
    for (const membership of memberships) {
      await ctx.db.delete("maxMarkGroupClasses", membership._id);
    }
    await ctx.db.delete("maxMarkGroups", args.groupId);
    return null;
  },
});

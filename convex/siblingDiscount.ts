import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import {
  canViewSchoolAdmin,
  requireRolesIncludingDataEntry,
  requireSchoolViewer,
  requireSuperAdmin,
} from "./lib/auth";
import { grossMonthlyAcademicFee } from "./lib/discountBracket";
import {
  fatherNameKey,
  siblingDiscountDecision,
} from "./lib/siblingDiscountRule";
import { studentName } from "./lib/studentName";

const STUDENT_SCAN = 2000;
const GROUP_SCAN = 2000;
const MAX_GROUP = 12;

const memberValidator = v.object({
  studentId: v.id("students"),
  studentName: v.string(),
  admissionNumber: v.string(),
  classLabel: v.string(),
  monthlyAcademicFee: v.number(),
  enrolled: v.boolean(),
  receivesDiscount: v.boolean(),
});

const groupValidator = v.object({
  groupId: v.id("siblingGroups"),
  fatherName: v.union(v.string(), v.null()),
  enrolledCount: v.number(),
  recipientStudentId: v.union(v.id("students"), v.null()),
  tiedForLowest: v.boolean(),
  members: v.array(memberValidator),
});

type DbCtx = QueryCtx | MutationCtx;

async function classInfo(
  ctx: DbCtx,
  classId: Id<"classes">,
  cache: Map<Id<"classes">, { label: string; monthlyAcademicFee: number }>,
) {
  const cached = cache.get(classId);
  if (cached) {
    return cached;
  }
  const classroom = await ctx.db.get("classes", classId);
  const info = classroom
    ? {
        label: `${classroom.name} ${classroom.section}`.trim(),
        monthlyAcademicFee: grossMonthlyAcademicFee(classroom),
      }
    : { label: "Unassigned", monthlyAcademicFee: 0 };
  cache.set(classId, info);
  return info;
}

async function visibleStudentIds(ctx: QueryCtx, user: Doc<"users">) {
  if (canViewSchoolAdmin(user)) {
    return "all" as const;
  }
  if (user.role === "student") {
    const rows = await ctx.db
      .query("students")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .take(5);
    return new Set(rows.map((row) => row._id));
  }
  if (user.role === "parent") {
    const rows = await ctx.db
      .query("students")
      .withIndex("by_guardian", (q) => q.eq("guardianUserId", user._id))
      .take(20);
    return new Set(rows.map((row) => row._id));
  }
  throw new ConvexError("Unauthorized: insufficient role");
}

async function membershipRows(ctx: DbCtx, studentId: Id<"students">) {
  return await ctx.db
    .query("siblingGroupMembers")
    .withIndex("by_student", (q) => q.eq("studentId", studentId))
    .take(5);
}

async function groupMemberRows(ctx: DbCtx, groupId: Id<"siblingGroups">) {
  return await ctx.db
    .query("siblingGroupMembers")
    .withIndex("by_group", (q) => q.eq("groupId", groupId))
    .take(50);
}

async function discardLegacySiblingPolicy(ctx: MutationCtx) {
  const rows = await ctx.db.query("siblingDiscount").take(20);
  for (const row of rows) {
    await ctx.db.delete("siblingDiscount", row._id);
  }
}

async function deleteGroupIfSmall(ctx: MutationCtx, groupId: Id<"siblingGroups">) {
  const left = await groupMemberRows(ctx, groupId);
  if (left.length > 1) {
    return;
  }
  for (const member of left) {
    await ctx.db.delete("siblingGroupMembers", member._id);
  }
  const group = await ctx.db.get("siblingGroups", groupId);
  if (group) {
    await ctx.db.delete("siblingGroups", group._id);
  }
}

async function detachStudent(ctx: MutationCtx, studentId: Id<"students">) {
  const rows = await membershipRows(ctx, studentId);
  const groupIds = [...new Set(rows.map((row) => row.groupId))];
  for (const row of rows) {
    await ctx.db.delete("siblingGroupMembers", row._id);
  }
  for (const groupId of groupIds) {
    await deleteGroupIfSmall(ctx, groupId);
  }
}

export const discardLegacyPolicy = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await discardLegacySiblingPolicy(ctx);
    return null;
  },
});

export const overview = query({
  args: {},
  returns: v.object({
    groups: v.array(groupValidator),
  }),
  handler: async (ctx) => {
    const user = await requireRolesIncludingDataEntry(ctx, [
      "super_admin",
      "parent",
      "student",
    ]);
    const visible = await visibleStudentIds(ctx, user);
    const office = visible === "all";
    const memberships = await ctx.db
      .query("siblingGroupMembers")
      .take(GROUP_SCAN);
    const membersByGroup = new Map<Id<"siblingGroups">, Id<"students">[]>();
    for (const membership of memberships) {
      const members = membersByGroup.get(membership.groupId) ?? [];
      if (!members.includes(membership.studentId)) {
        members.push(membership.studentId);
      }
      membersByGroup.set(membership.groupId, members);
    }
    const classes = new Map<
      Id<"classes">,
      { label: string; monthlyAcademicFee: number }
    >();
    const groups = [];
    for (const [groupId, memberIds] of membersByGroup) {
      if (!office && !memberIds.some((id) => visible.has(id))) {
        continue;
      }
      const members = [];
      const fatherLabels = new Map<string, string>();
      for (const studentId of memberIds) {
        const student = await ctx.db.get("students", studentId);
        if (!student) {
          continue;
        }
        const fatherKey = fatherNameKey(student.guardianName);
        const fatherLabel = student.guardianName?.trim().replace(/\s+/g, " ");
        if (fatherKey && fatherLabel && !fatherLabels.has(fatherKey)) {
          fatherLabels.set(fatherKey, fatherLabel);
        }
        const info = await classInfo(ctx, student.classId, classes);
        members.push({
          studentId: student._id,
          studentName: studentName(student),
          admissionNumber: student.admissionNumber,
          classLabel: info.label,
          monthlyAcademicFee: info.monthlyAcademicFee,
          enrolled: student.status === "enrolled",
          receivesDiscount: false,
        });
      }
      if (members.length === 0) {
        continue;
      }
      const decision = siblingDiscountDecision(
        members.map((member) => ({
          id: member.studentId,
          status: member.enrolled ? "enrolled" : "withdrawn",
          admissionNumber: member.admissionNumber,
          monthlyFee: member.monthlyAcademicFee,
        })),
      );
      for (const member of members) {
        member.receivesDiscount = decision.recipientId === member.studentId;
      }
      members.sort((left, right) =>
        left.studentName.localeCompare(right.studentName),
      );
      groups.push({
        groupId,
        fatherName:
          fatherLabels.size === 0 ? null : [...fatherLabels.values()].join(" · "),
        enrolledCount: decision.enrolledCount,
        recipientStudentId: decision.recipientId as Id<"students"> | null,
        tiedForLowest: decision.tiedForLowest,
        members,
      });
    }
    groups.sort((left, right) =>
      (left.members[0]?.studentName ?? "").localeCompare(
        right.members[0]?.studentName ?? "",
      ),
    );
    return { groups };
  },
});

export const searchStudents = query({
  args: { term: v.string() },
  returns: v.array(
    v.object({
      studentId: v.id("students"),
      studentName: v.string(),
      admissionNumber: v.string(),
      classLabel: v.string(),
      monthlyAcademicFee: v.number(),
      fatherName: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx, args) => {
    await requireSchoolViewer(ctx);
    const term = args.term.trim().toLowerCase().replace(/\s+/g, " ");
    if (term.length < 1 || term.length > 100) {
      return [];
    }
    const students = await ctx.db.query("students").take(STUDENT_SCAN);
    const classes = new Map<
      Id<"classes">,
      { label: string; monthlyAcademicFee: number }
    >();
    const hits = [];
    for (const student of students) {
      if (student.status !== "enrolled") {
        continue;
      }
      const name = studentName(student);
      const admission = student.admissionNumber
        .toLowerCase()
        .replace(/\s+/g, "");
      if (
        !name.toLowerCase().includes(term) &&
        !admission.includes(term.replace(/ /g, ""))
      ) {
        continue;
      }
      const info = await classInfo(ctx, student.classId, classes);
      const fatherName = student.guardianName?.trim() || null;
      hits.push({
        studentId: student._id,
        studentName: name,
        admissionNumber: student.admissionNumber,
        classLabel: info.label,
        monthlyAcademicFee: info.monthlyAcademicFee,
        fatherName,
      });
      if (hits.length >= 20) {
        break;
      }
    }
    hits.sort((left, right) =>
      left.studentName.localeCompare(right.studentName),
    );
    return hits;
  },
});

const candidateValidator = v.object({
  studentId: v.id("students"),
  studentName: v.string(),
  admissionNumber: v.string(),
  classLabel: v.string(),
  monthlyAcademicFee: v.number(),
  inThisGroup: v.boolean(),
  inAnotherGroup: v.boolean(),
});

const extraMemberValidator = v.object({
  studentId: v.id("students"),
  studentName: v.string(),
  admissionNumber: v.string(),
  classLabel: v.string(),
  monthlyAcademicFee: v.number(),
  enrolled: v.boolean(),
  note: v.string(),
});

export const candidates = query({
  args: { studentId: v.id("students") },
  returns: v.object({
    studentId: v.id("students"),
    studentName: v.string(),
    admissionNumber: v.string(),
    classLabel: v.string(),
    monthlyAcademicFee: v.number(),
    fatherName: v.union(v.string(), v.null()),
    inGroup: v.boolean(),
    candidates: v.array(candidateValidator),
    extraMembers: v.array(extraMemberValidator),
  }),
  handler: async (ctx, args) => {
    await requireSchoolViewer(ctx);
    const student = await ctx.db.get("students", args.studentId);
    if (!student || student.status !== "enrolled") {
      throw new ConvexError("Student not found");
    }
    const classes = new Map<
      Id<"classes">,
      { label: string; monthlyAcademicFee: number }
    >();
    const anchorInfo = await classInfo(ctx, student.classId, classes);
    const anchorKey = fatherNameKey(student.guardianName);
    const memberships = await ctx.db
      .query("siblingGroupMembers")
      .take(GROUP_SCAN);
    const groupOf = new Map<Id<"students">, Id<"siblingGroups">>();
    for (const membership of memberships) {
      if (!groupOf.has(membership.studentId)) {
        groupOf.set(membership.studentId, membership.groupId);
      }
    }
    const anchorGroup = groupOf.get(student._id) ?? null;
    const students = await ctx.db.query("students").take(STUDENT_SCAN);
    const candidates = [];
    for (const other of students) {
      if (other._id === student._id || other.status !== "enrolled") {
        continue;
      }
      if (
        anchorKey === null ||
        fatherNameKey(other.guardianName) !== anchorKey
      ) {
        continue;
      }
      const info = await classInfo(ctx, other.classId, classes);
      const otherGroup = groupOf.get(other._id) ?? null;
      candidates.push({
        studentId: other._id,
        studentName: studentName(other),
        admissionNumber: other.admissionNumber,
        classLabel: info.label,
        monthlyAcademicFee: info.monthlyAcademicFee,
        inThisGroup: anchorGroup !== null && otherGroup === anchorGroup,
        inAnotherGroup: otherGroup !== null && otherGroup !== anchorGroup,
      });
    }
    candidates.sort((left, right) =>
      left.studentName.localeCompare(right.studentName),
    );
    const listed = new Set(candidates.map((row) => row.studentId));
    const extraMembers = [];
    if (anchorGroup) {
      const rows = await groupMemberRows(ctx, anchorGroup);
      for (const row of rows) {
        if (row.studentId === student._id || listed.has(row.studentId)) {
          continue;
        }
        const other = await ctx.db.get("students", row.studentId);
        if (!other) {
          continue;
        }
        const info = await classInfo(ctx, other.classId, classes);
        const sameFather =
          anchorKey !== null && fatherNameKey(other.guardianName) === anchorKey;
        extraMembers.push({
          studentId: other._id,
          studentName: studentName(other),
          admissionNumber: other.admissionNumber,
          classLabel: info.label,
          monthlyAcademicFee: info.monthlyAcademicFee,
          enrolled: other.status === "enrolled",
          note:
            other.status !== "enrolled"
              ? "Not enrolled. Uncheck and save to remove them from this group."
              : sameFather
                ? "Already in this group."
                : "Father name does not match, so they are not in the list above. Uncheck and save to remove them from this group.",
        });
      }
      extraMembers.sort((left, right) =>
        left.studentName.localeCompare(right.studentName),
      );
    }
    return {
      studentId: student._id,
      studentName: studentName(student),
      admissionNumber: student.admissionNumber,
      classLabel: anchorInfo.label,
      monthlyAcademicFee: anchorInfo.monthlyAcademicFee,
      fatherName: student.guardianName?.trim() || null,
      inGroup: anchorGroup !== null,
      candidates,
      extraMembers,
    };
  },
});

async function enrolledOrThrow(ctx: MutationCtx, studentId: Id<"students">) {
  const student = await ctx.db.get("students", studentId);
  if (!student || student.status !== "enrolled") {
    throw new ConvexError("Student not found");
  }
  return student;
}

export const saveGroup = mutation({
  args: {
    studentId: v.id("students"),
    siblingIds: v.array(v.id("students")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const siblingIds = [...new Set(args.siblingIds)];
    if (siblingIds.length > MAX_GROUP - 1) {
      throw new ConvexError(
        `A sibling group can have at most ${MAX_GROUP} students`,
      );
    }
    if (siblingIds.includes(args.studentId)) {
      throw new ConvexError("The selected student is already in the group");
    }
    const anchor = await enrolledOrThrow(ctx, args.studentId);
    const anchorRows = await membershipRows(ctx, anchor._id);
    const anchorGroupIds = new Set(anchorRows.map((row) => row.groupId));
    if (siblingIds.length === 0) {
      if (anchorRows.length === 0) {
        throw new ConvexError("Select at least one sibling");
      }
      await detachStudent(ctx, anchor._id);
      await discardLegacySiblingPolicy(ctx);
      return null;
    }
    const anchorKey = fatherNameKey(anchor.guardianName);
    const chosen: Doc<"students">[] = [];
    for (const siblingId of siblingIds) {
      const student = await ctx.db.get("students", siblingId);
      if (!student) {
        throw new ConvexError("Student not found");
      }
      const sameFather =
        anchorKey !== null && fatherNameKey(student.guardianName) === anchorKey;
      const alreadyTogether = (
        await membershipRows(ctx, student._id)
      ).some((row) => anchorGroupIds.has(row.groupId));
      if (student.status === "enrolled" && sameFather) {
        chosen.push(student);
        continue;
      }
      if (alreadyTogether) {
        chosen.push(student);
        continue;
      }
      if (student.status !== "enrolled") {
        throw new ConvexError(
          "Only enrolled students can be added to a sibling group",
        );
      }
      throw new ConvexError(
        "Only students with the same father name can be linked",
      );
    }

    let groupId = anchorRows[0]?.groupId;
    if (!groupId) {
      groupId = await ctx.db.insert("siblingGroups", {
        createdAt: Date.now(),
      });
    }
    const desired = new Set<Id<"students">>([anchor._id, ...chosen.map((student) => student._id)]);
    for (const studentId of desired) {
      const rows = await membershipRows(ctx, studentId);
      const touched = new Set(rows.map((row) => row.groupId));
      let inTarget = false;
      for (const row of rows) {
        if (row.groupId === groupId) {
          if (inTarget) {
            await ctx.db.delete("siblingGroupMembers", row._id);
          } else {
            inTarget = true;
          }
          continue;
        }
        await ctx.db.delete("siblingGroupMembers", row._id);
      }
      for (const otherGroup of touched) {
        if (otherGroup !== groupId) {
          await deleteGroupIfSmall(ctx, otherGroup);
        }
      }
      if (!inTarget) {
        await ctx.db.insert("siblingGroupMembers", { groupId, studentId });
      }
    }
    const current = await groupMemberRows(ctx, groupId);
    for (const member of current) {
      if (!desired.has(member.studentId)) {
        await ctx.db.delete("siblingGroupMembers", member._id);
      }
    }
    await deleteGroupIfSmall(ctx, groupId);
    await discardLegacySiblingPolicy(ctx);
    return null;
  },
});

export const removeMember = mutation({
  args: { studentId: v.id("students") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const student = await ctx.db.get("students", args.studentId);
    if (!student) {
      throw new ConvexError("Student not found");
    }
    const rows = await membershipRows(ctx, student._id);
    if (rows.length === 0) {
      throw new ConvexError("This student is not in a sibling group");
    }
    await detachStudent(ctx, student._id);
    await discardLegacySiblingPolicy(ctx);
    return null;
  },
});

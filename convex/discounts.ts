import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import {
  canViewSchoolAdmin,
  requireExactSuperAdmin,
  requireRolesIncludingDataEntry,
  requireSuperAdmin,
} from "./lib/auth";
import {
  assertConcessionValue,
  assertRupeeBracketFitsFee,
  grossMonthlyAcademicFee,
} from "./lib/discountBracket";
import { raiseAppeal, rupees } from "./lib/appeals";
import { studentName } from "./lib/studentName";

const MAX_NAME = 60;
const MAX_REASON = 200;

const kindValidator = v.union(v.literal("percent"), v.literal("amount"));

const assignedStudentValidator = v.object({
  studentId: v.id("students"),
  studentName: v.string(),
  admissionNumber: v.string(),
  classLabel: v.string(),
  fatherName: v.union(v.string(), v.null()),
  assignedAt: v.number(),
  pending: v.optional(v.boolean()),
});

const bracketValidator = v.object({
  id: v.id("discountBrackets"),
  name: v.string(),
  kind: kindValidator,
  value: v.number(),
  reason: v.string(),
  students: v.array(assignedStudentValidator),
});

function assertName(value: string) {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name) {
    throw new ConvexError("Enter a name for the discount bracket");
  }
  if (name.length > MAX_NAME) {
    throw new ConvexError("Bracket name must be 60 characters or less");
  }
  return name;
}

function assertReason(value: string) {
  const reason = value.trim();
  if (!reason) {
    throw new ConvexError("Enter a reason for the discount");
  }
  if (reason.length > MAX_REASON) {
    throw new ConvexError("Discount reason must be 200 characters or less");
  }
  return reason;
}

function assertValue(kind: "percent" | "amount", value: number) {
  assertConcessionValue(kind, value);
}

/** Father name is the student guardianName field sibling groups already use. */
function recordedFatherName(value: string | undefined) {
  const text = value?.trim().replace(/\s+/g, " ");
  return text ? text : null;
}

async function assertUniqueName(
  ctx: QueryCtx | MutationCtx,
  name: string,
  exceptId?: Id<"discountBrackets">,
) {
  const rows = await ctx.db.query("discountBrackets").take(100);
  const key = name.toLowerCase();
  if (
    rows.some(
      (row) => row._id !== exceptId && row.name.toLowerCase() === key,
    )
  ) {
    throw new ConvexError("A discount bracket with this name already exists");
  }
}

async function classLabel(ctx: QueryCtx | MutationCtx, classId: Id<"classes">) {
  const classroom = await ctx.db.get("classes", classId);
  if (!classroom) {
    return "Unassigned";
  }
  return `${classroom.name} ${classroom.section}`.trim();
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

export const list = query({
  args: {},
  returns: v.array(bracketValidator),
  handler: async (ctx) => {
    const user = await requireRolesIncludingDataEntry(ctx, [
      "super_admin",
      "parent",
      "student",
    ]);
    const visible = await visibleStudentIds(ctx, user);
    const brackets = await ctx.db.query("discountBrackets").take(100);
    const result = [];
    for (const bracket of brackets) {
      const assignments = await ctx.db
        .query("studentDiscountBrackets")
        .withIndex("by_bracket", (q) => q.eq("bracketId", bracket._id))
        .take(300);
      const students = [];
      for (const assignment of assignments) {
        if (visible !== "all" && !visible.has(assignment.studentId)) {
          continue;
        }
        const student = await ctx.db.get("students", assignment.studentId);
        if (!student) {
          continue;
        }
        students.push({
          studentId: student._id,
          studentName: studentName(student),
          admissionNumber: student.admissionNumber,
          classLabel: await classLabel(ctx, student.classId),
          fatherName: recordedFatherName(student.guardianName),
          assignedAt: assignment._creationTime,
        });
      }
      if (visible === "all") {
        const openAppeals = await ctx.db
          .query("appeals")
          .withIndex("by_kind", (q) => q.eq("kind", "discount"))
          .take(200);
        for (const appeal of openAppeals) {
          if (
            appeal.status !== "pending" ||
            appeal.bracketId !== bracket._id ||
            !appeal.studentId
          ) {
            continue;
          }
          if (students.some((row) => row.studentId === appeal.studentId)) {
            continue;
          }
          const student = await ctx.db.get("students", appeal.studentId);
          if (!student) {
            continue;
          }
          students.push({
            studentId: student._id,
            studentName: studentName(student),
            admissionNumber: student.admissionNumber,
            classLabel: await classLabel(ctx, student.classId),
            fatherName: recordedFatherName(student.guardianName),
            assignedAt: appeal.createdAt,
            pending: true,
          });
        }
      }
      students.sort((left, right) =>
        left.studentName.localeCompare(right.studentName),
      );
      if (visible !== "all" && students.length === 0) {
        continue;
      }
      result.push({
        id: bracket._id,
        name: bracket.name,
        kind: bracket.kind,
        value: bracket.value,
        reason: bracket.reason,
        students,
      });
    }
    result.sort((left, right) => left.name.localeCompare(right.name));
    return result;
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
      fatherName: v.union(v.string(), v.null()),
      monthlyAcademicFee: v.number(),
      bracketName: v.optional(v.string()),
      pendingBracketId: v.optional(v.id("discountBrackets")),
    }),
  ),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const term = args.term.trim().toLowerCase().replace(/\s+/g, " ");
    if (term.length < 1 || term.length > 100) {
      return [];
    }
    const students = await ctx.db.query("students").take(500);
    const hits = [];
    for (const student of students) {
      if (student.status !== "enrolled") {
        continue;
      }
      const name = studentName(student);
      const admission = student.admissionNumber.toLowerCase().replace(/\s+/g, "");
      const haystack = name.toLowerCase();
      if (
        !haystack.includes(term) &&
        !admission.includes(term.replace(/ /g, ""))
      ) {
        continue;
      }
      const classroom = await ctx.db.get("classes", student.classId);
      if (!classroom) {
        continue;
      }
      const assignment = await ctx.db
        .query("studentDiscountBrackets")
        .withIndex("by_student", (q) => q.eq("studentId", student._id))
        .unique();
      const bracket = assignment
        ? await ctx.db.get("discountBrackets", assignment.bracketId)
        : null;
      const openAppeals = await ctx.db
        .query("appeals")
        .withIndex("by_student", (q) => q.eq("studentId", student._id))
        .take(20);
      const pending = openAppeals.find(
        (appeal) =>
          appeal.kind === "discount" &&
          appeal.status === "pending" &&
          appeal.bracketId !== undefined,
      );
      hits.push({
        studentId: student._id,
        studentName: name,
        admissionNumber: student.admissionNumber,
        classLabel: `${classroom.name} ${classroom.section}`.trim(),
        fatherName: recordedFatherName(student.guardianName),
        monthlyAcademicFee: grossMonthlyAcademicFee(classroom),
        ...(bracket ? { bracketName: bracket.name } : {}),
        ...(pending?.bracketId ? { pendingBracketId: pending.bracketId } : {}),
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

export const create = mutation({
  args: {
    name: v.string(),
    kind: kindValidator,
    value: v.number(),
    reason: v.string(),
  },
  returns: v.id("discountBrackets"),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const name = assertName(args.name);
    assertValue(args.kind, args.value);
    const reason = assertReason(args.reason);
    const existing = await ctx.db.query("discountBrackets").take(100);
    if (existing.length >= 100) {
      throw new ConvexError("The office already has 100 discount brackets");
    }
    await assertUniqueName(ctx, name);
    return await ctx.db.insert("discountBrackets", {
      name,
      kind: args.kind,
      value: args.value,
      reason,
    });
  },
});

export const update = mutation({
  args: {
    bracketId: v.id("discountBrackets"),
    name: v.string(),
    kind: kindValidator,
    value: v.number(),
    reason: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const bracket = await ctx.db.get("discountBrackets", args.bracketId);
    if (!bracket) {
      throw new ConvexError("Discount bracket not found");
    }
    const name = assertName(args.name);
    assertValue(args.kind, args.value);
    const reason = assertReason(args.reason);
    await assertUniqueName(ctx, name, bracket._id);
    const next = { kind: args.kind, value: args.value };
    const assignments = await ctx.db
      .query("studentDiscountBrackets")
      .withIndex("by_bracket", (q) => q.eq("bracketId", bracket._id))
      .take(300);
    for (const assignment of assignments) {
      const student = await ctx.db.get("students", assignment.studentId);
      if (!student || student.status !== "enrolled") {
        continue;
      }
      const classroom = await ctx.db.get("classes", student.classId);
      if (!classroom) {
        throw new ConvexError(
          `${studentName(student)} has no class, so this discount cannot be checked`,
        );
      }
      assertRupeeBracketFitsFee(next, classroom, studentName(student));
    }
    await ctx.db.patch("discountBrackets", bracket._id, {
      name,
      kind: args.kind,
      value: args.value,
      reason,
    });
    return null;
  },
});

export const remove = mutation({
  args: { bracketId: v.id("discountBrackets") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const bracket = await ctx.db.get("discountBrackets", args.bracketId);
    if (!bracket) {
      throw new ConvexError("Discount bracket not found");
    }
    const assignments = await ctx.db
      .query("studentDiscountBrackets")
      .withIndex("by_bracket", (q) => q.eq("bracketId", bracket._id))
      .take(300);
    for (const assignment of assignments) {
      await ctx.db.delete("studentDiscountBrackets", assignment._id);
    }
    await ctx.db.delete("discountBrackets", bracket._id);
    return null;
  },
});

export async function placeOnBracket(
  ctx: MutationCtx,
  bracketId: Id<"discountBrackets">,
  studentId: Id<"students">,
) {
  const bracket = await ctx.db.get("discountBrackets", bracketId);
  if (!bracket) {
    throw new ConvexError("Discount bracket not found");
  }
  const student = await ctx.db.get("students", studentId);
  if (!student || student.status !== "enrolled") {
    throw new ConvexError("Student not found");
  }
  const classroom = await ctx.db.get("classes", student.classId);
  if (!classroom) {
    throw new ConvexError("Class not found for this student");
  }
  assertRupeeBracketFitsFee(bracket, classroom, studentName(student));
  const existing = await ctx.db
    .query("studentDiscountBrackets")
    .withIndex("by_student", (q) => q.eq("studentId", student._id))
    .take(5);
  if (existing.length === 1 && existing[0].bracketId === bracket._id) {
    return { bracket, student, already: true as const };
  }
  for (const row of existing) {
    await ctx.db.delete("studentDiscountBrackets", row._id);
  }
  await ctx.db.insert("studentDiscountBrackets", {
    studentId: student._id,
    bracketId: bracket._id,
  });
  return { bracket, student, already: false as const };
}

function concessionText(bracket: { kind: "percent" | "amount"; value: number }) {
  return bracket.kind === "percent"
    ? `${bracket.value}% of the monthly academic fee`
    : `${rupees(bracket.value)} off the monthly academic fee`;
}

export const assign = mutation({
  args: {
    bracketId: v.id("discountBrackets"),
    studentId: v.id("students"),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireSuperAdmin(ctx);
    if (user.role === "admin") {
      const bracket = await ctx.db.get("discountBrackets", args.bracketId);
      if (!bracket) {
        throw new ConvexError("Discount bracket not found");
      }
      const student = await ctx.db.get("students", args.studentId);
      if (!student || student.status !== "enrolled") {
        throw new ConvexError("Student not found");
      }
      const classroom = await ctx.db.get("classes", student.classId);
      if (!classroom) {
        throw new ConvexError("Class not found for this student");
      }
      assertRupeeBracketFitsFee(bracket, classroom, studentName(student));
      const current = await ctx.db
        .query("studentDiscountBrackets")
        .withIndex("by_student", (q) => q.eq("studentId", student._id))
        .take(5);
      if (current.length === 1 && current[0].bracketId === bracket._id) {
        return null;
      }
      const open = await ctx.db
        .query("appeals")
        .withIndex("by_student", (q) => q.eq("studentId", student._id))
        .take(20);
      const pending = open.filter(
        (appeal) => appeal.kind === "discount" && appeal.status === "pending",
      );
      if (pending.some((appeal) => appeal.bracketId === bracket._id)) {
        return null;
      }
      for (const appeal of pending) {
        await ctx.db.delete("appeals", appeal._id);
      }
      await raiseAppeal(ctx, {
        kind: "discount",
        status: "pending",
        bracketId: bracket._id,
        summary: `Appeal to give ${studentName(student)} ${bracket.name}: ${concessionText(bracket)}. ${bracket.reason}`,
        raisedBy: user._id,
        studentId: student._id,
      });
      return null;
    }
    await placeOnBracket(ctx, args.bracketId, args.studentId);
    return null;
  },
});

export const acceptAppeal = mutation({
  args: { appealId: v.id("appeals") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireExactSuperAdmin(ctx);
    const appeal = await ctx.db.get("appeals", args.appealId);
    if (
      !appeal ||
      appeal.kind !== "discount" ||
      appeal.status !== "pending" ||
      !appeal.bracketId ||
      !appeal.studentId
    ) {
      throw new ConvexError("This appeal is not waiting for a decision");
    }
    await placeOnBracket(ctx, appeal.bracketId, appeal.studentId);
    await ctx.db.patch("appeals", appeal._id, { status: "accepted" });
    return null;
  },
});

export const unassign = mutation({
  args: { studentId: v.id("students") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const student = await ctx.db.get("students", args.studentId);
    if (!student) {
      throw new ConvexError("Student not found");
    }
    const existing = await ctx.db
      .query("studentDiscountBrackets")
      .withIndex("by_student", (q) => q.eq("studentId", student._id))
      .take(5);
    for (const row of existing) {
      await ctx.db.delete("studentDiscountBrackets", row._id);
    }
    return null;
  },
});

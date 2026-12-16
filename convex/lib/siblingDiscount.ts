import { Doc, Id } from "../_generated/dataModel";
import { MutationCtx, QueryCtx } from "../_generated/server";
import { grossMonthlyAcademicFee } from "./discountBracket";
import {
  siblingDiscountDecision,
  type SiblingDiscountDecision,
} from "./siblingDiscountRule";

type DbCtx = QueryCtx | MutationCtx;

const MEMBER_LIMIT = 50;

export const SIBLING_DISCOUNT_REASON = "Three enrolled siblings";

export type SiblingStanding = SiblingDiscountDecision & {
  groupId: Id<"siblingGroups">;
};

async function classMonthlyFee(
  ctx: DbCtx,
  classId: Id<"classes">,
  cache: Map<Id<"classes">, number>,
) {
  const cached = cache.get(classId);
  if (cached !== undefined) {
    return cached;
  }
  const classroom = await ctx.db.get("classes", classId);
  const fee = classroom ? grossMonthlyAcademicFee(classroom) : 0;
  cache.set(classId, fee);
  return fee;
}

/** Standing of the sibling group this student belongs to, if any. */
export async function siblingStanding(
  ctx: DbCtx,
  studentId: Id<"students">,
): Promise<SiblingStanding | null> {
  const memberships = await ctx.db
    .query("siblingGroupMembers")
    .withIndex("by_student", (q) => q.eq("studentId", studentId))
    .take(5);
  if (memberships.length === 0) {
    return null;
  }
  memberships.sort((left, right) => left._creationTime - right._creationTime);
  const groupId = memberships[0].groupId;
  const rows = await ctx.db
    .query("siblingGroupMembers")
    .withIndex("by_group", (q) => q.eq("groupId", groupId))
    .take(MEMBER_LIMIT);
  const fees = new Map<Id<"classes">, number>();
  const members = [];
  for (const row of rows) {
    const student = await ctx.db.get("students", row.studentId);
    if (!student) {
      continue;
    }
    members.push({
      id: student._id,
      status: student.status,
      admissionNumber: student.admissionNumber,
      monthlyFee: await classMonthlyFee(ctx, student.classId, fees),
    });
  }
  return { groupId, ...siblingDiscountDecision(members) };
}

/**
 * 100% of the monthly academic fee for the enrolled student in a group of
 * exactly three who has the lowest class monthly fee. Everyone else gets none.
 * The old school-wide sibling concession is not read.
 */
export async function activeSiblingConcession(
  ctx: DbCtx,
  student: Doc<"students">,
) {
  if (student.status !== "enrolled") {
    return null;
  }
  const standing = await siblingStanding(ctx, student._id);
  if (!standing || standing.recipientId !== student._id) {
    return null;
  }
  return {
    kind: "percent" as const,
    value: 100,
    reason: SIBLING_DISCOUNT_REASON,
    tiedForLowest: standing.tiedForLowest,
  };
}

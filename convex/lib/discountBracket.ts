import { ConvexError } from "convex/values";
import { Doc, Id } from "../_generated/dataModel";
import { MutationCtx, QueryCtx } from "../_generated/server";
import { academicFeeBreakdown, roundMoney } from "./feeLedger";

type DbCtx = QueryCtx | MutationCtx;

export function grossMonthlyAcademicFee(classroom: Doc<"classes">) {
  return academicFeeBreakdown({
    baseTuitionFee: classroom.baseTuitionFee,
    extraFees: classroom.extraFees,
    tuitionCycle: classroom.tuitionCycle,
    discountType: undefined,
    discountValue: undefined,
  }).classMonthly;
}

export async function loadStudentBracket(
  ctx: DbCtx,
  studentId: Id<"students">,
) {
  const assignment = await ctx.db
    .query("studentDiscountBrackets")
    .withIndex("by_student", (q) => q.eq("studentId", studentId))
    .unique();
  if (!assignment) {
    return null;
  }
  const bracket = await ctx.db.get("discountBrackets", assignment.bracketId);
  if (!bracket) {
    return null;
  }
  return { assignment, bracket };
}

/** Bracket wins over the concession stored on the student record. */
export async function academicConcessionForStudent(
  ctx: DbCtx,
  student: Doc<"students">,
) {
  const loaded = await loadStudentBracket(ctx, student._id);
  if (loaded) {
    return {
      discountType: loaded.bracket.kind,
      discountValue: loaded.bracket.value,
      discountReason: loaded.bracket.reason,
      bracket: loaded.bracket,
    };
  }
  return {
    discountType: student.discountType,
    discountValue: student.discountValue,
    discountReason: student.discountReason,
    bracket: null,
  };
}

const MAX_CONCESSION_AMOUNT = 10_000_000;

export function assertConcessionValue(
  kind: "percent" | "amount",
  value: number,
) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new ConvexError("Discount must be greater than 0");
  }
  if (Math.round(value * 100) / 100 !== value) {
    throw new ConvexError("Discount can have at most 2 decimal places");
  }
  if (kind === "percent") {
    if (value > 100) {
      throw new ConvexError("Percent discount must be from above 0 to 100");
    }
    return;
  }
  if (value > MAX_CONCESSION_AMOUNT) {
    throw new ConvexError("Discount must be at most 10,000,000");
  }
}

export function assertRupeeBracketFitsFee(
  bracket: { kind: "percent" | "amount"; value: number },
  classroom: Doc<"classes">,
  studentName: string,
) {
  if (bracket.kind !== "amount") {
    return;
  }
  const gross = grossMonthlyAcademicFee(classroom);
  if (roundMoney(bracket.value) > roundMoney(gross)) {
    throw new ConvexError(
      `${studentName}'s monthly academic fee is ${gross.toFixed(2)}. This rupee discount is higher than that.`,
    );
  }
}

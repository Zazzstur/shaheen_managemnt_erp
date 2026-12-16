import { Doc, Id } from "../_generated/dataModel";
import { QueryCtx } from "../_generated/server";
import {
  academicConcessionForStudent,
  grossMonthlyAcademicFee,
} from "./discountBracket";
import {
  applySiblingConcession,
  concessionRupees,
  eachMonth,
  feeScheduleWindow,
} from "./feeLedger";
import { activeSiblingConcession } from "./siblingDiscount";

export type ClassChangePoint = {
  fromClassId: Id<"classes">;
  toClassId: Id<"classes">;
  effectiveMonth: string;
};

/** Class that applies in `month`. Months before the first change stay on the original class. */
export function classIdForMonth(
  currentClassId: Id<"classes">,
  changes: ClassChangePoint[],
  month: string,
) {
  const sorted = [...changes].sort((left, right) =>
    left.effectiveMonth.localeCompare(right.effectiveMonth),
  );
  if (sorted.length === 0) {
    return currentClassId;
  }
  let classId = sorted[0].fromClassId;
  for (const change of sorted) {
    if (month < change.effectiveMonth) {
      return classId;
    }
    classId = change.toClassId;
  }
  return classId;
}

function monthlyParts(
  classroom: Doc<"classes">,
  discountType: "percent" | "amount" | undefined,
  discountValue: number | undefined,
  sibling: { kind: "percent" | "amount"; value: number } | null,
) {
  const gross = grossMonthlyAcademicFee(classroom);
  const generalAmount = concessionRupees(discountType, discountValue, gross);
  const siblingAmount = sibling
    ? concessionRupees(sibling.kind, sibling.value, gross)
    : 0;
  const stacked = applySiblingConcession(gross, generalAmount, siblingAmount);
  return {
    classMonthly: gross,
    discountAmount: stacked.discountAmount,
    generalAmount: stacked.generalAmount,
    siblingAmount: stacked.siblingAmount,
  };
}

export async function academicSchedule(
  ctx: QueryCtx,
  student: Doc<"students">,
  asOf: string,
) {
  const classroom = await ctx.db.get("classes", student.classId);
  if (!classroom) {
    throw new Error("Class not found for this student");
  }
  const window = feeScheduleWindow(classroom.academicYear, asOf);
  const changes = await ctx.db
    .query("classChanges")
    .withIndex("by_student", (q) => q.eq("studentId", student._id))
    .collect();
  const points = changes.map((change) => ({
    fromClassId: change.fromClassId,
    toClassId: change.toClassId,
    effectiveMonth: change.effectiveMonth,
  }));
  const concession = await academicConcessionForStudent(ctx, student);
  const sibling = await activeSiblingConcession(ctx, student);
  const bracket = concession.bracket
    ? {
        id: concession.bracket._id,
        name: concession.bracket.name,
        kind: concession.bracket.kind,
        value: concession.bracket.value,
        reason: concession.bracket.reason,
      }
    : null;
  const current = monthlyParts(
    classroom,
    concession.discountType,
    concession.discountValue,
    sibling,
  );
  if (points.length === 0) {
    return {
      classroom,
      monthlyRate: current.classMonthly,
      monthlyDiscount: current.discountAmount,
      generalMonthlyDiscount: current.generalAmount,
      siblingMonthlyDiscount: current.siblingAmount,
      monthCharges: undefined as Record<string, number> | undefined,
      monthAssignedDiscounts: undefined as Record<string, number> | undefined,
      bracket,
      sibling,
      ...window,
    };
  }

  const rates = new Map<
    Id<"classes">,
    { gross: number; discount: number; general: number; sibling: number }
  >();
  rates.set(classroom._id, {
    gross: current.classMonthly,
    discount: current.discountAmount,
    general: current.generalAmount,
    sibling: current.siblingAmount,
  });
  async function rateFor(classId: Id<"classes">) {
    const cached = rates.get(classId);
    if (cached !== undefined) {
      return cached;
    }
    const row = await ctx.db.get("classes", classId);
    const parts = row
      ? monthlyParts(
          row,
          concession.discountType,
          concession.discountValue,
          sibling,
        )
      : {
          classMonthly: 0,
          discountAmount: 0,
          generalAmount: 0,
          siblingAmount: 0,
        };
    const rate = {
      gross: parts.classMonthly,
      discount: parts.discountAmount,
      general: parts.generalAmount,
      sibling: parts.siblingAmount,
    };
    rates.set(classId, rate);
    return rate;
  }

  const monthCharges: Record<string, number> = {};
  const monthAssignedDiscounts: Record<string, number> = {};
  let asOfGross = current.classMonthly;
  let asOfDiscount = current.discountAmount;
  let asOfGeneral = current.generalAmount;
  let asOfSibling = current.siblingAmount;
  for (const month of eachMonth(window.fromMonth, window.throughMonth)) {
    const classId = classIdForMonth(student.classId, points, month);
    const rate = await rateFor(classId);
    monthCharges[month] = rate.gross;
    monthAssignedDiscounts[month] = rate.discount;
    if (month === window.asOfMonth) {
      asOfGross = rate.gross;
      asOfDiscount = rate.discount;
      asOfGeneral = rate.general;
      asOfSibling = rate.sibling;
    }
  }
  return {
    classroom,
    monthlyRate: asOfGross,
    monthlyDiscount: asOfDiscount,
    generalMonthlyDiscount: asOfGeneral,
    siblingMonthlyDiscount: asOfSibling,
    monthCharges,
    monthAssignedDiscounts,
    bracket,
    sibling,
    ...window,
  };
}

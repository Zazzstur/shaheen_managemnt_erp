const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export type FeeCoverage =
  | "paid"
  | "partial"
  | "due"
  | "upcoming"
  | "advance";

export type FeeMonthLine = {
  month: string;
  label: string;
  /** Class monthly fee before any discount. */
  charge: number;
  /**
   * Assigned concession plus any on-the-spot discount for this month.
   * This can be higher than the fee. The amount left is never negative.
   */
  discount: number;
  applied: number;
  balance: number;
  coverage: FeeCoverage;
};

export type FeeAccount = {
  monthlyRate: number;
  chargedToDate: number;
  paid: number;
  due: number;
  advance: number;
  yearTotal: number;
  priorDue: number;
  months: FeeMonthLine[];
};

export function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

export function academicFeeBreakdown(args: {
  baseTuitionFee: number | undefined;
  extraFees: { amount: number }[] | undefined;
  tuitionCycle: "monthly" | "annual" | undefined;
  discountType: "percent" | "amount" | undefined;
  discountValue: number | undefined;
}) {
  const tuition = args.baseTuitionFee ?? 0;
  const extras = (args.extraFees ?? []).reduce(
    (sum, fee) => sum + (fee.amount > 0 ? fee.amount : 0),
    0,
  );
  const cycleTotal = tuition + extras;
  const classMonthly = roundMoney(
    Math.max(0, args.tuitionCycle === "annual" ? cycleTotal / 12 : cycleTotal),
  );
  const discountAmount = concessionRupees(
    args.discountType,
    args.discountValue,
    classMonthly,
  );
  return {
    classMonthly,
    discountAmount,
    monthlyFee: roundMoney(classMonthly - discountAmount),
  };
}

/** Rupees taken off `gross` by one percent or rupee concession, capped at the fee. */
export function concessionRupees(
  kind: "percent" | "amount" | undefined,
  value: number | undefined,
  gross: number,
) {
  const classMonthly = roundMoney(Math.max(0, gross));
  const amount = value ?? 0;
  if (!kind || amount <= 0 || classMonthly <= 0) {
    return 0;
  }
  const raw = kind === "percent" ? (classMonthly * amount) / 100 : amount;
  return roundMoney(Math.min(classMonthly, Math.max(0, raw)));
}

/**
 * General concession is applied first. Sibling fills only the fee that remains,
 * so the two together never exceed the monthly academic fee.
 */
export function applySiblingConcession(
  gross: number,
  generalAmount: number,
  siblingAmount: number,
) {
  const classMonthly = roundMoney(Math.max(0, gross));
  const general = roundMoney(
    Math.min(classMonthly, Math.max(0, generalAmount)),
  );
  const room = roundMoney(Math.max(0, classMonthly - general));
  const sibling = roundMoney(Math.min(room, Math.max(0, siblingAmount)));
  return {
    generalAmount: general,
    siblingAmount: sibling,
    discountAmount: roundMoney(general + sibling),
    monthlyFee: roundMoney(classMonthly - general - sibling),
  };
}

/** Fee year runs 1 April through 31 March. January–March belong to the year that started the previous April. */
export function feeYearStartYear(iso: string) {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  if (!Number.isFinite(year) || month < 1 || month > 12) {
    return year;
  }
  return month >= 4 ? year : year - 1;
}

export function feeYearLabel(startYear: number) {
  return `${startYear}-${startYear + 1}`;
}

export function feeYearStartIso(iso: string) {
  return `${feeYearStartYear(iso)}-04-01`;
}

export function feeYearRange(startYear: number) {
  return {
    fromMonth: `${startYear}-04`,
    throughMonth: `${startYear + 1}-03`,
  };
}

/** A real YYYY-MM that falls in a fee year (April–March), years 2000–2100. */
export function parseFeeMonth(value: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    return null;
  }
  const year = Number(value.slice(0, 4));
  if (year < 2000 || year > 2100) {
    return null;
  }
  const start = feeYearStartYear(`${value}-01`);
  if (!Number.isFinite(start)) {
    return null;
  }
  const range = feeYearRange(start);
  if (value < range.fromMonth || value > range.throughMonth) {
    return null;
  }
  return value;
}

export function eachMonth(fromMonth: string, throughMonth: string) {
  const months: string[] = [];
  const [fromYear, fromPart] = fromMonth.split("-").map(Number);
  const [throughYear, throughPart] = throughMonth.split("-").map(Number);
  if (!fromYear || !fromPart || !throughYear || !throughPart) {
    return months;
  }
  let year = fromYear;
  let month = fromPart;
  while (year < throughYear || (year === throughYear && month <= throughPart)) {
    months.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    if (months.length > 240) {
      break;
    }
  }
  return months;
}

export function feeScheduleWindow(academicYear: string, asOf: string) {
  const feeYearStart = feeYearStartYear(asOf);
  const startYear = scheduleStartYear(academicYear, feeYearStart);
  const display = feeYearRange(feeYearStart);
  return {
    feeYearStart,
    feeYearLabel: feeYearLabel(feeYearStart),
    asOfMonth: asOf.slice(0, 7),
    fromMonth: `${startYear}-04`,
    throughMonth: display.throughMonth,
  };
}

function inFeeYear(month: string, feeYearStart: number) {
  const range = feeYearRange(feeYearStart);
  return month >= range.fromMonth && month <= range.throughMonth;
}

export function dueInRange(
  account: FeeAccount,
  fromMonth: string,
  toMonth: string,
) {
  let sum = 0;
  for (const month of account.months) {
    if (month.month < fromMonth || month.month > toMonth) {
      continue;
    }
    if (month.coverage !== "due" && month.coverage !== "partial") {
      continue;
    }
    sum = roundMoney(sum + month.balance);
  }
  const feeYearStart = feeYearStartYear(toMonth);
  if (Number.isFinite(feeYearStart) && fromMonth <= `${feeYearStart}-04`) {
    sum = roundMoney(sum + account.priorDue);
  }
  return sum;
}

export function monthLabel(month: string) {
  const [year, rawMonth] = month.split("-");
  const index = Number(rawMonth) - 1;
  const name = MONTH_NAMES[index] ?? month;
  return `${name} ${year ?? ""}`.trim();
}

export function monthKeyFromTimestamp(timestamp: number) {
  const date = new Date(timestamp);
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${date.getUTCFullYear()}-${month}`;
}

export function scheduleStartYear(academicYear: string, feeYearStart: number) {
  const match = academicYear.match(/(\d{4})/);
  const parsed = match ? Number(match[1]) : feeYearStart;
  if (!Number.isFinite(parsed) || parsed < 2000 || parsed > 2100) {
    return feeYearStart;
  }
  return Math.min(parsed, feeYearStart);
}

/** Cash from one payment. Months, when set, are the only months that cash may pay. */
export type DirectedPayment = {
  amount: number;
  months?: readonly string[];
};

export function directedPaymentsForKind(
  kind: "academic" | "transport",
  payments: ReadonlyArray<{
    kind: "academic" | "transport";
    amount: number;
    months?: readonly string[];
    createdAt: number;
  }>,
  invoicePaid = 0,
): DirectedPayment[] {
  const directed: DirectedPayment[] = [];
  const opening = roundMoney(Math.max(0, invoicePaid));
  if (kind === "academic" && opening > 0) {
    directed.push({ amount: opening });
  }
  const ordered = [...payments].sort(
    (left, right) => left.createdAt - right.createdAt,
  );
  for (const payment of ordered) {
    if (payment.kind !== kind) {
      continue;
    }
    const amount = roundMoney(Math.max(0, payment.amount));
    if (amount <= 0) {
      continue;
    }
    if (payment.months && payment.months.length > 0) {
      directed.push({ amount, months: payment.months });
    } else {
      directed.push({ amount });
    }
  }
  return directed;
}

/** Remaining balance of the given months, in rupees. */
export function balanceOfMonths(
  months: ReadonlyArray<{ month: string; balance: number }>,
  selected: readonly string[],
) {
  const chosen = new Set(selected);
  let total = 0;
  for (const month of months) {
    if (!chosen.has(month.month)) {
      continue;
    }
    total = roundMoney(total + roundMoney(Math.max(0, month.balance)));
  }
  return total;
}

export function buildFeeAccount(args: {
  monthlyRate: number;
  paid: number;
  fromMonth: string;
  throughMonth: string;
  asOfMonth: string;
  feeYearStart: number;
  monthCharges?: Readonly<Record<string, number>>;
  /**
   * Discounts already taken off fee-year months, in rupees.
   * For academic fees this is the assigned concession plus any on-the-spot discount.
   */
  monthDiscounts?: Readonly<Record<string, number>>;
  /**
   * When set, each payment is applied in order. A payment with months pays only
   * those months, oldest first. A payment without months fills the oldest unpaid
   * month first, which is how payments saved before month selection behave.
   * `paid` is then the sum of these payments.
   */
  directedPayments?: readonly DirectedPayment[];
}): FeeAccount {
  const monthlyRate = roundMoney(Math.max(0, args.monthlyRate));
  const payments =
    args.directedPayments ??
    [{ amount: roundMoney(Math.max(0, args.paid)) }];
  const paid = roundMoney(
    payments.reduce(
      (sum, payment) => sum + roundMoney(Math.max(0, payment.amount)),
      0,
    ),
  );
  const months: FeeMonthLine[] = [];
  let chargedToDate = 0;
  let yearTotal = 0;
  let priorUnpaid = 0;
  let displayRate = monthlyRate;

  const [fromYear, fromMonth] = args.fromMonth.split("-").map(Number);
  const [throughYear, throughMonth] = args.throughMonth.split("-").map(Number);
  if (!fromYear || !fromMonth || !throughYear || !throughMonth) {
    return {
      monthlyRate,
      chargedToDate: 0,
      paid,
      due: 0,
      advance: paid,
      yearTotal: 0,
      priorDue: 0,
      months: [],
    };
  }

  type Slot = {
    key: string;
    gross: number;
    /** Full concession plus on-the-spot discount, even when it exceeds the fee. */
    recorded: number;
    charge: number;
    open: boolean;
    inYear: boolean;
    payable: boolean;
  };
  const slots: Slot[] = [];
  let year = fromYear;
  let month = fromMonth;
  while (year < throughYear || (year === throughYear && month <= throughMonth)) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    const inWindow = key >= args.fromMonth && key <= args.throughMonth;
    const gross = roundMoney(
      Math.max(0, args.monthCharges?.[key] ?? monthlyRate),
    );
    const recorded = roundMoney(
      Math.max(0, args.monthDiscounts?.[key] ?? 0),
    );
    const waived = roundMoney(Math.min(gross, recorded));
    const charge = roundMoney(Math.max(0, gross - waived));
    const open = key <= args.asOfMonth;
    if (key === args.asOfMonth && gross > 0) {
      displayRate = gross;
    }
    slots.push({
      key,
      gross,
      recorded,
      charge,
      open,
      inYear: inWindow && inFeeYear(key, args.feeYearStart),
      payable: inWindow && gross > 0,
    });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  const appliedByMonth: Record<string, number> = {};
  const balanceByMonth: Record<string, number> = {};
  for (const slot of slots) {
    if (!slot.payable) {
      continue;
    }
    appliedByMonth[slot.key] = 0;
    balanceByMonth[slot.key] = slot.charge;
  }
  let unallocated = 0;
  for (const payment of payments) {
    let remaining = roundMoney(Math.max(0, payment.amount));
    const keys = payment.months
      ? [...new Set(payment.months)]
          .filter((key) => balanceByMonth[key] !== undefined)
          .sort((left, right) => left.localeCompare(right))
      : slots.filter((slot) => slot.payable).map((slot) => slot.key);
    for (const key of keys) {
      if (remaining <= 0) {
        break;
      }
      const dueBefore = balanceByMonth[key] ?? 0;
      if (dueBefore <= 0) {
        continue;
      }
      const portion = roundMoney(Math.min(dueBefore, remaining));
      balanceByMonth[key] = roundMoney(dueBefore - portion);
      appliedByMonth[key] = roundMoney((appliedByMonth[key] ?? 0) + portion);
      remaining = roundMoney(remaining - portion);
    }
    unallocated = roundMoney(unallocated + remaining);
  }

  let openUnpaid = 0;
  let futureApplied = 0;
  for (const slot of slots) {
    const applied = slot.payable ? (appliedByMonth[slot.key] ?? 0) : 0;
    const balance = slot.payable
      ? (balanceByMonth[slot.key] ?? 0)
      : 0;
    if (slot.payable && slot.open) {
      chargedToDate = roundMoney(chargedToDate + slot.charge);
      openUnpaid = roundMoney(openUnpaid + balance);
      if (slot.key < `${args.feeYearStart}-04`) {
        priorUnpaid = roundMoney(priorUnpaid + balance);
      }
    } else if (slot.payable) {
      futureApplied = roundMoney(futureApplied + applied);
    }
    if (!slot.inYear) {
      continue;
    }
    yearTotal = roundMoney(yearTotal + slot.charge);
    if (slot.payable) {
      months.push({
        month: slot.key,
        label: monthLabel(slot.key),
        charge: slot.gross,
        discount: slot.recorded,
        applied,
        balance,
        coverage: coverageFor(slot.open, slot.charge, applied, balance),
      });
    } else {
      months.push({
        month: slot.key,
        label: monthLabel(slot.key),
        charge: 0,
        discount: 0,
        applied: 0,
        balance: 0,
        coverage: slot.open ? "paid" : "upcoming",
      });
    }
  }

  return {
    monthlyRate: displayRate,
    chargedToDate,
    paid,
    due: roundMoney(openUnpaid),
    advance: roundMoney(futureApplied + unallocated),
    yearTotal,
    priorDue: priorUnpaid,
    months,
  };
}

export type PaymentAllocationLine = {
  month: string;
  label: string;
  charge: number;
  dueBefore: number;
  paid: number;
};

export function allocatePayment(args: {
  monthlyRate: number;
  paidBefore: number;
  amount: number;
  fromMonth: string;
  throughMonth: string;
  monthCharges?: Readonly<Record<string, number>>;
  monthDiscounts?: Readonly<Record<string, number>>;
}): { lines: PaymentAllocationLine[]; unallocated: number } {
  const monthlyRate = roundMoney(Math.max(0, args.monthlyRate));
  let before = roundMoney(Math.max(0, args.paidBefore));
  let remaining = roundMoney(Math.max(0, args.amount));
  const lines: PaymentAllocationLine[] = [];

  const [fromYear, fromMonth] = args.fromMonth.split("-").map(Number);
  const [throughYear, throughMonth] = args.throughMonth.split("-").map(Number);
  if (
    !fromYear ||
    !fromMonth ||
    !throughYear ||
    !throughMonth ||
    (monthlyRate <= 0 && !args.monthCharges)
  ) {
    return { lines, unallocated: remaining };
  }

  let year = fromYear;
  let month = fromMonth;
  while (
    remaining > 0 &&
    (year < throughYear || (year === throughYear && month <= throughMonth))
  ) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    const gross = roundMoney(
      Math.max(0, args.monthCharges?.[key] ?? monthlyRate),
    );
    const waived = roundMoney(Math.max(0, args.monthDiscounts?.[key] ?? 0));
    const charge = roundMoney(Math.max(0, gross - waived));
    const coveredBefore = roundMoney(Math.min(charge, before));
    before = roundMoney(before - coveredBefore);
    const dueBefore = roundMoney(charge - coveredBefore);
    if (dueBefore > 0) {
      const paid = roundMoney(Math.min(dueBefore, remaining));
      remaining = roundMoney(remaining - paid);
      lines.push({
        month: key,
        label: monthLabel(key),
        charge,
        dueBefore,
        paid,
      });
    }

    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  return { lines, unallocated: remaining };
}

export type DiscountMethod = "equal" | "first" | "last";

export type DiscountAllocation = {
  month: string;
  amount: number;
};

function toPaise(value: number) {
  return Math.round(roundMoney(value) * 100);
}

function fromPaise(paise: number) {
  return roundMoney(paise / 100);
}

/**
 * Standing assigned concession plus saved on-the-spot discounts, by month.
 * The assigned amount is the general concession plus any sibling concession.
 * Collection lines are only the extra discount typed on a payment.
 */
export function academicMonthDiscountsWithConcession(args: {
  fromMonth: string;
  throughMonth: string;
  /** Assigned concession when every month uses the same class fee. */
  monthlyDiscount: number;
  /** Assigned concession per month when the class, and therefore the concession, changes. */
  monthAssignedDiscounts?: Readonly<Record<string, number>>;
  collectionDiscounts?: Readonly<Record<string, number>>;
}) {
  const totals: Record<string, number> = {};
  const flat = roundMoney(Math.max(0, args.monthlyDiscount));
  for (const month of eachMonth(args.fromMonth, args.throughMonth)) {
    const assigned = args.monthAssignedDiscounts
      ? roundMoney(Math.max(0, args.monthAssignedDiscounts[month] ?? 0))
      : flat;
    if (assigned > 0) {
      totals[month] = assigned;
    }
  }
  for (const [month, amount] of Object.entries(args.collectionDiscounts ?? {})) {
    const spot = roundMoney(Math.max(0, amount));
    if (spot <= 0) {
      continue;
    }
    totals[month] = roundMoney((totals[month] ?? 0) + spot);
  }
  return totals;
}

/** Saved academic collection discounts, summed by fee-year month. */
export function academicMonthDiscounts(
  payments: ReadonlyArray<{
    kind: "academic" | "transport";
    discountLines?: ReadonlyArray<{ month: string; amount: number }>;
  }>,
) {
  const totals: Record<string, number> = {};
  for (const payment of payments) {
    if (payment.kind !== "academic" || !payment.discountLines) {
      continue;
    }
    for (const line of payment.discountLines) {
      const amount = roundMoney(line.amount);
      if (amount <= 0) {
        continue;
      }
      totals[line.month] = roundMoney((totals[line.month] ?? 0) + amount);
    }
  }
  return totals;
}

/**
 * Take a collection discount from the oldest covered month forward.
 * Fully paid months are skipped. A month can be cleared or only partly reduced.
 * Cash is applied afterwards, to whatever balance remains, again from the oldest
 * covered month. The discount does not have to match the cash, and the cash does
 * not have to finish the last month.
 */
export function allocateCollectionDiscount(args: {
  discount: number;
  months: ReadonlyArray<{ month: string; balance: number }>;
  /** Phrase used when the discount is larger than `months`. */
  duesName?: string;
}): DiscountAllocation[] {
  const duesName = args.duesName ?? "the dues being collected";
  const discount = roundMoney(args.discount);
  if (!Number.isFinite(discount) || discount < 0) {
    throw new Error("Discount must be zero or greater");
  }
  if (discount === 0) {
    return [];
  }
  const ordered = [...args.months]
    .filter((month) => roundMoney(month.balance) > 0)
    .sort((left, right) => left.month.localeCompare(right.month));
  const discountPaise = toPaise(discount);
  const capacityPaise = ordered.reduce(
    (sum, month) => sum + toPaise(month.balance),
    0,
  );
  if (ordered.length === 0 || discountPaise > capacityPaise) {
    throw new Error(`Discount cannot be larger than ${duesName}`);
  }

  const lines: DiscountAllocation[] = [];
  let left = discountPaise;
  for (const month of ordered) {
    if (left <= 0) {
      break;
    }
    const cap = toPaise(month.balance);
    if (cap <= 0) {
      continue;
    }
    const share = Math.min(cap, left);
    left -= share;
    lines.push({ month: month.month, amount: fromPaise(share) });
  }
  if (left > 0) {
    throw new Error(`Discount cannot be larger than ${duesName}`);
  }
  return lines;
}

function coverageFor(
  open: boolean,
  charge: number,
  applied: number,
  balance: number,
): FeeCoverage {
  if (!open) {
    return applied > 0 ? "advance" : "upcoming";
  }
  if (charge <= 0 || balance <= 0) {
    return "paid";
  }
  if (applied > 0) {
    return "partial";
  }
  return "due";
}

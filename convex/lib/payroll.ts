export type LeavePayInput = {
  baseSalary: number;
  totalLeaves?: number;
  paidLeavesAllowed?: number;
  advanceAdjusted?: number;
  bonus?: number;
};

export type LeavePay = {
  baseSalary: number;
  totalLeaves: number;
  paidLeavesAllowed: number;
  unpaidLeaves: number;
  dailyRate: number;
  leaveDeduction: number;
  advanceAdjusted: number;
  bonus: number;
  netPayable: number;
};

function rupees(value: number) {
  return Math.round(value * 100) / 100;
}

function halfDays(value: number) {
  return Math.round(value * 2) / 2;
}

/** Whole days and half days from 0 through 31. */
export function isHalfDayCount(value: number) {
  return (
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 31 &&
    Math.abs(value * 2 - Math.round(value * 2)) < 1e-6
  );
}

/**
 * One paid leave is allowed each month. Further leave, including half days,
 * is deducted at 1/30 of that month's base salary.
 */
export function leavePay(input: LeavePayInput): LeavePay {
  const baseSalary = input.baseSalary;
  const totalLeaves = input.totalLeaves ?? 0;
  const paidLeavesAllowed = input.paidLeavesAllowed ?? 1;
  const unpaidLeaves = Math.max(0, halfDays(totalLeaves - paidLeavesAllowed));
  const dailyRate = baseSalary / 30;
  const leaveDeduction = Math.round(unpaidLeaves * dailyRate);
  const advanceAdjusted = input.advanceAdjusted ?? 0;
  const bonus = input.bonus ?? 0;
  const netPayable = Math.max(
    0,
    rupees(baseSalary - leaveDeduction - advanceAdjusted + bonus),
  );
  return {
    baseSalary,
    totalLeaves,
    paidLeavesAllowed,
    unpaidLeaves,
    dailyRate,
    leaveDeduction,
    advanceAdjusted,
    bonus,
    netPayable,
  };
}

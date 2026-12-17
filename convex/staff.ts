import { ConvexError, v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { MutationCtx, QueryCtx, mutation, query } from "./_generated/server";
import {
  isIsoDate,
  requireSchoolAdmin,
  requireSchoolViewer,
  signsInAsStaff,
} from "./lib/auth";
import { isHalfDayCount, leavePay } from "./lib/payroll";
import {
  indiaYearMonth,
  salaryForMonth,
  salarySchedule,
  type SalaryRate,
} from "./lib/salaryHistory";
import { clearPendingStaffAppeal, raiseAppeal, rupees } from "./lib/appeals";
import { isOfficeRole } from "./lib/roles";
import { staffRoleValidator, userStatusValidator } from "./lib/validators";

const MAX_MONTHLY_SALARY = 10_000_000;

const staffRowValidator = v.object({
  userId: v.id("users"),
  name: v.string(),
  email: v.optional(v.string()),
  phone: v.optional(v.string()),
  roleLabel: v.string(),
  status: userStatusValidator,
  monthlySalary: v.optional(v.number()),
  joiningDate: v.optional(v.string()),
});

function displayName(user: { name?: string; email?: string }) {
  const name = user.name?.trim();
  if (name) {
    return name;
  }
  return user.email?.trim() || "Unnamed staff";
}

function roleLabel(user: Doc<"users">) {
  if (user.role === "admin") {
    return "Admin";
  }
  if (user.role === "super_admin") {
    return "Super admin";
  }
  if (user.staffRole === "class_teacher") {
    return "Class teacher";
  }
  if (user.staffRole === "data_entry") {
    return "Data entry";
  }
  if (user.staffRole === "incharge") {
    return "Incharge";
  }
  if (user.staffRole === "driver") {
    return "Driver";
  }
  if (user.staffRole === "staff") {
    return "Staff";
  }
  if (user.staffRole === "observer") {
    return "Observer";
  }
  return "Teacher";
}

function isCalendarDate(value: string) {
  if (!isIsoDate(value)) {
    return false;
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function parseEmployment(monthlySalary: number, joiningDate: string) {
  if (!isCalendarDate(joiningDate)) {
    throw new ConvexError("Joining date must be a real date (YYYY-MM-DD)");
  }
  return {
    monthlySalary: normalizeSalary(monthlySalary),
    joiningDate,
  };
}

function normalizeSalary(value: number) {
  if (!Number.isFinite(value) || value < 0 || value > MAX_MONTHLY_SALARY) {
    throw new ConvexError("Monthly salary must be between 0 and 1,00,00,000");
  }
  const cents = Math.round(value * 100);
  if (Math.abs(value * 100 - cents) > 1e-6) {
    throw new ConvexError("Monthly salary can have at most two decimal places");
  }
  return cents / 100;
}

async function salaryRates(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const rows = await ctx.db
    .query("staffSalaries")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(200);
  const byMonth = new Map<string, { monthlySalary: number; created: number }>();
  for (const row of rows) {
    const current = byMonth.get(row.effectiveMonth);
    if (!current || row._creationTime >= current.created) {
      byMonth.set(row.effectiveMonth, {
        monthlySalary: row.monthlySalary,
        created: row._creationTime,
      });
    }
  }
  return [...byMonth.entries()].map(
    ([effectiveMonth, value]): SalaryRate => ({
      effectiveMonth,
      monthlySalary: value.monthlySalary,
    }),
  );
}

async function saveEmployment(
  ctx: MutationCtx,
  user: Doc<"users">,
  monthlySalary: number,
  joiningDate: string,
) {
  const employment = parseEmployment(monthlySalary, joiningDate);
  const previous = user.monthlySalary;
  if (previous !== undefined && previous !== employment.monthlySalary) {
    const joinMonth = employment.joiningDate.slice(0, 7);
    const changeMonth = indiaYearMonth();
    const revisions = await ctx.db
      .query("staffSalaries")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .take(200);
    if (revisions.length >= 200) {
      throw new ConvexError("This staff member already has 200 salary changes");
    }
    const effectiveMonth = changeMonth > joinMonth ? changeMonth : joinMonth;
    if (revisions.length === 0 && changeMonth > joinMonth) {
      await ctx.db.insert("staffSalaries", {
        userId: user._id,
        monthlySalary: previous,
        effectiveMonth: joinMonth,
      });
    }
    if (revisions.length > 0 || changeMonth > joinMonth) {
      const existing = revisions.find((row) => row.effectiveMonth === effectiveMonth);
      if (existing) {
        if (existing.monthlySalary !== employment.monthlySalary) {
          await ctx.db.patch("staffSalaries", existing._id, {
            monthlySalary: employment.monthlySalary,
          });
        }
      } else {
        await ctx.db.insert("staffSalaries", {
          userId: user._id,
          monthlySalary: employment.monthlySalary,
          effectiveMonth,
        });
      }
    }
  }
  await ctx.db.patch("users", user._id, employment);
}

export async function applyStaffEmployment(
  ctx: MutationCtx,
  userId: Id<"users">,
  monthlySalary: number,
  joiningDate: string,
) {
  const user = await ctx.db.get("users", userId);
  if (!user) {
    throw new ConvexError("Staff member not found");
  }
  await saveEmployment(ctx, user, monthlySalary, joiningDate);
}

async function listStaff(ctx: QueryCtx | MutationCtx) {
  const teachers = await ctx.db
    .query("users")
    .withIndex("by_role", (q) => q.eq("role", "teacher"))
    .take(200);
  const admins = await ctx.db
    .query("users")
    .withIndex("by_role", (q) => q.eq("role", "admin"))
    .take(50);
  const superAdmins = await ctx.db
    .query("users")
    .withIndex("by_role", (q) => q.eq("role", "super_admin"))
    .take(50);
  return [...teachers, ...admins, ...superAdmins].sort((a, b) =>
    displayName(a).localeCompare(displayName(b)),
  );
}

export const list = query({
  args: {},
  returns: v.array(staffRowValidator),
  handler: async (ctx) => {
    await requireSchoolViewer(ctx);
    const staff = await listStaff(ctx);
    return staff.map((user) => {
      const email = user.email?.trim();
      const phone = user.phone?.trim();
      return {
        userId: user._id,
        name: displayName(user),
        ...(email ? { email } : {}),
        ...(phone ? { phone } : {}),
        roleLabel: roleLabel(user),
        status: user.status,
        ...(user.monthlySalary !== undefined
          ? { monthlySalary: user.monthlySalary }
          : {}),
        ...(user.joiningDate ? { joiningDate: user.joiningDate } : {}),
      };
    });
  },
});

export const setEmployment = mutation({
  args: {
    userId: v.id("users"),
    monthlySalary: v.number(),
    joiningDate: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const actor = await requireSchoolAdmin(ctx);
    const target = await ctx.db.get("users", args.userId);
    if (!target || (target.role !== "teacher" && !isOfficeRole(target.role))) {
      throw new ConvexError("Staff member not found");
    }
    const employment = parseEmployment(args.monthlySalary, args.joiningDate);
    if (actor.role === "admin" && target.monthlySalary !== employment.monthlySalary) {
      const next = rupees(employment.monthlySalary);
      const summary =
        target.monthlySalary === undefined
          ? `${displayName(target)}'s monthly salary set to ${next}.`
          : `${displayName(target)}'s monthly salary changed from ${rupees(target.monthlySalary)} to ${next}.`;
      await clearPendingStaffAppeal(ctx, target._id, "salary");
      await raiseAppeal(ctx, {
        kind: "salary",
        status: "pending",
        summary,
        raisedBy: actor._id,
        staffUserId: target._id,
        proposedSalary: employment.monthlySalary,
        proposedJoiningDate: employment.joiningDate,
      });
      return null;
    }
    await saveEmployment(
      ctx,
      target,
      employment.monthlySalary,
      employment.joiningDate,
    );
    return null;
  },
});

const paymentModeValidator = v.union(v.literal("cash"), v.literal("online"));

const profileValidator = v.object({
  userId: v.id("users"),
  name: v.string(),
  email: v.optional(v.string()),
  phone: v.optional(v.string()),
  role: v.union(v.literal("teacher"), v.literal("admin"), v.literal("super_admin")),
  staffRole: v.optional(staffRoleValidator),
  roleLabel: v.string(),
  status: userStatusValidator,
  classId: v.optional(v.id("classes")),
  classIds: v.optional(v.array(v.id("classes"))),
  classLabels: v.array(v.string()),
  joiningDate: v.optional(v.string()),
  monthlySalary: v.optional(v.number()),
});

function isSalaryMonth(value: string) {
  if (!/^\d{4}-\d{2}$/.test(value)) {
    return false;
  }
  const month = Number(value.slice(5));
  return month >= 1 && month <= 12;
}

async function classLabel(
  ctx: QueryCtx | MutationCtx,
  classId: Id<"classes">,
) {
  const classroom = await ctx.db.get("classes", classId);
  return classroom ? `${classroom.name} ${classroom.section}`.trim() : null;
}

async function labelsFor(ctx: QueryCtx | MutationCtx, user: Doc<"users">) {
  if (user.staffRole === "class_teacher" && user.classId) {
    const label = await classLabel(ctx, user.classId);
    return label ? [label] : [];
  }
  if (user.staffRole === "incharge") {
    const labels: string[] = [];
    for (const classId of user.classIds ?? []) {
      const label = await classLabel(ctx, classId);
      if (label) {
        labels.push(label);
      }
    }
    return labels;
  }
  return [];
}

async function assertStaff(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const user = await ctx.db.get("users", userId);
  if (!user || (user.role !== "teacher" && !isOfficeRole(user.role))) {
    throw new ConvexError("Staff member not found");
  }
  return user;
}

function assignment(
  user: Doc<"users">,
  staffRole: Doc<"users">["staffRole"],
  classId?: Id<"classes">,
  classIds?: Id<"classes">[],
) {
  const {
    _id,
    _creationTime,
    classId: _classId,
    classIds: _classIds,
    ...rest
  } = user;
  return {
    ...rest,
    staffRole,
    ...(classId ? { classId } : {}),
    ...(classIds && classIds.length > 0 ? { classIds } : {}),
  };
}

export const profile = query({
  args: { userId: v.id("users") },
  returns: profileValidator,
  handler: async (ctx, args) => {
    await requireSchoolViewer(ctx);
    const user = await assertStaff(ctx, args.userId);
    const email = user.email?.trim();
    const phone = user.phone?.trim();
    const role: "teacher" | "admin" | "super_admin" =
      user.role === "admin" || user.role === "super_admin" ? user.role : "teacher";
    return {
      userId: user._id,
      name: displayName(user),
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      role,
      ...(user.staffRole ? { staffRole: user.staffRole } : {}),
      roleLabel: roleLabel(user),
      status: user.status,
      ...(user.classId ? { classId: user.classId } : {}),
      ...(user.classIds && user.classIds.length > 0 ? { classIds: user.classIds } : {}),
      classLabels: await labelsFor(ctx, user),
      ...(user.joiningDate ? { joiningDate: user.joiningDate } : {}),
      ...(user.monthlySalary !== undefined
        ? { monthlySalary: user.monthlySalary }
        : {}),
    };
  },
});

export const updateProfile = mutation({
  args: {
    userId: v.id("users"),
    name: v.string(),
    phone: v.string(),
    status: v.optional(userStatusValidator),
    staffRole: v.optional(staffRoleValidator),
    classId: v.optional(v.id("classes")),
    classIds: v.optional(v.array(v.id("classes"))),
    monthlySalary: v.optional(v.number()),
    joiningDate: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requireSchoolAdmin(ctx);
    const target = await assertStaff(ctx, args.userId);
    const superAdmin = isOfficeRole(admin.role);
    const name = args.name.trim();
    if (!name) {
      throw new ConvexError("Name is required");
    }
    const phone = args.phone.replace(/\D/g, "");
    if (phone && !/^[6-9]\d{9}$/.test(phone)) {
      throw new ConvexError("Enter a 10-digit mobile number");
    }
    if (phone && phone !== target.phone) {
      const taken = await ctx.db
        .query("users")
        .withIndex("phone", (q) => q.eq("phone", phone))
        .take(1);
      if (taken.some((user) => user._id !== target._id)) {
        throw new ConvexError("An account with this phone number already exists");
      }
    }
    const hasSalary = args.monthlySalary !== undefined;
    const hasDate = args.joiningDate !== undefined && args.joiningDate !== "";
    if (hasSalary !== hasDate) {
      throw new ConvexError(
        "Set both monthly salary and joining date, or leave both empty",
      );
    }
    if (hasSalary && args.joiningDate) {
      parseEmployment(args.monthlySalary as number, args.joiningDate);
    }
    if (superAdmin && args.status && admin._id === target._id && args.status !== "active") {
      throw new ConvexError("You cannot deactivate your own account");
    }
    await ctx.db.patch("users", target._id, {
      name,
      ...(phone ? { phone } : {}),
      ...(superAdmin && args.status ? { status: args.status } : {}),
    });
    if (hasSalary && args.joiningDate) {
      const employment = parseEmployment(
        args.monthlySalary as number,
        args.joiningDate,
      );
      if (admin.role === "admin" && target.monthlySalary !== employment.monthlySalary) {
        const next = rupees(employment.monthlySalary);
        const summary =
          target.monthlySalary === undefined
            ? `${displayName(target)}'s monthly salary set to ${next}.`
            : `${displayName(target)}'s monthly salary changed from ${rupees(target.monthlySalary)} to ${next}.`;
        await clearPendingStaffAppeal(ctx, target._id, "salary");
        await raiseAppeal(ctx, {
          kind: "salary",
          status: "pending",
          summary,
          raisedBy: admin._id,
          staffUserId: target._id,
          proposedSalary: employment.monthlySalary,
          proposedJoiningDate: employment.joiningDate,
        });
      } else {
        await saveEmployment(
          ctx,
          target,
          employment.monthlySalary,
          employment.joiningDate,
        );
      }
    }
    let current = await ctx.db.get("users", target._id);
    if (!current) {
      throw new ConvexError("Staff member not found");
    }
    if (!phone && current.phone) {
      const { _id, _creationTime, phone: _phone, phoneVerificationTime: _verified, ...rest } =
        current;
      await ctx.db.replace("users", current._id, rest);
      current = (await ctx.db.get("users", target._id)) ?? current;
    }
    if (!superAdmin || current.role !== "teacher" || !args.staffRole) {
      return null;
    }
    if (signsInAsStaff(current.staffRole) !== signsInAsStaff(args.staffRole)) {
      throw new ConvexError(
        "A sign-in role cannot be changed into a non-login role, or the reverse",
      );
    }
    if (args.staffRole === "class_teacher") {
      if (!args.classId) {
        throw new ConvexError("Select a class for the class teacher");
      }
      const classroom = await ctx.db.get("classes", args.classId);
      if (!classroom) {
        throw new ConvexError("Class not found");
      }
      const holders = await ctx.db
        .query("users")
        .withIndex("by_class", (q) => q.eq("classId", args.classId))
        .take(10);
      if (
        holders.some(
          (user) => user._id !== current?._id && user.staffRole === "class_teacher",
        )
      ) {
        throw new ConvexError("That class already has a class teacher");
      }
      await ctx.db.replace(
        "users",
        current._id,
        assignment(current, "class_teacher", args.classId),
      );
      return null;
    }
    if (args.staffRole === "incharge") {
      const classIds = [...new Set(args.classIds ?? [])];
      if (classIds.length === 0) {
        throw new ConvexError("Select at least one class for the incharge");
      }
      if (classIds.length > 40) {
        throw new ConvexError("Select 40 classes or fewer");
      }
      for (const classId of classIds) {
        const classroom = await ctx.db.get("classes", classId);
        if (!classroom) {
          throw new ConvexError("Class not found");
        }
      }
      await ctx.db.replace(
        "users",
        current._id,
        assignment(current, "incharge", undefined, classIds),
      );
      return null;
    }
    await ctx.db.replace("users", current._id, assignment(current, args.staffRole));
    return null;
  },
});

const monthPaymentValidator = v.object({
  id: v.id("staffPayments"),
  amount: v.number(),
  paidOn: v.string(),
  mode: paymentModeValidator,
  note: v.optional(v.string()),
});

const payStatusValidator = v.union(
  v.literal("PENDING"),
  v.literal("PARTIAL"),
  v.literal("PAID"),
);

const monthSalaryValidator = v.object({
  month: v.string(),
  salary: v.number(),
  totalLeaves: v.number(),
  paidLeavesAllowed: v.number(),
  unpaidLeaves: v.number(),
  leaveDeduction: v.number(),
  advanceAdjusted: v.number(),
  bonus: v.number(),
  netPayable: v.number(),
  applied: v.number(),
  left: v.number(),
  status: payStatusValidator,
  leaveKnown: v.boolean(),
});

const monthRowValidator = v.object({
  userId: v.id("users"),
  name: v.string(),
  roleLabel: v.string(),
  monthlySalary: v.optional(v.number()),
  joiningDate: v.optional(v.string()),
  monthSalaries: v.array(monthSalaryValidator),
  paid: v.number(),
  advance: v.number(),
  due: v.optional(v.number()),
  payments: v.array(monthPaymentValidator),
});

function monthAfter(month: string) {
  const [year, mon] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, mon, 1));
  const nextMonth = String(next.getUTCMonth() + 1).padStart(2, "0");
  return `${next.getUTCFullYear()}-${nextMonth}-01`;
}

async function absentLeavesByStaff(ctx: QueryCtx | MutationCtx, month: string) {
  const byMonth = await absentLeavesThrough(ctx, `${month}-01`, monthAfter(month));
  const counts = new Map<Id<"users">, number>();
  for (const [userId, months] of byMonth) {
    counts.set(userId, months.get(month) ?? 0);
  }
  return counts;
}

async function absentLeavesThrough(
  ctx: QueryCtx | MutationCtx,
  fromDate: string,
  untilDate: string,
) {
  const rows = await ctx.db
    .query("staffAttendance")
    .withIndex("by_date", (q) => q.gte("date", fromDate).lt("date", untilDate))
    .take(8000);
  const counts = new Map<Id<"users">, Map<string, number>>();
  for (const row of rows) {
    if (row.status !== "absent") {
      continue;
    }
    const byMonth = counts.get(row.teacherId) ?? new Map<string, number>();
    const month = row.date.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + 1);
    counts.set(row.teacherId, byMonth);
  }
  return counts;
}

function requireLeaveCount(value: number, label: string) {
  if (!isHalfDayCount(value)) {
    throw new ConvexError(`${label} must be between 0 and 31 in steps of 0.5`);
  }
  return Math.round(value * 2) / 2;
}

export const ledger = query({
  args: { asOf: v.string(), month: v.string() },
  returns: v.array(monthRowValidator),
  handler: async (ctx, args) => {
    await requireSchoolViewer(ctx);
    if (!isIsoDate(args.asOf)) {
      throw new ConvexError("Date must be YYYY-MM-DD");
    }
    if (!isSalaryMonth(args.month)) {
      throw new ConvexError("Salary month must be YYYY-MM");
    }
    const staff = await listStaff(ctx);
    const joiningDates = staff
      .map((user) => user.joiningDate)
      .filter((date): date is string => Boolean(date))
      .sort();
    const fromDate =
      joiningDates[0] && joiningDates[0] < args.asOf ? joiningDates[0] : args.asOf;
    const absences = await absentLeavesThrough(
      ctx,
      fromDate,
      monthAfter(args.asOf.slice(0, 7)),
    );
    return await Promise.all(
      staff.map(async (user) => {
        const payments = await ctx.db
          .query("staffPayments")
          .withIndex("by_user", (q) => q.eq("userId", user._id))
          .take(200);
        payments.sort(
          (a, b) => b.paidOn.localeCompare(a.paidOn) || b._creationTime - a._creationTime,
        );
        const paid =
          Math.round(payments.reduce((sum, payment) => sum + payment.amount, 0) * 100) / 100;
        const rates = await salaryRates(ctx, user._id);
        const scheduled =
          user.joiningDate && user.monthlySalary !== undefined
            ? salarySchedule(
                user.joiningDate,
                args.asOf,
                rates,
                rates.length === 0 ? user.monthlySalary : undefined,
              )
            : [];
        const payroll = await ctx.db
          .query("staffPayroll")
          .withIndex("by_user", (q) => q.eq("userId", user._id))
          .take(240);
        const payrollByMonth = new Map(payroll.map((row) => [row.month, row]));
        const absentByMonth = absences.get(user._id);
        const charges = scheduled.map((row) => {
          const stored = payrollByMonth.get(row.month);
          const baseSalary = stored?.baseSalary ?? row.salary;
          const totalLeaves = stored?.leavesEdited
            ? (stored.totalLeaves ?? 0)
            : (absentByMonth?.get(row.month) ?? 0);
          const pay = leavePay({
            baseSalary,
            totalLeaves,
            paidLeavesAllowed: stored?.paidLeavesAllowed,
            advanceAdjusted: stored?.advanceAdjusted,
            bonus: stored?.bonus,
          });
          return {
            month: row.month,
            salary: baseSalary,
            ...pay,
            leaveKnown: true,
          };
        });
        let pool = Math.round(paid * 100);
        const monthSalaries = charges.map((line) => {
          const charge = Math.round(line.netPayable * 100);
          const appliedCents = Math.min(charge, Math.max(0, pool));
          pool -= appliedCents;
          const leftCents = charge - appliedCents;
          const status =
            leftCents === 0 ? "PAID" : appliedCents > 0 ? "PARTIAL" : "PENDING";
          return {
            month: line.month,
            salary: line.salary,
            totalLeaves: line.totalLeaves,
            paidLeavesAllowed: line.paidLeavesAllowed,
            unpaidLeaves: line.unpaidLeaves,
            leaveDeduction: line.leaveDeduction,
            advanceAdjusted: line.advanceAdjusted,
            bonus: line.bonus,
            netPayable: line.netPayable,
            applied: appliedCents / 100,
            left: leftCents / 100,
            status: status as "PENDING" | "PARTIAL" | "PAID",
            leaveKnown: line.leaveKnown,
          };
        });
        const asOfMonth = args.asOf.slice(0, 7);
        const currentSalary =
          monthSalaries.find((row) => row.month === asOfMonth)?.salary ??
          user.monthlySalary;
        const earnedCents = monthSalaries.reduce(
          (sum, row) => sum + Math.round(row.netPayable * 100),
          0,
        );
        const due =
          user.monthlySalary !== undefined && user.joiningDate
            ? Math.max(0, (earnedCents - Math.round(paid * 100)) / 100)
            : undefined;
        const advance = monthSalaries.length === 0 ? paid : Math.max(0, pool) / 100;
        return {
          userId: user._id,
          name: displayName(user),
          roleLabel: roleLabel(user),
          ...(currentSalary !== undefined ? { monthlySalary: currentSalary } : {}),
          ...(user.joiningDate ? { joiningDate: user.joiningDate } : {}),
          monthSalaries,
          paid,
          advance,
          ...(due !== undefined ? { due } : {}),
          payments: payments.map((payment) => ({
            id: payment._id,
            amount: payment.amount,
            paidOn: payment.paidOn,
            mode: payment.mode,
            ...(payment.note ? { note: payment.note } : {}),
          })),
        };
      }),
    );
  },
});

export const recordPayment = mutation({
  args: {
    userId: v.id("users"),
    amount: v.number(),
    paidOn: v.string(),
    month: v.string(),
    mode: paymentModeValidator,
    note: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requireSchoolAdmin(ctx);
    await assertStaff(ctx, args.userId);
    if (!isIsoDate(args.paidOn)) {
      throw new ConvexError("Payment date must be YYYY-MM-DD");
    }
    if (!isSalaryMonth(args.month)) {
      throw new ConvexError("Salary month must be YYYY-MM");
    }
    if (!Number.isFinite(args.amount) || args.amount <= 0 || args.amount > MAX_MONTHLY_SALARY) {
      throw new ConvexError("Payment amount must be greater than 0 and at most 1,00,00,000");
    }
    const cents = Math.round(args.amount * 100);
    if (Math.abs(args.amount * 100 - cents) > 1e-6) {
      throw new ConvexError("Payment amount can have at most two decimal places");
    }
    const note = args.note?.trim();
    if (note && note.length > 200) {
      throw new ConvexError("Note must be 200 characters or fewer");
    }
    const existing = await ctx.db
      .query("staffPayments")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(200);
    if (existing.length >= 200) {
      throw new ConvexError("This staff member already has 200 salary payments");
    }
    await ctx.db.insert("staffPayments", {
      userId: args.userId,
      amount: cents / 100,
      paidOn: args.paidOn,
      month: args.month,
      mode: args.mode,
      ...(note ? { note } : {}),
      recordedBy: admin._id,
    });
    return null;
  },
});

async function payrollForMonth(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  month: string,
) {
  const rows = await ctx.db
    .query("staffPayroll")
    .withIndex("by_user_and_month", (q) => q.eq("userId", userId).eq("month", month))
    .take(1);
  return rows[0];
}

async function writePayroll(
  ctx: MutationCtx,
  user: Doc<"users">,
  month: string,
  totalLeaves: number,
  paidLeavesAllowed: number,
  leavesEdited: boolean,
) {
  if (!user.joiningDate || user.monthlySalary === undefined) {
    throw new ConvexError("Set a monthly salary and joining date before payroll");
  }
  if (user.joiningDate.slice(0, 7) > month) {
    throw new ConvexError("This month is before the staff member joined");
  }
  const rates = await salaryRates(ctx, user._id);
  const scheduled = salaryForMonth(
    month,
    rates,
    rates.length === 0 ? user.monthlySalary : undefined,
  );
  if (scheduled === undefined) {
    throw new ConvexError("No salary is set for this month");
  }
  const existing = await payrollForMonth(ctx, user._id, month);
  const baseSalary = existing?.baseSalary ?? scheduled;
  const pay = leavePay({
    baseSalary,
    totalLeaves,
    paidLeavesAllowed,
    advanceAdjusted: existing?.advanceAdjusted,
    bonus: existing?.bonus,
  });
  const fields = {
    userId: user._id,
    month,
    baseSalary,
    totalLeaves: pay.totalLeaves,
    paidLeavesAllowed: pay.paidLeavesAllowed,
    unpaidLeaves: pay.unpaidLeaves,
    leaveDeduction: pay.leaveDeduction,
    advanceAdjusted: pay.advanceAdjusted,
    bonus: pay.bonus,
    netPayable: pay.netPayable,
    ...(leavesEdited || existing?.leavesEdited ? { leavesEdited: true } : {}),
  };
  if (existing) {
    await ctx.db.patch("staffPayroll", existing._id, fields);
  } else {
    await ctx.db.insert("staffPayroll", fields);
  }
  return pay;
}

export const generatePayroll = mutation({
  args: { month: v.string() },
  returns: v.object({ updated: v.number() }),
  handler: async (ctx, args) => {
    await requireSchoolAdmin(ctx);
    if (!isSalaryMonth(args.month)) {
      throw new ConvexError("Salary month must be YYYY-MM");
    }
    const staff = await listStaff(ctx);
    const absences = await absentLeavesByStaff(ctx, args.month);
    let updated = 0;
    for (const user of staff) {
      if (!user.joiningDate || user.monthlySalary === undefined) {
        continue;
      }
      if (user.joiningDate.slice(0, 7) > args.month) {
        continue;
      }
      const existing = await payrollForMonth(ctx, user._id, args.month);
      const totalLeaves = existing?.leavesEdited
        ? (existing.totalLeaves ?? 0)
        : (absences.get(user._id) ?? 0);
      const paidLeavesAllowed = existing?.paidLeavesAllowed ?? 1;
      await writePayroll(
        ctx,
        user,
        args.month,
        totalLeaves,
        paidLeavesAllowed,
        Boolean(existing?.leavesEdited),
      );
      updated += 1;
    }
    return { updated };
  },
});

export const adjustLeaves = mutation({
  args: {
    userId: v.id("users"),
    month: v.string(),
    totalLeaves: v.number(),
    paidLeavesAllowed: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSchoolAdmin(ctx);
    if (!isSalaryMonth(args.month)) {
      throw new ConvexError("Salary month must be YYYY-MM");
    }
    const totalLeaves = requireLeaveCount(args.totalLeaves, "Total leaves");
    const paidLeavesAllowed = requireLeaveCount(
      args.paidLeavesAllowed,
      "Paid leaves",
    );
    const user = await assertStaff(ctx, args.userId);
    await writePayroll(ctx, user, args.month, totalLeaves, paidLeavesAllowed, true);
    return null;
  },
});

import type { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";

type Movement = FunctionReturnType<typeof api.cashFlow.summary>["movements"][number];
type CreditSource = NonNullable<Movement["source"]> | "otherCredit";
type ExpenseKind = NonNullable<Movement["expense"]> | "otherDebit";
type Category = CreditSource | ExpenseKind;

const creditLabels: Record<CreditSource, string> = {
  fee: "Fees",
  transport: "Transport",
  fund: "Funds",
  otherCredit: "Other credits",
};

const debitLabels: Record<ExpenseKind, string> = {
  salary: "Staff payments",
  office: "Office expenses",
  fuel: "Fuel",
  stock: "Stock",
  taken: "Funds taken",
  otherDebit: "Other debits",
};

const categoryLabels = { ...creditLabels, ...debitLabels };
const categoryOrder = Object.keys(categoryLabels) as Category[];

export type Week = {
  start: number;
  end: number;
  isCurrent: boolean;
  creditPaise: number;
  debitPaise: number;
  categoryPaise: Partial<Record<Category, number>>;
};

export function categoryTotals(week: Week) {
  return categoryOrder.flatMap((key) => {
    const paise = week.categoryPaise[key];
    if (paise === undefined) return [];
    return [{ key, label: categoryLabels[key], paise, credit: key in creditLabels }];
  });
}

export function schoolToday(now = new Date()) {
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

// Movement dates are already school calendar days. Use UTC for date arithmetic
// and display so the viewer's local time zone cannot shift a Sunday to Monday.
function monday(iso: string) {
  const date = new Date(`${iso}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw new Error("A cash flow date is invalid. Check the transaction dates.");
  }
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  return date.setUTCDate(date.getUTCDate() - daysSinceMonday);
}

export function weeklyTotals(movements: Movement[], today: string): Week[] {
  const current = monday(today);
  const weeks = new Map<number, Week>();

  function getWeek(start: number): Week {
    const existing = weeks.get(start);
    if (existing) return existing;

    const sunday = new Date(start);
    const week: Week = {
      start,
      end: sunday.setUTCDate(sunday.getUTCDate() + 6),
      isCurrent: start === current,
      creditPaise: 0,
      debitPaise: 0,
      categoryPaise: {},
    };
    weeks.set(start, week);
    return week;
  }

  getWeek(current);
  for (const movement of movements) {
    const week = getWeek(monday(movement.date));
    const paise = Math.round(movement.amount * 100);
    let category: Category;
    if (movement.direction === "credit") {
      week.creditPaise += paise;
      category = movement.source ?? "otherCredit";
    } else {
      week.debitPaise += paise;
      category = movement.expense ?? "otherDebit";
    }
    week.categoryPaise[category] = (week.categoryPaise[category] ?? 0) + paise;
  }
  return [...weeks.values()].sort((a, b) => b.start - a.start);
}

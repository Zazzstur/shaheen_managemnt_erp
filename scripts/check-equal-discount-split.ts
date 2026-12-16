import {
  allocateCollectionDiscount,
  buildFeeAccount,
} from "../convex/lib/feeLedger";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

function paise(value: number) {
  return Math.round(value * 100);
}

const mayToJuly = [
  { month: "2026-05", balance: 1000 },
  { month: "2026-06", balance: 1000 },
  { month: "2026-07", balance: 1000 },
];

const clearedMay = allocateCollectionDiscount({
  discount: 1000,
  months: mayToJuly,
});
assert(
  clearedMay.length === 1 &&
    clearedMay[0].month === "2026-05" &&
    clearedMay[0].amount === 1000,
  "discount should clear the oldest month first",
);

const partialJune = allocateCollectionDiscount({
  discount: 1500,
  months: mayToJuly,
});
assert(
  partialJune.map((line) => `${line.month}:${line.amount}`).join(",") ===
    "2026-05:1000,2026-06:500",
  "discount should continue into the next month when the first is full",
);

const unsorted = allocateCollectionDiscount({
  discount: 1000.1,
  months: [
    { month: "2026-07", balance: 1000 },
    { month: "2026-05", balance: 1000 },
    { month: "2026-06", balance: 0 },
  ],
});
assert(
  unsorted.map((line) => `${line.month}:${line.amount}`).join(",") ===
    "2026-05:1000,2026-07:0.1",
  "discount should skip a paid month and stay paise-accurate",
);
assert(
  paise(unsorted.reduce((sum, line) => sum + line.amount, 0)) === 100010,
  "partial discount must sum to the entered paise",
);

assert(
  allocateCollectionDiscount({ discount: 0, months: mayToJuly }).length === 0,
  "a zero discount records no lines",
);

let rejected = false;
try {
  allocateCollectionDiscount({ discount: 3000.01, months: mayToJuly });
} catch (error) {
  rejected =
    error instanceof Error &&
    error.message === "Discount cannot be larger than the dues being collected";
}
assert(rejected, "discount above the covered due must be rejected");

const discountFirst = buildFeeAccount({
  monthlyRate: 1000,
  paid: 2000,
  fromMonth: "2026-05",
  throughMonth: "2026-07",
  asOfMonth: "2026-07",
  feeYearStart: 2026,
  monthDiscounts: { "2026-05": 1000 },
  directedPayments: [{ amount: 2000 }],
});
assert(
  discountFirst.months.map((month) => `${month.month}:${month.discount}:${month.applied}:${month.balance}`).join(",") ===
    "2026-05:1000:0:0,2026-06:0:1000:0,2026-07:0:1000:0",
  "discount clears May, then cash pays June and July",
);

const partialThenCash = buildFeeAccount({
  monthlyRate: 1000,
  paid: 800,
  fromMonth: "2026-05",
  throughMonth: "2026-07",
  asOfMonth: "2026-07",
  feeYearStart: 2026,
  monthDiscounts: { "2026-05": 400 },
  directedPayments: [{ amount: 800 }],
});
assert(
  partialThenCash.months.map((month) => `${month.month}:${month.balance}:${month.applied}`).join(",") ===
    "2026-05:0:600,2026-06:800:200,2026-07:1000:0",
  "cash should finish the partly discounted month, then the next month",
);

const tickedLater = buildFeeAccount({
  monthlyRate: 1000,
  paid: 1000,
  fromMonth: "2026-05",
  throughMonth: "2026-07",
  asOfMonth: "2026-07",
  feeYearStart: 2026,
  monthDiscounts: { "2026-06": 1000 },
  directedPayments: [{ amount: 1000, months: ["2026-06", "2026-07"] }],
});
assert(
  tickedLater.months.map((month) => `${month.month}:${month.balance}`).join(",") ===
    "2026-05:1000,2026-06:0,2026-07:0",
  "ticked later months must leave the earlier month pending",
);

console.log(
  "discount then cash: oldest covered month first; unticked months stay pending",
);

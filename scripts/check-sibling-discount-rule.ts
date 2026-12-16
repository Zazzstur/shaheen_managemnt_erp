import { buildFeeAccount } from "../convex/lib/feeLedger";
import {
  fatherNameKey,
  siblingDiscountDecision,
} from "../convex/lib/siblingDiscountRule";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

assert(fatherNameKey("  Ali   Khan ") === "ali khan", "father name key");
assert(fatherNameKey("  ") === null, "blank father name");

const lowest = siblingDiscountDecision([
  { id: "a", status: "enrolled", admissionNumber: "10", monthlyFee: 2000 },
  { id: "b", status: "enrolled", admissionNumber: "11", monthlyFee: 1500 },
  { id: "c", status: "enrolled", admissionNumber: "12", monthlyFee: 1800 },
]);
assert(lowest.recipientId === "b" && !lowest.tiedForLowest, "lowest fee receives 100%");

const tie = siblingDiscountDecision([
  { id: "a", status: "enrolled", admissionNumber: "20", monthlyFee: 1000 },
  { id: "b", status: "enrolled", admissionNumber: "3", monthlyFee: 1000 },
  { id: "c", status: "enrolled", admissionNumber: "15", monthlyFee: 1200 },
]);
assert(
  tie.recipientId === "b" && tie.tiedForLowest,
  "tie goes to the lower admission number",
);

const four = siblingDiscountDecision([
  { id: "a", status: "enrolled", admissionNumber: "1", monthlyFee: 100 },
  { id: "b", status: "enrolled", admissionNumber: "2", monthlyFee: 80 },
  { id: "c", status: "enrolled", admissionNumber: "3", monthlyFee: 90 },
  { id: "d", status: "enrolled", admissionNumber: "4", monthlyFee: 50 },
]);
assert(four.recipientId === null, "four enrolled students get no sibling discount");

const pair = siblingDiscountDecision([
  { id: "a", status: "enrolled", admissionNumber: "1", monthlyFee: 100 },
  { id: "b", status: "enrolled", admissionNumber: "2", monthlyFee: 50 },
]);
assert(pair.recipientId === null, "two enrolled students get no sibling discount");

const withWithdrawn = siblingDiscountDecision([
  { id: "a", status: "enrolled", admissionNumber: "1", monthlyFee: 500 },
  { id: "b", status: "enrolled", admissionNumber: "2", monthlyFee: 400 },
  { id: "c", status: "withdrawn", admissionNumber: "3", monthlyFee: 100 },
  { id: "d", status: "enrolled", admissionNumber: "4", monthlyFee: 300 },
]);
assert(
  withWithdrawn.recipientId === "d" && withWithdrawn.enrolledCount === 3,
  "a withdrawn student does not count toward the three",
);

const over = buildFeeAccount({
  monthlyRate: 1000,
  paid: 0,
  fromMonth: "2026-04",
  throughMonth: "2026-04",
  asOfMonth: "2026-04",
  feeYearStart: 2026,
  monthDiscounts: { "2026-04": 1100 },
});
assert(over.months[0]?.discount === 1100, "statement lists concession plus on-the-spot discount");
assert(over.months[0]?.balance === 0, "left amount is not negative");
assert(over.due === 0, "due is not negative");

const generalOnly = buildFeeAccount({
  monthlyRate: 1000,
  paid: 0,
  fromMonth: "2026-04",
  throughMonth: "2026-04",
  asOfMonth: "2026-04",
  feeYearStart: 2026,
  monthDiscounts: { "2026-04": 200 },
});
assert(
  generalOnly.months[0]?.discount === 200 && generalOnly.months[0]?.balance === 800,
  "a sibling without the 100% discount keeps only the general concession",
);

console.log("sibling discount rule ok");

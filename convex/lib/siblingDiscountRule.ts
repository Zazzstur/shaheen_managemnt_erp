/**
 * Sibling discount is not a saved percent. A group pays 100% of the monthly
 * academic fee for one student only when exactly three members are enrolled.
 * The recipient is the lowest monthly fee, then the lower admission number.
 */

export type SiblingFeeMember = {
  id: string;
  status: string;
  admissionNumber: string;
  monthlyFee: number;
};

export type SiblingDiscountDecision = {
  enrolledCount: number;
  recipientId: string | null;
  tiedForLowest: boolean;
  lowestFee: number | null;
};

export function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

/** Father name stored on the student as guardianName. Matching is case-insensitive. */
export function fatherNameKey(value: string | undefined) {
  const text = value?.trim().replace(/\s+/g, " ").toLowerCase();
  return text ? text : null;
}

export function compareAdmissionNumbers(left: string, right: string) {
  const byNumber = left.trim().localeCompare(right.trim(), "en", {
    numeric: true,
    sensitivity: "base",
  });
  if (byNumber !== 0) {
    return byNumber;
  }
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

export function siblingDiscountDecision(
  members: readonly SiblingFeeMember[],
): SiblingDiscountDecision {
  const enrolled = members.filter((member) => member.status === "enrolled");
  if (enrolled.length !== 3) {
    return {
      enrolledCount: enrolled.length,
      recipientId: null,
      tiedForLowest: false,
      lowestFee: null,
    };
  }
  const lowestFee = enrolled.reduce(
    (min, member) => Math.min(min, roundMoney(member.monthlyFee)),
    Number.POSITIVE_INFINITY,
  );
  const tied = enrolled.filter(
    (member) => roundMoney(member.monthlyFee) === lowestFee,
  );
  const winner = [...tied].sort((left, right) => {
    const byAdmission = compareAdmissionNumbers(
      left.admissionNumber,
      right.admissionNumber,
    );
    if (byAdmission !== 0) {
      return byAdmission;
    }
    if (left.id < right.id) {
      return -1;
    }
    if (left.id > right.id) {
      return 1;
    }
    return 0;
  })[0];
  return {
    enrolledCount: 3,
    recipientId: winner.id,
    tiedForLowest: tied.length > 1,
    lowestFee,
  };
}

function inr(value: number) {
  return value.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  });
}

export function describeSiblingOutcome(
  members: readonly (SiblingFeeMember & { name: string })[],
) {
  const decision = siblingDiscountDecision(members);
  if (decision.recipientId === null || decision.lowestFee === null) {
    const count = decision.enrolledCount;
    const people =
      count === 1 ? "1 enrolled student" : `${count} enrolled students`;
    return {
      ...decision,
      summary: `This group has ${people}. The 100% sibling discount applies only when exactly three students are enrolled, so nobody in this group receives it.`,
    };
  }
  const enrolled = members.filter((member) => member.status === "enrolled");
  const winner = enrolled.find((member) => member.id === decision.recipientId);
  const winnerName = winner?.name ?? "This student";
  const winnerAdmission = winner?.admissionNumber ?? "";
  if (decision.tiedForLowest) {
    const tied = enrolled
      .filter((member) => roundMoney(member.monthlyFee) === decision.lowestFee)
      .sort((left, right) =>
        compareAdmissionNumbers(left.admissionNumber, right.admissionNumber),
      );
    const names = tied
      .map((member) => `${member.name} (admission ${member.admissionNumber})`)
      .join(", ");
    return {
      ...decision,
      summary: `${names} share the lowest monthly academic fee of ${inr(decision.lowestFee)}. ${winnerName} receives the 100% discount because admission number ${winnerAdmission} is the lowest of the tied admission numbers. The other siblings receive no sibling discount.`,
    };
  }
  return {
    ...decision,
    summary: `${winnerName} (admission ${winnerAdmission}) has the lowest monthly academic fee, ${inr(decision.lowestFee)}, and receives 100% off that fee for every month of the fee year. The other two siblings receive no sibling discount.`,
  };
}

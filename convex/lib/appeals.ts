import { Id } from "../_generated/dataModel";
import { MutationCtx } from "../_generated/server";

export function rupees(value: number) {
  return value.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export async function raiseAppeal(
  ctx: MutationCtx,
  appeal: {
    kind: "discount" | "salary" | "removal";
    summary: string;
    raisedBy: Id<"users">;
    studentId?: Id<"students">;
    staffUserId?: Id<"users">;
    status?: "pending" | "accepted";
    bracketId?: Id<"discountBrackets">;
    proposedSalary?: number;
    proposedJoiningDate?: string;
  },
) {
  const summary = appeal.summary.trim().slice(0, 400);
  if (!summary) {
    return;
  }
  await ctx.db.insert("appeals", {
    kind: appeal.kind,
    summary,
    raisedBy: appeal.raisedBy,
    createdAt: Date.now(),
    ...(appeal.status ? { status: appeal.status } : {}),
    ...(appeal.bracketId ? { bracketId: appeal.bracketId } : {}),
    ...(appeal.proposedSalary !== undefined
      ? { proposedSalary: appeal.proposedSalary }
      : {}),
    ...(appeal.proposedJoiningDate
      ? { proposedJoiningDate: appeal.proposedJoiningDate }
      : {}),
    ...(appeal.studentId ? { studentId: appeal.studentId } : {}),
    ...(appeal.staffUserId ? { staffUserId: appeal.staffUserId } : {}),
  });
}

export async function clearPendingStaffAppeal(
  ctx: MutationCtx,
  staffUserId: Id<"users">,
  kind: "salary" | "removal",
) {
  const rows = await ctx.db
    .query("appeals")
    .withIndex("by_staff", (q) => q.eq("staffUserId", staffUserId))
    .take(20);
  for (const row of rows) {
    if (row.kind === kind && row.status === "pending") {
      await ctx.db.delete("appeals", row._id);
    }
  }
}

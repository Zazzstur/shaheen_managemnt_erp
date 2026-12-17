import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { mergedStream, stream } from "convex-helpers/server/stream";
import { Doc } from "./_generated/dataModel";
import { MutationCtx, mutation, query } from "./_generated/server";
import schema from "./schema";
import { placeOnBracket } from "./discounts";
import { applyStaffEmployment } from "./staff";
import { removeTeacherAccount } from "./users";
import { requireExactSuperAdmin, requireSchoolAdmin } from "./lib/auth";

const appealValidator = v.object({
  id: v.id("appeals"),
  kind: v.union(
    v.literal("discount"),
    v.literal("salary"),
    v.literal("removal"),
  ),
  summary: v.string(),
  status: v.optional(
    v.union(v.literal("pending"), v.literal("accepted"), v.literal("rejected")),
  ),
  canAccept: v.boolean(),
  raisedByName: v.string(),
  createdAt: v.number(),
});

export const list = query({
  args: {
    section: v.union(v.literal("active"), v.literal("history")),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(appealValidator),
  handler: async (ctx, { section, paginationOpts }) => {
    await requireExactSuperAdmin(ctx);
    // Older recorded appeals have no status. Merge the indexed ranges so
    // history stays newest-first without scanning unrelated pending records.
    const byStatus = (status: Doc<"appeals">["status"]) =>
      stream(ctx.db, schema)
        .query("appeals")
        .withIndex("by_status", (q) => q.eq("status", status))
        .order("desc");
    const rows = section === "active"
      ? byStatus("pending")
      : mergedStream(
          [byStatus("accepted"), byStatus("rejected"), byStatus(undefined)],
          ["_creationTime"],
        );
    const result = await rows.paginate({
      ...paginationOpts,
      maximumRowsRead: 200,
    });
    const appeals = [];
    for (const row of result.page) {
      const raisedBy = await ctx.db.get("users", row.raisedBy);
      const raisedByName =
        raisedBy?.name?.trim() || raisedBy?.email?.trim() || "Admin";
      appeals.push({
        id: row._id,
        kind: row.kind,
        summary: row.summary,
        ...(row.status ? { status: row.status } : {}),
        canAccept:
          row.status === "pending" &&
          ((row.kind === "discount" &&
            row.bracketId !== undefined &&
            row.studentId !== undefined) ||
            (row.kind === "salary" &&
              row.staffUserId !== undefined &&
              row.proposedSalary !== undefined &&
              row.proposedJoiningDate !== undefined) ||
            (row.kind === "removal" && row.staffUserId !== undefined)),
        raisedByName,
        createdAt: row.createdAt,
      });
    }
    return { ...result, page: appeals };
  },
});

export const pendingStaff = query({
  args: {},
  returns: v.array(
    v.object({
      staffUserId: v.id("users"),
      kind: v.union(v.literal("salary"), v.literal("removal")),
    }),
  ),
  handler: async (ctx) => {
    await requireSchoolAdmin(ctx);
    const rows = await ctx.db.query("appeals").order("desc").take(200);
    const pending = [];
    for (const row of rows) {
      if (
        row.status === "pending" &&
        row.staffUserId &&
        (row.kind === "salary" || row.kind === "removal")
      ) {
        pending.push({ staffUserId: row.staffUserId, kind: row.kind });
      }
    }
    return pending;
  },
});

async function applyAppeal(ctx: MutationCtx, appeal: Doc<"appeals">) {
  if (
    appeal.kind === "discount" &&
    appeal.bracketId &&
    appeal.studentId
  ) {
    await placeOnBracket(ctx, appeal.bracketId, appeal.studentId);
    return;
  }
  if (
    appeal.kind === "salary" &&
    appeal.staffUserId &&
    appeal.proposedSalary !== undefined &&
    appeal.proposedJoiningDate
  ) {
    await applyStaffEmployment(
      ctx,
      appeal.staffUserId,
      appeal.proposedSalary,
      appeal.proposedJoiningDate,
    );
    return;
  }
  if (appeal.kind === "removal" && appeal.staffUserId) {
    const target = await ctx.db.get("users", appeal.staffUserId);
    if (!target || target.role !== "teacher") {
      throw new ConvexError("Only teacher logins can be deleted");
    }
    await removeTeacherAccount(ctx, appeal.staffUserId);
    return;
  }
  throw new ConvexError("This appeal is not waiting for a decision");
}

function appealOrder(kind: Doc<"appeals">["kind"]) {
  if (kind === "removal") {
    return 2;
  }
  if (kind === "salary") {
    return 1;
  }
  return 0;
}

export const accept = mutation({
  args: { appealId: v.id("appeals") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireExactSuperAdmin(ctx);
    const appeal = await ctx.db.get("appeals", args.appealId);
    if (!appeal || appeal.status !== "pending") {
      throw new ConvexError("This appeal is not waiting for a decision");
    }
    await applyAppeal(ctx, appeal);
    await ctx.db.patch("appeals", appeal._id, { status: "accepted" });
    return null;
  },
});

export const acceptAll = mutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    await requireExactSuperAdmin(ctx);
    const pending = await ctx.db
      .query("appeals")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .take(100);
    pending.sort(
      (left, right) =>
        appealOrder(left.kind) - appealOrder(right.kind) ||
        left.createdAt - right.createdAt,
    );
    let accepted = 0;
    for (const appeal of pending) {
      await applyAppeal(ctx, appeal);
      await ctx.db.patch("appeals", appeal._id, { status: "accepted" });
      accepted += 1;
    }
    return accepted;
  },
});

export const reject = mutation({
  args: { appealId: v.id("appeals") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireExactSuperAdmin(ctx);
    const appeal = await ctx.db.get("appeals", args.appealId);
    if (!appeal || appeal.status !== "pending") {
      throw new ConvexError("This appeal is not waiting for a decision");
    }
    await ctx.db.patch("appeals", appeal._id, { status: "rejected" });
    return null;
  },
});

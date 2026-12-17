import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { createAccount } from "@convex-dev/auth/server";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { type Doc, type Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  getCurrentUser,
  isAssignableTeacher,
  requireSuperAdmin,
  signsInAsStaff,
} from "./lib/auth";
import {
  allTimetableSlots,
  assistantIdsOf,
} from "./lib/timetableAssistants";
import { clearPendingStaffAppeal, raiseAppeal } from "./lib/appeals";
import { parseEmployment } from "./staff";
import {
  staffRoleValidator,
  userDocValidator,
  userRoleValidator,
} from "./lib/validators";

export const me = query({
  args: {},
  returns: v.union(userDocValidator, v.null()),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return null;
    }
    try {
      return await getCurrentUser(ctx);
    } catch {
      return null;
    }
  },
});

export const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    role: v.optional(userRoleValidator),
  },
  returns: v.object({
    page: v.array(userDocValidator),
    isDone: v.boolean(),
    continueCursor: v.string(),
    splitCursor: v.optional(v.union(v.string(), v.null())),
    pageStatus: v.optional(
      v.union(
        v.null(),
        v.literal("SplitRecommended"),
        v.literal("SplitRequired"),
      ),
    ),
  }),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    if (args.role) {
      return await ctx.db
        .query("users")
        .withIndex("by_role", (q) => q.eq("role", args.role!))
        .paginate(args.paginationOpts);
    }
    return await ctx.db.query("users").order("desc").paginate(args.paginationOpts);
  },
});

export const listByRole = query({
  args: { role: userRoleValidator },
  returns: v.array(userDocValidator),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    return await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", args.role))
      .take(200);
  },
});

export const listTeachers = query({
  args: {},
  returns: v.array(userDocValidator),
  handler: async (ctx) => {
    await requireSuperAdmin(ctx);
    return await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "teacher"))
      .take(200)
      .then((users) =>
        users.filter((user) => isAssignableTeacher(user)),
      );
  },
});

export const setRole = mutation({
  args: {
    userId: v.id("users"),
    role: userRoleValidator,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requireSuperAdmin(ctx);
    if (
      admin._id === args.userId &&
      args.role !== "admin" &&
      args.role !== "super_admin"
    ) {
      throw new Error("You cannot remove your own admin role");
    }
    const target = await ctx.db.get("users", args.userId);
    if (!target) {
      throw new Error("User not found");
    }
    await ctx.db.patch("users", args.userId, { role: args.role });
    return null;
  },
});

async function assertClassTeacherAvailable(
  ctx: MutationCtx,
  classId: Id<"classes">,
  exceptUserId?: Id<"users">,
) {
  const classroom = await ctx.db.get("classes", classId);
  if (!classroom) {
    throw new ConvexError("Class not found");
  }
  const holders = await ctx.db
    .query("users")
    .withIndex("by_class", (q) => q.eq("classId", classId))
    .take(10);
  const taken = holders.some(
    (user) => user._id !== exceptUserId && user.staffRole === "class_teacher",
  );
  if (taken) {
    throw new ConvexError("That class already has a class teacher");
  }
}

async function existingClassIds(ctx: MutationCtx, classIds: Id<"classes">[]) {
  const unique = [...new Set(classIds)];
  if (unique.length > 40) {
    throw new ConvexError("Select 40 classes or fewer");
  }
  for (const classId of unique) {
    const classroom = await ctx.db.get("classes", classId);
    if (!classroom) {
      throw new ConvexError("Class not found");
    }
  }
  return unique;
}

function staffProfile(
  target: Doc<"users">,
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
  } = target;
  return {
    ...rest,
    staffRole,
    ...(classId ? { classId } : {}),
    ...(classIds && classIds.length > 0 ? { classIds } : {}),
  };
}

export const setStaffRole = mutation({
  args: {
    userId: v.id("users"),
    staffRole: staffRoleValidator,
    classId: v.optional(v.id("classes")),
    classIds: v.optional(v.array(v.id("classes"))),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const target = await ctx.db.get("users", args.userId);
    if (!target) {
      throw new ConvexError("User not found");
    }
    if (target.role !== "teacher") {
      throw new ConvexError("Staff roles can only be assigned to teacher logins");
    }
    if (signsInAsStaff(target.staffRole) !== signsInAsStaff(args.staffRole)) {
      throw new ConvexError(
        "A sign-in role cannot be changed into a non-login role, or the reverse",
      );
    }
    if (args.staffRole === "class_teacher" && args.classId) {
      await assertClassTeacherAvailable(ctx, args.classId, args.userId);
      await ctx.db.replace(
        "users",
        args.userId,
        staffProfile(target, "class_teacher", args.classId),
      );
      return null;
    }
    if (args.staffRole === "class_teacher") {
      await ctx.db.replace(
        "users",
        args.userId,
        staffProfile(target, "class_teacher", target.classId),
      );
      return null;
    }
    if (args.staffRole === "incharge") {
      const classIds = await existingClassIds(
        ctx,
        args.classIds ?? (target.staffRole === "incharge" ? target.classIds ?? [] : []),
      );
      await ctx.db.replace(
        "users",
        args.userId,
        staffProfile(target, "incharge", undefined, classIds),
      );
      return null;
    }
    await ctx.db.replace(
      "users",
      args.userId,
      staffProfile(target, args.staffRole),
    );
    return null;
  },
});

export const setStatus = mutation({
  args: {
    userId: v.id("users"),
    status: v.union(
      v.literal("active"),
      v.literal("inactive"),
      v.literal("suspended"),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requireSuperAdmin(ctx);
    if (admin._id === args.userId && args.status !== "active") {
      throw new Error("You cannot deactivate your own account");
    }
    const target = await ctx.db.get("users", args.userId);
    if (!target) {
      throw new Error("User not found");
    }
    await ctx.db.patch("users", args.userId, { status: args.status });
    return null;
  },
});

export const assertSuperAdmin = internalQuery({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await requireSuperAdmin(ctx);
    return null;
  },
});

export const assertClassAvailable = internalQuery({
  args: { classId: v.id("classes") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const classroom = await ctx.db.get("classes", args.classId);
    if (!classroom) {
      throw new Error("Class not found");
    }
    const holders = await ctx.db
      .query("users")
      .withIndex("by_class", (q) => q.eq("classId", args.classId))
      .take(10);
    if (holders.some((user) => user.staffRole === "class_teacher")) {
      throw new Error("That class already has a class teacher");
    }
    return null;
  },
});

export const teacherEmailTaken = internalQuery({
  args: { email: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const existing = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", args.email))
      .unique();
    return existing !== null;
  },
});

export const teacherPhoneTaken = internalQuery({
  args: { phone: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const existing = await ctx.db
      .query("users")
      .withIndex("phone", (q) => q.eq("phone", args.phone))
      .take(1);
    return existing.length > 0;
  },
});

export const insertOfficeStaff = internalMutation({
  args: {
    name: v.string(),
    phone: v.string(),
    staffRole: v.union(v.literal("driver"), v.literal("staff")),
    monthlySalary: v.optional(v.number()),
    joiningDate: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    await ctx.db.insert("users", {
      name: args.name,
      phone: args.phone,
      role: "teacher",
      status: "active",
      staffRole: args.staffRole,
      ...(args.monthlySalary !== undefined
        ? { monthlySalary: args.monthlySalary }
        : {}),
      ...(args.joiningDate ? { joiningDate: args.joiningDate } : {}),
    });
    return null;
  },
});

export const assertClassesExist = internalQuery({
  args: { classIds: v.array(v.id("classes")) },
  returns: v.array(v.id("classes")),
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx);
    const unique = [...new Set(args.classIds)];
    if (unique.length === 0) {
      throw new Error("Select at least one class for the incharge");
    }
    if (unique.length > 40) {
      throw new Error("Select 40 classes or fewer");
    }
    for (const classId of unique) {
      const classroom = await ctx.db.get("classes", classId);
      if (!classroom) {
        throw new Error("Class not found");
      }
    }
    return unique;
  },
});

const timetableClassLabelsValidator = v.object({
  userId: v.id("users"),
  classLabels: v.array(v.string()),
});

async function timetableSlotsForUser(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
) {
  const slots = await allTimetableSlots(ctx);
  return slots.filter(
    (slot) =>
      slot.teacherId === userId || assistantIdsOf(slot).includes(userId),
  );
}

async function classDisplayLabel(
  ctx: QueryCtx | MutationCtx,
  classId: Id<"classes">,
  cache: Map<Id<"classes">, string>,
) {
  const cached = cache.get(classId);
  if (cached) {
    return cached;
  }
  const classroom = await ctx.db.get("classes", classId);
  const label = classroom
    ? `${classroom.name} ${classroom.section}`.trim()
    : "Unassigned class";
  cache.set(classId, label);
  return label;
}

export const timetableClassesByTeacher = query({
  args: {},
  returns: v.array(timetableClassLabelsValidator),
  handler: async (ctx) => {
    await requireSuperAdmin(ctx);
    const teachers = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "teacher"))
      .take(500);
    const labelsByClass = new Map<Id<"classes">, string>();
    const slots = await allTimetableSlots(ctx);
    const classIdsByTeacher = new Map<Id<"users">, Set<Id<"classes">>>();
    for (const slot of slots) {
      const teacherIds = new Set<Id<"users">>();
      if (slot.teacherId) {
        teacherIds.add(slot.teacherId);
      }
      for (const assistantId of assistantIdsOf(slot)) {
        teacherIds.add(assistantId);
      }
      for (const teacherId of teacherIds) {
        const classIds = classIdsByTeacher.get(teacherId) ?? new Set();
        classIds.add(slot.classId);
        classIdsByTeacher.set(teacherId, classIds);
      }
    }
    const rows = [];
    for (const teacher of teachers) {
      const classIds = classIdsByTeacher.get(teacher._id);
      if (!classIds || classIds.size === 0) {
        continue;
      }
      const labels = new Set<string>();
      for (const classId of classIds) {
        labels.add(await classDisplayLabel(ctx, classId, labelsByClass));
      }
      rows.push({
        userId: teacher._id,
        classLabels: [...labels].sort((a, b) => a.localeCompare(b)),
      });
    }
    return rows;
  },
});

export async function removeTeacherAccount(
  ctx: MutationCtx,
  userId: Id<"users">,
) {
  const assignedSlots = await timetableSlotsForUser(ctx, userId);
    for (const slot of assignedSlots) {
      const assistantTeacherIds = assistantIdsOf(slot).filter(
        (assistantId) => assistantId !== userId,
      );
      await ctx.db.replace("timetables", slot._id, {
        classId: slot.classId,
        dayOfWeek: slot.dayOfWeek,
        periodNumber: slot.periodNumber,
        subjectId: slot.subjectId,
        ...(slot.teacherId && slot.teacherId !== userId
          ? { teacherId: slot.teacherId }
          : {}),
        ...(assistantTeacherIds.length > 0 ? { assistantTeacherIds } : {}),
      });
    }

    const absences = await ctx.db
      .query("teacherAbsences")
      .filter((q) => q.eq(q.field("teacherId"), userId))
      .take(300);
    for (const absence of absences) {
      await ctx.db.delete("teacherAbsences", absence._id);
    }
    const attendance = await ctx.db
      .query("staffAttendance")
      .filter((q) => q.eq(q.field("teacherId"), userId))
      .take(300);
    for (const row of attendance) {
      await ctx.db.delete("staffAttendance", row._id);
    }
    const covers = await ctx.db
      .query("freeClassCovers")
      .filter((q) => q.eq(q.field("coverTeacherId"), userId))
      .take(300);
    for (const cover of covers) {
      await ctx.db.delete("freeClassCovers", cover._id);
    }

    const accounts = await ctx.db
      .query("authAccounts")
      .withIndex("userIdAndProvider", (q) => q.eq("userId", userId))
      .take(20);
    for (const account of accounts) {
      const codes = await ctx.db
        .query("authVerificationCodes")
        .withIndex("accountId", (q) => q.eq("accountId", account._id))
        .take(20);
      for (const code of codes) {
        await ctx.db.delete("authVerificationCodes", code._id);
      }
      await ctx.db.delete("authAccounts", account._id);
    }
    const sessions = await ctx.db
      .query("authSessions")
      .withIndex("userId", (q) => q.eq("userId", userId))
      .take(20);
    for (const session of sessions) {
      const tokens = await ctx.db
        .query("authRefreshTokens")
        .withIndex("sessionId", (q) => q.eq("sessionId", session._id))
        .take(20);
      for (const token of tokens) {
        await ctx.db.delete("authRefreshTokens", token._id);
      }
      await ctx.db.delete("authSessions", session._id);
    }

    const salaries = await ctx.db
      .query("staffSalaries")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(200);
    for (const salary of salaries) {
      await ctx.db.delete("staffSalaries", salary._id);
    }

    await ctx.db.delete("users", userId);
}

export const deleteTeacher = mutation({
  args: { userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requireSuperAdmin(ctx);
    if (admin._id === args.userId) {
      throw new ConvexError("You cannot delete your own account");
    }
    const target = await ctx.db.get("users", args.userId);
    if (!target || target.role !== "teacher") {
      throw new ConvexError("Only teacher logins can be deleted");
    }
    if (admin.role === "admin") {
      const name = target.name?.trim() || target.email?.trim() || "This teacher";
      await clearPendingStaffAppeal(ctx, target._id, "removal");
      await raiseAppeal(ctx, {
        kind: "removal",
        status: "pending",
        summary: `Appeal to remove ${name}.`,
        raisedBy: admin._id,
        staffUserId: target._id,
      });
      return null;
    }
    await removeTeacherAccount(ctx, args.userId);
    return null;
  },
});

export const renameSuperAdminsToAdmin = internalMutation({
  args: { keepEmail: v.string() },
  returns: v.number(),
  handler: async (ctx, args) => {
    const keep = args.keepEmail.trim().toLowerCase();
    const rows = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "super_admin"))
      .take(50);
    let renamed = 0;
    for (const user of rows) {
      if ((user.email ?? "").trim().toLowerCase() === keep) {
        continue;
      }
      await ctx.db.patch("users", user._id, { role: "admin" });
      renamed += 1;
    }
    return renamed;
  },
});

export const superAdminAccountState = internalMutation({
  args: { email: v.string() },
  returns: v.union(v.literal("missing"), v.literal("ready")),
  handler: async (ctx, args) => {
    const email = args.email.trim().toLowerCase();
    const existing = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", email))
      .unique();
    if (!existing) {
      return "missing";
    }
    if (existing.role !== "super_admin" || existing.status !== "active") {
      await ctx.db.patch("users", existing._id, {
        role: "super_admin",
        status: "active",
      });
    }
    return "ready";
  },
});

export const provisionSuperAdmin = internalAction({
  args: {
    email: v.string(),
    password: v.string(),
    name: v.string(),
  },
  returns: v.object({
    renamed: v.number(),
    created: v.boolean(),
  }),
  handler: async (ctx, args): Promise<{ renamed: number; created: boolean }> => {
    const email = args.email.trim().toLowerCase();
    const name = args.name.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Enter a valid email");
    }
    if (args.password.length < 8) {
      throw new Error("Password must be at least 8 characters");
    }
    if (!name) {
      throw new Error("Name is required");
    }
    const renamed: number = await ctx.runMutation(
      internal.users.renameSuperAdminsToAdmin,
      {
        keepEmail: email,
      },
    );
    const state = await ctx.runMutation(internal.users.superAdminAccountState, {
      email,
    });
    if (state === "ready") {
      return { renamed, created: false };
    }
    await createAccount(ctx, {
      provider: "password",
      account: { id: email, secret: args.password },
      profile: {
        email,
        name,
        role: "super_admin",
        status: "active",
      },
    });
    return { renamed, created: true };
  },
});

export const createTeacher = action({
  args: {
    name: v.string(),
    email: v.optional(v.string()),
    password: v.optional(v.string()),
    phone: v.string(),
    staffRole: v.optional(staffRoleValidator),
    classId: v.optional(v.id("classes")),
    classIds: v.optional(v.array(v.id("classes"))),
    monthlySalary: v.optional(v.number()),
    joiningDate: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.runQuery(internal.users.assertSuperAdmin, {});
    const name = args.name.trim();
    if (!name) {
      throw new Error("Name is required");
    }
    const phone = args.phone.replace(/\D/g, "");
    if (!/^[6-9]\d{9}$/.test(phone)) {
      throw new Error("Enter a 10-digit mobile number");
    }
    const phoneTaken = await ctx.runQuery(internal.users.teacherPhoneTaken, {
      phone,
    });
    if (phoneTaken) {
      throw new Error("An account with this phone number already exists");
    }
    const staffRole = args.staffRole ?? "teacher";
    const signsIn = staffRole !== "driver" && staffRole !== "staff";
    if (signsIn) {
      const email = args.email?.trim().toLowerCase() ?? "";
      const password = args.password ?? "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error("Enter a valid email");
      }
      if (password.length < 8) {
        throw new Error("Password must be at least 8 characters");
      }
      const taken = await ctx.runQuery(internal.users.teacherEmailTaken, {
        email,
      });
      if (taken) {
        throw new Error("An account with this email already exists");
      }
      if (staffRole === "class_teacher" && !args.classId) {
        throw new Error("Select a class for the class teacher");
      }
      if (staffRole === "class_teacher" && args.classId) {
        await ctx.runQuery(internal.users.assertClassAvailable, {
          classId: args.classId,
        });
      }
      const classIds =
        staffRole === "incharge"
          ? await ctx.runQuery(internal.users.assertClassesExist, {
              classIds: args.classIds ?? [],
            })
          : [];
      if (
        (args.monthlySalary === undefined) !== (args.joiningDate === undefined)
      ) {
        throw new Error(
          "Set both monthly salary and joining date, or leave both empty",
        );
      }
      const employment =
        args.monthlySalary !== undefined && args.joiningDate !== undefined
          ? parseEmployment(args.monthlySalary, args.joiningDate)
          : undefined;
      await createAccount(ctx, {
        provider: "password",
        account: { id: email, secret: password },
        profile: {
          email,
          name,
          phone,
          role: "teacher",
          status: "active",
          staffRole,
          ...(staffRole === "class_teacher" && args.classId
            ? { classId: args.classId }
            : {}),
          ...(staffRole === "incharge" ? { classIds } : {}),
          ...(employment ?? {}),
        },
      });
      return null;
    }
    if (
      (args.monthlySalary === undefined) !== (args.joiningDate === undefined)
    ) {
      throw new Error(
        "Set both monthly salary and joining date, or leave both empty",
      );
    }
    const employment =
      args.monthlySalary !== undefined && args.joiningDate !== undefined
        ? parseEmployment(args.monthlySalary, args.joiningDate)
        : undefined;
    await ctx.runMutation(internal.users.insertOfficeStaff, {
      name,
      phone,
      staffRole,
      ...(employment ?? {}),
    });
    return null;
  },
});

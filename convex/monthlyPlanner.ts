import { ConvexError, v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  canViewSchoolAdmin,
  getCurrentUser,
  isAssignableTeacher,
  isIncharge,
  rejectObserver,
} from "./lib/auth";
import { slotsTaughtBy } from "./lib/timetableAssistants";

const PLAN_MAX = 2000;

const classOptionValidator = v.object({
  classId: v.id("classes"),
  classLabel: v.string(),
});

const subjectOptionValidator = v.object({
  subjectId: v.id("subjects"),
  subjectName: v.string(),
});

const planRowValidator = v.object({
  week: v.number(),
  plan: v.string(),
});

const teachingPlanValidator = v.object({
  kind: v.literal("teaching"),
  classId: v.id("classes"),
  classLabel: v.string(),
  subjectId: v.id("subjects"),
  subjectName: v.string(),
  weeks: v.array(planRowValidator),
});

const inchargeDutyPlanValidator = v.object({
  kind: v.literal("incharge_duty"),
  classLabel: v.string(),
  weeks: v.array(planRowValidator),
});

const teacherPlanValidator = v.union(
  teachingPlanValidator,
  inchargeDutyPlanValidator,
);

function classLabel(classroom: { name: string; section: string }) {
  return `${classroom.name} ${classroom.section}`.trim();
}

function parseMonth(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new ConvexError("Choose a month");
  }
  const year = Number(month.slice(0, 4));
  if (year < 2000 || year > 2100) {
    throw new ConvexError("Choose a month");
  }
  return { year, monthNumber: Number(month.slice(5, 7)) };
}

function weeksInMonth(month: string) {
  const { year, monthNumber } = parseMonth(month);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const weeks: number[] = [];
  let startDay = 1;
  while (startDay <= lastDay && weeks.length < 6) {
    const weekday = new Date(Date.UTC(year, monthNumber - 1, startDay)).getUTCDay();
    const daysUntilSunday = weekday === 0 ? 0 : 7 - weekday;
    const endDay = Math.min(startDay + daysUntilSunday, lastDay);
    weeks.push(weeks.length + 1);
    startDay = endDay + 1;
  }
  return weeks;
}

function canReviewTeacherPlans(user: Doc<"users">) {
  return canViewSchoolAdmin(user) || isIncharge(user);
}

function weekPlans(rows: Array<{ week: number; plan: string }>) {
  return rows
    .filter((row) => row.week >= 1 && row.week <= 6)
    .map((row) => ({ week: row.week, plan: row.plan }))
    .sort((left, right) => left.week - right.week);
}

function canOpenPlanner(user: Doc<"users">) {
  if (canViewSchoolAdmin(user)) {
    return true;
  }
  return (
    user.role === "teacher" &&
    (user.staffRole === "teacher" ||
      user.staffRole === "class_teacher" ||
      user.staffRole === "incharge")
  );
}

async function requirePlannerUser(ctx: QueryCtx | MutationCtx) {
  const user = await getCurrentUser(ctx);
  if (!canOpenPlanner(user)) {
    throw new Error("Unauthorized: insufficient role");
  }
  return user;
}

async function classIdsFor(ctx: QueryCtx | MutationCtx, user: Doc<"users">) {
  if (canViewSchoolAdmin(user)) {
    const classes = await ctx.db.query("classes").take(200);
    return classes.map((classroom) => classroom._id);
  }
  const ids = new Set<Id<"classes">>();
  if (user.staffRole === "class_teacher" && user.classId) {
    ids.add(user.classId);
  }
  for (const classId of user.staffRole === "incharge" ? user.classIds ?? [] : []) {
    ids.add(classId);
  }
  const slots = await slotsTaughtBy(ctx, user._id);
  for (const slot of slots) {
    ids.add(slot.classId);
  }
  return [...ids];
}

function seesEverySubjectInClass(user: Doc<"users">) {
  return canViewSchoolAdmin(user);
}

async function subjectIdsForClass(
  ctx: QueryCtx | MutationCtx,
  user: Doc<"users">,
  classId: Id<"classes">,
) {
  const ids = new Set<Id<"subjects">>();
  if (seesEverySubjectInClass(user)) {
    const slots = await ctx.db
      .query("timetables")
      .withIndex("by_class", (q) => q.eq("classId", classId))
      .take(80);
    for (const slot of slots) {
      ids.add(slot.subjectId);
    }
    return [...ids];
  }
  const slots = await slotsTaughtBy(ctx, user._id);
  for (const slot of slots) {
    if (slot.classId === classId) {
      ids.add(slot.subjectId);
    }
  }
  return [...ids];
}

async function assertSubjectAccess(
  ctx: QueryCtx | MutationCtx,
  user: Doc<"users">,
  classId: Id<"classes">,
  subjectId: Id<"subjects">,
) {
  const subject = await ctx.db.get("subjects", subjectId);
  if (!subject) {
    throw new ConvexError("Subject not found");
  }
  const allowed = await subjectIdsForClass(ctx, user, classId);
  if (!allowed.includes(subjectId)) {
    throw new ConvexError(
      seesEverySubjectInClass(user)
        ? "This subject is not on the class timetable"
        : "You can only plan subjects you teach in this class",
    );
  }
  return subject;
}

async function assertClassAccess(
  ctx: QueryCtx | MutationCtx,
  user: Doc<"users">,
  classId: Id<"classes">,
) {
  const classroom = await ctx.db.get("classes", classId);
  if (!classroom) {
    throw new ConvexError("Class not found");
  }
  if (canViewSchoolAdmin(user)) {
    return classroom;
  }
  const ids = await classIdsFor(ctx, user);
  if (!ids.includes(classId)) {
    throw new ConvexError("You can only plan for your classes");
  }
  return classroom;
}

export const listClasses = query({
  args: {},
  returns: v.array(classOptionValidator),
  handler: async (ctx) => {
    const user = await requirePlannerUser(ctx);
    const ids = await classIdsFor(ctx, user);
    const options = [];
    for (const classId of ids) {
      const classroom = await ctx.db.get("classes", classId);
      if (!classroom) {
        continue;
      }
      options.push({
        classId: classroom._id,
        classLabel: classLabel(classroom),
      });
    }
    options.sort((left, right) => left.classLabel.localeCompare(right.classLabel));
    return options;
  },
});

export const listSubjects = query({
  args: { classId: v.id("classes") },
  returns: v.array(subjectOptionValidator),
  handler: async (ctx, args) => {
    const user = await requirePlannerUser(ctx);
    await assertClassAccess(ctx, user, args.classId);
    const ids = await subjectIdsForClass(ctx, user, args.classId);
    const options = [];
    for (const subjectId of ids) {
      const subject = await ctx.db.get("subjects", subjectId);
      if (!subject) {
        continue;
      }
      options.push({
        subjectId: subject._id,
        subjectName: subject.name,
      });
    }
    options.sort((left, right) =>
      left.subjectName.localeCompare(right.subjectName),
    );
    return options;
  },
});

export const forTeacherMonth = query({
  args: {
    teacherId: v.id("users"),
    month: v.string(),
  },
  returns: v.array(teacherPlanValidator),
  handler: async (ctx, args) => {
    const user = await requirePlannerUser(ctx);
    if (!canReviewTeacherPlans(user)) {
      throw new Error("Unauthorized: insufficient role");
    }
    parseMonth(args.month);
    const teacher = await ctx.db.get("users", args.teacherId);
    if (!teacher || !isAssignableTeacher(teacher)) {
      throw new ConvexError("Choose a teacher");
    }
    const slots = await slotsTaughtBy(ctx, teacher._id);
    const seen = new Set<string>();
    const groups = [];
    for (const slot of slots) {
      const key = `${slot.classId}:${slot.subjectId}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const classroom = await ctx.db.get("classes", slot.classId);
      const subject = await ctx.db.get("subjects", slot.subjectId);
      if (!classroom || !subject) {
        continue;
      }
      const rows = await ctx.db
        .query("monthlyPlans")
        .withIndex("by_class_subject_and_month", (q) =>
          q
            .eq("classId", slot.classId)
            .eq("subjectId", slot.subjectId)
            .eq("month", args.month),
        )
        .take(8);
      groups.push({
        kind: "teaching" as const,
        classId: classroom._id,
        classLabel: classLabel(classroom),
        subjectId: subject._id,
        subjectName: subject.name,
        weeks: weekPlans(rows),
      });
    }
    groups.sort(
      (left, right) =>
        left.classLabel.localeCompare(right.classLabel) ||
        left.subjectName.localeCompare(right.subjectName),
    );
    const dutyRows = await ctx.db
      .query("inchargeDutyPlans")
      .withIndex("by_teacher_and_month", (q) =>
        q.eq("teacherId", teacher._id).eq("month", args.month),
      )
      .take(8);
    if (isIncharge(teacher) || dutyRows.length > 0) {
      groups.push({
        kind: "incharge_duty" as const,
        classLabel: "Incharge duty",
        weeks: weekPlans(dutyRows),
      });
    }
    return groups;
  },
});

export const forClassMonth = query({
  args: {
    classId: v.id("classes"),
    subjectId: v.id("subjects"),
    month: v.string(),
  },
  returns: v.array(planRowValidator),
  handler: async (ctx, args) => {
    const user = await requirePlannerUser(ctx);
    parseMonth(args.month);
    await assertClassAccess(ctx, user, args.classId);
    await assertSubjectAccess(ctx, user, args.classId, args.subjectId);
    const rows = await ctx.db
      .query("monthlyPlans")
      .withIndex("by_class_subject_and_month", (q) =>
        q
          .eq("classId", args.classId)
          .eq("subjectId", args.subjectId)
          .eq("month", args.month),
      )
      .take(8);
    return weekPlans(rows);
  },
});

export const inchargeDutyForMonth = query({
  args: { month: v.string() },
  returns: v.array(planRowValidator),
  handler: async (ctx, args) => {
    const user = await requirePlannerUser(ctx);
    if (!isIncharge(user)) {
      throw new Error("Unauthorized: insufficient role");
    }
    parseMonth(args.month);
    const rows = await ctx.db
      .query("inchargeDutyPlans")
      .withIndex("by_teacher_and_month", (q) =>
        q.eq("teacherId", user._id).eq("month", args.month),
      )
      .take(8);
    return weekPlans(rows);
  },
});

export const saveInchargeDuty = mutation({
  args: {
    month: v.string(),
    week: v.number(),
    plan: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requirePlannerUser(ctx);
    rejectObserver(user);
    if (!isIncharge(user)) {
      throw new Error("Unauthorized: insufficient role");
    }
    if (!weeksInMonth(args.month).includes(args.week)) {
      throw new ConvexError("That week is not in this month");
    }
    const plan = args.plan.trim();
    if (plan.length > PLAN_MAX) {
      throw new ConvexError("Keep the week plan under 2000 characters");
    }
    const existing = await ctx.db
      .query("inchargeDutyPlans")
      .withIndex("by_teacher_month_and_week", (q) =>
        q.eq("teacherId", user._id).eq("month", args.month).eq("week", args.week),
      )
      .unique();
    if (!plan) {
      if (existing) {
        await ctx.db.delete(existing._id);
      }
      return null;
    }
    if (existing) {
      await ctx.db.patch(existing._id, { plan, enteredBy: user._id });
      return null;
    }
    await ctx.db.insert("inchargeDutyPlans", {
      teacherId: user._id,
      month: args.month,
      week: args.week,
      plan,
      enteredBy: user._id,
    });
    return null;
  },
});

export const save = mutation({
  args: {
    classId: v.id("classes"),
    subjectId: v.id("subjects"),
    month: v.string(),
    week: v.number(),
    plan: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requirePlannerUser(ctx);
    rejectObserver(user);
    await assertClassAccess(ctx, user, args.classId);
    await assertSubjectAccess(ctx, user, args.classId, args.subjectId);
    if (!weeksInMonth(args.month).includes(args.week)) {
      throw new ConvexError("That week is not in this month");
    }
    const plan = args.plan.trim();
    if (plan.length > PLAN_MAX) {
      throw new ConvexError("Keep the week plan under 2000 characters");
    }
    const existing = await ctx.db
      .query("monthlyPlans")
      .withIndex("by_class_subject_month_and_week", (q) =>
        q
          .eq("classId", args.classId)
          .eq("subjectId", args.subjectId)
          .eq("month", args.month)
          .eq("week", args.week),
      )
      .unique();
    if (!plan) {
      if (existing) {
        await ctx.db.delete(existing._id);
      }
      return null;
    }
    if (existing) {
      await ctx.db.patch(existing._id, { plan, enteredBy: user._id });
      return null;
    }
    await ctx.db.insert("monthlyPlans", {
      classId: args.classId,
      subjectId: args.subjectId,
      month: args.month,
      week: args.week,
      plan,
      enteredBy: user._id,
    });
    return null;
  },
});

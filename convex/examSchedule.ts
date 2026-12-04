import { ConvexError, v } from "convex/values";
import { Id } from "./_generated/dataModel";
import { MutationCtx, QueryCtx, mutation, query } from "./_generated/server";
import {
  rejectObserver,
  requireSchoolAdmin,
  requireSchoolViewer,
} from "./lib/auth";
import { studentName } from "./lib/studentName";

const categoryValidator = v.union(
  v.literal("class_test_1"),
  v.literal("half_yearly"),
  v.literal("class_test_2"),
  v.literal("annuals"),
);

const scheduleRowValidator = v.object({
  id: v.id("examSchedule"),
  date: v.string(),
  subjectId: v.id("subjects"),
  subjectName: v.string(),
  startTime: v.optional(v.string()),
  endTime: v.optional(v.string()),
});

const CATEGORY_TITLES = {
  class_test_1: "Periodic test 1",
  half_yearly: "Half yearly",
  class_test_2: "Periodic test 2",
  annuals: "Annuals",
} as const;

function cleanExamTime(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) {
    throw new ConvexError("Exam time must be HH:MM");
  }
  return trimmed;
}

function compareSchedule(
  left: { date: string; startTime?: string; subjectName: string },
  right: { date: string; startTime?: string; subjectName: string },
) {
  const byDate = left.date.localeCompare(right.date);
  if (byDate !== 0) {
    return byDate;
  }
  const byTime = (left.startTime ?? "99:99").localeCompare(
    right.startTime ?? "99:99",
  );
  if (byTime !== 0) {
    return byTime;
  }
  return left.subjectName.localeCompare(right.subjectName);
}

function isRealIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split("-").map(Number);
  if (year < 2000 || year > 2100) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

async function requireClass(
  ctx: QueryCtx | MutationCtx,
  classId: Id<"classes">,
) {
  const classroom = await ctx.db.get("classes", classId);
  if (!classroom) {
    throw new ConvexError("Class not found");
  }
  return classroom;
}

async function assertSubjectOnClass(
  ctx: QueryCtx | MutationCtx,
  classId: Id<"classes">,
  subjectId: Id<"subjects">,
) {
  const subject = await ctx.db.get("subjects", subjectId);
  if (!subject) {
    throw new ConvexError("Subject not found");
  }
  const slots = await ctx.db
    .query("timetables")
    .withIndex("by_class", (q) => q.eq("classId", classId))
    .take(80);
  if (!slots.some((slot) => slot.subjectId === subjectId)) {
    throw new ConvexError("This subject is not on the class timetable");
  }
  return subject;
}

export const list = query({
  args: {
    classId: v.id("classes"),
    category: categoryValidator,
  },
  returns: v.array(scheduleRowValidator),
  handler: async (ctx, args) => {
    await requireSchoolViewer(ctx);
    await requireClass(ctx, args.classId);
    const rows = await ctx.db
      .query("examSchedule")
      .withIndex("by_class_and_category", (q) =>
        q.eq("classId", args.classId).eq("category", args.category),
      )
      .take(400);
    const result = [];
    for (const row of rows) {
      const subject = await ctx.db.get("subjects", row.subjectId);
      result.push({
        id: row._id,
        date: row.date,
        subjectId: row.subjectId,
        subjectName: subject?.name ?? "Unknown subject",
        ...(row.startTime ? { startTime: row.startTime } : {}),
        ...(row.endTime ? { endTime: row.endTime } : {}),
      });
    }
    result.sort((a, b) => compareSchedule(a, b));
    return result;
  },
});

export const save = mutation({
  args: {
    classId: v.id("classes"),
    category: categoryValidator,
    date: v.string(),
    subjectId: v.id("subjects"),
    slotId: v.optional(v.id("examSchedule")),
    startTime: v.optional(v.string()),
    endTime: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireSchoolAdmin(ctx);
    rejectObserver(user);
    if (!isRealIsoDate(args.date)) {
      throw new ConvexError("Exam date must be a real date (YYYY-MM-DD)");
    }
    const startTime =
      args.startTime === undefined ? undefined : cleanExamTime(args.startTime);
    const endTime =
      args.endTime === undefined ? undefined : cleanExamTime(args.endTime);
    await requireClass(ctx, args.classId);
    await assertSubjectOnClass(ctx, args.classId, args.subjectId);
    const existing = args.slotId ? await ctx.db.get("examSchedule", args.slotId) : null;
    if (
      args.slotId &&
      (!existing ||
        existing.classId !== args.classId ||
        existing.category !== args.category ||
        existing.date !== args.date)
    ) {
      throw new ConvexError("Exam not found");
    }
    const nextStart = startTime === undefined ? (existing?.startTime ?? "") : startTime;
    const nextEnd = endTime === undefined ? (existing?.endTime ?? "") : endTime;
    if (nextStart && nextEnd && nextStart >= nextEnd) {
      throw new ConvexError("Exam end time must be after the start time");
    }
    const doc = {
      classId: args.classId,
      category: args.category,
      date: args.date,
      subjectId: args.subjectId,
      ...(nextStart ? { startTime: nextStart } : {}),
      ...(nextEnd ? { endTime: nextEnd } : {}),
    };
    if (existing) {
      const unchanged =
        existing.subjectId === args.subjectId &&
        (existing.startTime ?? "") === nextStart &&
        (existing.endTime ?? "") === nextEnd;
      if (!unchanged) {
        await ctx.db.replace("examSchedule", existing._id, doc);
      }
      return null;
    }
    await ctx.db.insert("examSchedule", doc);
    return null;
  },
});

export const remove = mutation({
  args: {
    classId: v.id("classes"),
    category: categoryValidator,
    date: v.string(),
    slotId: v.optional(v.id("examSchedule")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireSchoolAdmin(ctx);
    rejectObserver(user);
    if (!isRealIsoDate(args.date)) {
      throw new ConvexError("Exam date must be a real date (YYYY-MM-DD)");
    }
    await requireClass(ctx, args.classId);
    if (args.slotId) {
      const existing = await ctx.db.get("examSchedule", args.slotId);
      if (
        existing &&
        existing.classId === args.classId &&
        existing.category === args.category &&
        existing.date === args.date
      ) {
        await ctx.db.delete("examSchedule", existing._id);
      }
      return null;
    }
    const rows = await ctx.db
      .query("examSchedule")
      .withIndex("by_class_category_and_date", (q) =>
        q
          .eq("classId", args.classId)
          .eq("category", args.category)
          .eq("date", args.date),
      )
      .take(40);
    for (const row of rows) {
      await ctx.db.delete("examSchedule", row._id);
    }
    return null;
  },
});

const admitStudentValidator = v.object({
  studentId: v.id("students"),
  studentName: v.string(),
  fatherName: v.string(),
  admissionNumber: v.string(),
  classLabel: v.string(),
});

const admitScheduleLineValidator = v.object({
  date: v.string(),
  subjectName: v.string(),
  startTime: v.optional(v.string()),
  endTime: v.optional(v.string()),
});

export const admitCards = query({
  args: {
    classId: v.id("classes"),
    category: categoryValidator,
  },
  returns: v.object({
    classLabel: v.string(),
    categoryTitle: v.string(),
    schedule: v.array(admitScheduleLineValidator),
    students: v.array(admitStudentValidator),
  }),
  handler: async (ctx, args) => {
    await requireSchoolViewer(ctx);
    const classroom = await requireClass(ctx, args.classId);
    const classLabel = `${classroom.name} ${classroom.section}`.trim();
    const rows = await ctx.db
      .query("examSchedule")
      .withIndex("by_class_and_category", (q) =>
        q.eq("classId", args.classId).eq("category", args.category),
      )
      .take(400);
    const schedule = [];
    for (const row of rows) {
      const subject = await ctx.db.get("subjects", row.subjectId);
      const subjectName = subject?.name.trim() ?? "";
      if (!subjectName) {
        continue;
      }
      schedule.push({
        date: row.date,
        subjectName,
        ...(row.startTime ? { startTime: row.startTime } : {}),
        ...(row.endTime ? { endTime: row.endTime } : {}),
      });
    }
    schedule.sort((a, b) => compareSchedule(a, b));

    const enrolled = await ctx.db
      .query("students")
      .withIndex("by_class", (q) => q.eq("classId", args.classId))
      .take(300);
    const students = enrolled
      .filter((student) => student.status === "enrolled")
      .map((student) => ({
        studentId: student._id,
        studentName: studentName(student),
        fatherName: student.guardianName?.trim() ?? "",
        admissionNumber: student.admissionNumber,
        classLabel,
      }))
      .sort((a, b) => a.studentName.localeCompare(b.studentName));

    return {
      classLabel,
      categoryTitle: CATEGORY_TITLES[args.category],
      schedule,
      students,
    };
  },
});

import { ConvexError, v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { MutationCtx, QueryCtx, mutation, query } from "./_generated/server";
import {
  isIsoDate,
  rejectObserver,
  requireRoles,
  requireSchoolViewer,
} from "./lib/auth";
import {
  categoryMaximaValidator,
  type ClassMaxima,
  isNotebookOrEnrichmentCategory,
  loadClassMaxima,
  maxForCategory,
  maximaForSubject,
  offersEnrichmentAndNotebook,
} from "./lib/examMaxima";
import { studentName } from "./lib/studentName";

async function assertTeacherAssigned(
  ctx: QueryCtx | MutationCtx,
  user: Doc<"users">,
  classId: Id<"classes">,
  subjectId: Id<"subjects">,
) {
  if (user.role !== "teacher") {
    return;
  }
  const slots = await ctx.db
    .query("timetables")
    .withIndex("by_teacher", (q) => q.eq("teacherId", user._id))
    .take(200);
  const assigned = slots.some(
    (slot) => slot.classId === classId && slot.subjectId === subjectId,
  );
  if (!assigned) {
    throw new ConvexError(
      "Only the main teacher can enter marks for this class and subject",
    );
  }
}

const storedMarkValidator = v.union(v.number(), v.literal("AB"));

const reportLineValidator = v.object({
  subjectId: v.id("subjects"),
  subjectName: v.string(),
  marksObtained: storedMarkValidator,
  maxMarks: v.number(),
  remarks: v.optional(v.string()),
});

const studentReportValidator = v.object({
  studentId: v.id("students"),
  studentName: v.string(),
  admissionNumber: v.string(),
  guardianName: v.optional(v.string()),
  attendanceMarked: v.number(),
  attendancePresent: v.number(),
  attendancePercent: v.union(v.number(), v.null()),
  lines: v.array(reportLineValidator),
});

export const forClass = query({
  args: {
    classId: v.id("classes"),
    title: v.string(),
  },
  returns: v.object({
    classLabel: v.string(),
    students: v.array(studentReportValidator),
  }),
  handler: async (ctx, args) => {
    await requireRoles(ctx, ["super_admin", "teacher"]);
    const classroom = await ctx.db.get("classes", args.classId);
    if (!classroom) {
      throw new Error("Class not found");
    }
    const title = args.title.trim().toLowerCase();
    const exams = await ctx.db
      .query("exams")
      .withIndex("by_class", (q) => q.eq("classId", args.classId))
      .take(80);
    const termExams = title
      ? exams.filter((exam) => exam.title.trim().toLowerCase() === title)
      : [];
    const subjects = new Map<string, string>();
    for (const exam of termExams) {
      const subject = await ctx.db.get("subjects", exam.subjectId);
      subjects.set(exam.subjectId, subject?.name ?? "Unknown subject");
    }

    const students = await ctx.db
      .query("students")
      .withIndex("by_class", (q) => q.eq("classId", args.classId))
      .take(80);

    const rows = [];
    for (const student of students) {
      if (student.status !== "enrolled") {
        continue;
      }
      const lines = [];
      for (const exam of termExams) {
        const mark = await ctx.db
          .query("marks")
          .withIndex("by_exam_and_student", (q) =>
            q.eq("examId", exam._id).eq("studentId", student._id),
          )
          .unique();
        if (!mark) {
          continue;
        }
        lines.push({
          subjectId: exam.subjectId,
          subjectName: subjects.get(exam.subjectId) ?? "Unknown subject",
          marksObtained: mark.marksObtained,
          maxMarks: exam.maxMarks,
          remarks: mark.remarks,
        });
      }
      const attendance = await ctx.db
        .query("attendance")
        .withIndex("by_student", (q) => q.eq("studentId", student._id))
        .take(120);
      const attendancePresent = attendance.filter(
        (row) => row.status === "present" || row.status === "late",
      ).length;
      rows.push({
        studentId: student._id,
        studentName: studentName(student),
        admissionNumber: student.admissionNumber,
        guardianName: student.guardianName,
        attendanceMarked: attendance.length,
        attendancePresent,
        attendancePercent:
          attendance.length === 0
            ? null
            : Math.round((attendancePresent / attendance.length) * 100),
        lines,
      });
    }
    rows.sort((a, b) => a.studentName.localeCompare(b.studentName));
    return {
      classLabel: `${classroom.name} ${classroom.section}`.trim(),
      students: rows,
    };
  },
});

export const saveLine = mutation({
  args: {
    classId: v.id("classes"),
    title: v.string(),
    date: v.string(),
    subjectId: v.id("subjects"),
    studentId: v.id("students"),
    marksObtained: v.number(),
    maxMarks: v.number(),
    remarks: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireRoles(ctx, ["teacher"]);
    rejectObserver(user);
    const title = args.title.trim();
    if (!title) {
      throw new Error("Report title is required");
    }
    if (!isIsoDate(args.date)) {
      throw new Error("Report date must be YYYY-MM-DD");
    }
    if (!Number.isFinite(args.maxMarks) || args.maxMarks <= 0) {
      throw new Error("Max marks must be greater than 0");
    }
    if (
      !Number.isFinite(args.marksObtained) ||
      args.marksObtained < 0 ||
      args.marksObtained > args.maxMarks
    ) {
      throw new Error("Marks must be between 0 and max marks");
    }
    const classroom = await ctx.db.get("classes", args.classId);
    if (!classroom) {
      throw new Error("Class not found");
    }
    const subject = await ctx.db.get("subjects", args.subjectId);
    if (!subject) {
      throw new Error("Subject not found");
    }
    const student = await ctx.db.get("students", args.studentId);
    if (!student || student.classId !== args.classId || student.status !== "enrolled") {
      throw new Error("Student is not enrolled in this class");
    }

    const exams = await ctx.db
      .query("exams")
      .withIndex("by_class", (q) => q.eq("classId", args.classId))
      .take(80);
    const existingExam = exams.find(
      (item) =>
        item.subjectId === args.subjectId &&
        item.title.trim().toLowerCase() === title.toLowerCase(),
    );
    const examId = existingExam
      ? existingExam._id
      : await ctx.db.insert("exams", {
          title,
          classId: args.classId,
          subjectId: args.subjectId,
          date: args.date,
          maxMarks: args.maxMarks,
        });
    const exam = existingExam ?? (await ctx.db.get("exams", examId));
    if (!exam) {
      throw new Error("Could not save this subject");
    }
    if (args.marksObtained > exam.maxMarks) {
      throw new Error(`Marks cannot exceed ${exam.maxMarks} for this subject`);
    }

    const existing = await ctx.db
      .query("marks")
      .withIndex("by_exam_and_student", (q) =>
        q.eq("examId", exam._id).eq("studentId", args.studentId),
      )
      .unique();
    const remarks = args.remarks?.trim() || undefined;
    if (existing) {
      await ctx.db.patch("marks", existing._id, {
        marksObtained: args.marksObtained,
        remarks,
      });
    } else {
      await ctx.db.insert("marks", {
        examId: exam._id,
        studentId: args.studentId,
        marksObtained: args.marksObtained,
        remarks,
      });
    }
    return null;
  },
});

export const saveSubjectMarks = mutation({
  args: {
    classId: v.id("classes"),
    title: v.string(),
    date: v.string(),
    subjectId: v.id("subjects"),
    maxMarks: v.number(),
    marks: v.array(
      v.object({
        studentId: v.id("students"),
        marksObtained: v.number(),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireRoles(ctx, ["teacher"]);
    rejectObserver(user);
    const title = args.title.trim();
    if (!title) {
      throw new Error("Report title is required");
    }
    if (!isIsoDate(args.date)) {
      throw new Error("Report date must be YYYY-MM-DD");
    }
    if (!Number.isFinite(args.maxMarks) || args.maxMarks <= 0) {
      throw new Error("Max marks must be greater than 0");
    }
    if (args.marks.length === 0) {
      throw new Error("Enter marks for at least one student");
    }
    if (args.marks.length > 80) {
      throw new Error("Too many students in one save");
    }
    const classroom = await ctx.db.get("classes", args.classId);
    if (!classroom) {
      throw new Error("Class not found");
    }
    const subject = await ctx.db.get("subjects", args.subjectId);
    if (!subject) {
      throw new Error("Subject not found");
    }
    for (const mark of args.marks) {
      if (
        !Number.isFinite(mark.marksObtained) ||
        mark.marksObtained < 0 ||
        mark.marksObtained > args.maxMarks
      ) {
        throw new Error("Each mark must be between 0 and the max marks");
      }
      const student = await ctx.db.get("students", mark.studentId);
      if (
        !student ||
        student.classId !== args.classId ||
        student.status !== "enrolled"
      ) {
        throw new Error("Student is not enrolled in this class");
      }
    }

    const exams = await ctx.db
      .query("exams")
      .withIndex("by_class", (q) => q.eq("classId", args.classId))
      .take(80);
    const existingExam = exams.find(
      (item) =>
        item.subjectId === args.subjectId &&
        item.title.trim().toLowerCase() === title.toLowerCase(),
    );
    const examId = existingExam
      ? existingExam._id
      : await ctx.db.insert("exams", {
          title,
          classId: args.classId,
          subjectId: args.subjectId,
          date: args.date,
          maxMarks: args.maxMarks,
        });
    if (existingExam && existingExam.maxMarks !== args.maxMarks) {
      const stored = await ctx.db
        .query("marks")
        .withIndex("by_exam", (q) => q.eq("examId", existingExam._id))
        .take(80);
      for (const row of stored) {
        const incoming = args.marks.find(
          (mark) => mark.studentId === row.studentId,
        );
        const stored = row.marksObtained;
        const value =
          incoming?.marksObtained ??
          (typeof stored === "number" ? stored : undefined);
        if (typeof value === "number" && value > args.maxMarks) {
          throw new Error("Max marks is lower than a mark already saved");
        }
      }
      await ctx.db.patch("exams", examId, { maxMarks: args.maxMarks });
    }

    for (const mark of args.marks) {
      const existing = await ctx.db
        .query("marks")
        .withIndex("by_exam_and_student", (q) =>
          q.eq("examId", examId).eq("studentId", mark.studentId),
        )
        .unique();
      if (existing) {
        await ctx.db.patch("marks", existing._id, {
          marksObtained: mark.marksObtained,
        });
      } else {
        await ctx.db.insert("marks", {
          examId,
          studentId: mark.studentId,
          marksObtained: mark.marksObtained,
        });
      }
    }
    return null;
  },
});

const reportCategoryValidator = v.union(
  v.literal("class_test_1"),
  v.literal("notebook_1"),
  v.literal("enrichment_1"),
  v.literal("written_1"),
  v.literal("class_test_2"),
  v.literal("notebook_2"),
  v.literal("enrichment_2"),
  v.literal("written_2"),
);

// One class stores an exam per subject for every category below.
// maxMarks here are the defaults used when a class has no max-marks group.
const categoryExamScan = 320;

// Older periodic exams are still titled "Class test 1/2".
// Written papers saved before this split are titled "Half yearly written"
// or "Annual written". Combined "Half yearly" / "Annual" rows are read below
// and are not renamed, so notebook and enrichment on those rows stay intact.
const categoryMeta = {
  class_test_1: {
    title: "Periodic test 1",
    legacyTitles: ["Class test 1"],
    maxMarks: 20,
  },
  notebook_1: {
    title: "Notebook 1",
    legacyTitles: [],
    maxMarks: 5,
  },
  enrichment_1: {
    title: "Subject enrichment 1",
    legacyTitles: [],
    maxMarks: 5,
  },
  written_1: {
    title: "Written 1",
    legacyTitles: ["Half yearly written"],
    maxMarks: 80,
  },
  class_test_2: {
    title: "Periodic test 2",
    legacyTitles: ["Class test 2"],
    maxMarks: 20,
  },
  notebook_2: {
    title: "Notebook 2",
    legacyTitles: [],
    maxMarks: 5,
  },
  enrichment_2: {
    title: "Subject enrichment 2",
    legacyTitles: [],
    maxMarks: 5,
  },
  written_2: {
    title: "Written 2",
    legacyTitles: ["Annual written"],
    maxMarks: 80,
  },
} as const;

const legacyTermMeta = {
  half: {
    title: "Half yearly",
    legacyTitles: ["Half-yearly"],
  },
  annual: {
    title: "Annual",
    legacyTitles: ["Annuals"],
  },
} as const;

type CategoryId = keyof typeof categoryMeta;
type ExamTitleMeta = {
  title: string;
  legacyTitles: readonly string[];
};
type LegacyPart = "written" | "notebook" | "enrichment";

const legacyRead: Partial<
  Record<CategoryId, { term: keyof typeof legacyTermMeta; part: LegacyPart }>
> = {
  notebook_1: { term: "half", part: "notebook" },
  enrichment_1: { term: "half", part: "enrichment" },
  written_1: { term: "half", part: "written" },
  notebook_2: { term: "annual", part: "notebook" },
  enrichment_2: { term: "annual", part: "enrichment" },
  written_2: { term: "annual", part: "written" },
};

function matchesCategory(examTitle: string, meta: ExamTitleMeta) {
  const normalized = examTitle.trim().toLowerCase();
  if (normalized === meta.title.toLowerCase()) {
    return true;
  }
  return meta.legacyTitles.some((title) => normalized === title.toLowerCase());
}

function pickCategoryExam<T extends { title: string }>(
  exams: T[],
  meta: ExamTitleMeta,
): T | undefined {
  const current = exams.find(
    (exam) => exam.title.trim().toLowerCase() === meta.title.toLowerCase(),
  );
  return current ?? exams.find((exam) => matchesCategory(exam.title, meta));
}

function offeredReportParts(
  parts: readonly CategoryId[],
  classMaxima: ClassMaxima | null,
) {
  if (offersEnrichmentAndNotebook(classMaxima)) {
    return parts;
  }
  return parts.filter((part) => !isNotebookOrEnrichmentCategory(part));
}

function assertEnrichmentAndNotebookAllowed(
  classMaxima: ClassMaxima | null,
  category: CategoryId,
) {
  if (
    !offersEnrichmentAndNotebook(classMaxima) &&
    isNotebookOrEnrichmentCategory(category)
  ) {
    throw new ConvexError(
      "This class does not include subject enrichment or notebook",
    );
  }
}

function assertStoredMark(
  value: number | "AB",
  max: number,
  message: string,
) {
  if (value === "AB") {
    return;
  }
  if (!Number.isFinite(value) || value < 0 || value > max) {
    throw new ConvexError(message);
  }
}

function legacyWritten(mark: Doc<"marks"> | undefined): number | "AB" | undefined {
  // Older half-yearly and annual rows stored written and notebook together.
  // Enrichment-only rows leave notebookMarks unset; marksObtained is then only
  // a required placeholder, not the written paper.
  if (!mark || mark.notebookMarks === undefined) {
    return undefined;
  }
  return mark.marksObtained;
}

function legacyNotebook(mark: Doc<"marks"> | undefined): number | "AB" | undefined {
  if (!mark || mark.notebookMarks === undefined) {
    return undefined;
  }
  return mark.notebookMarks;
}

function resolveSeparate(
  examExists: boolean,
  dedicated: number | "AB" | undefined,
  legacy: number | "AB" | undefined,
): number | "AB" | null {
  if (examExists) {
    return dedicated ?? null;
  }
  return legacy ?? null;
}

function legacyPart(
  mark: Doc<"marks"> | undefined,
  part: LegacyPart,
): number | "AB" | undefined {
  if (part === "written") {
    return legacyWritten(mark);
  }
  if (part === "notebook") {
    return legacyNotebook(mark);
  }
  if (!mark || mark.enrichmentMarks === undefined) {
    return undefined;
  }
  return mark.enrichmentMarks;
}

const storedOrEmptyValidator = v.union(storedMarkValidator, v.null());

export const categorySheet = query({
  args: {
    classId: v.id("classes"),
    subjectId: v.id("subjects"),
  },
  returns: v.object({
    classLabel: v.string(),
    students: v.array(
      v.object({
        studentId: v.id("students"),
        studentName: v.string(),
        classTest1: storedOrEmptyValidator,
        notebook1: storedOrEmptyValidator,
        enrichment1: storedOrEmptyValidator,
        written1: storedOrEmptyValidator,
        classTest2: storedOrEmptyValidator,
        notebook2: storedOrEmptyValidator,
        enrichment2: storedOrEmptyValidator,
        written2: storedOrEmptyValidator,
      }),
    ),
    maxima: categoryMaximaValidator,
    includesEnrichmentAndNotebook: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const user = await requireRoles(ctx, ["super_admin", "teacher"]);
    await assertTeacherAssigned(ctx, user, args.classId, args.subjectId);
    const classroom = await ctx.db.get("classes", args.classId);
    if (!classroom) {
      throw new Error("Class not found");
    }
    const exams = await ctx.db
      .query("exams")
      .withIndex("by_class", (q) => q.eq("classId", args.classId))
      .take(categoryExamScan);
    const subjectExams = exams.filter(
      (exam) => exam.subjectId === args.subjectId,
    );
    const students = await ctx.db
      .query("students")
      .withIndex("by_class", (q) => q.eq("classId", args.classId))
      .take(80);

    async function readPart(meta: ExamTitleMeta) {
      const exam = pickCategoryExam(subjectExams, meta);
      if (!exam) {
        return null;
      }
      const rows = await ctx.db
        .query("marks")
        .withIndex("by_exam", (q) => q.eq("examId", exam._id))
        .take(80);
      return new Map(rows.map((row) => [row.studentId, row]));
    }

    const dedicated = {
      class_test_1: await readPart(categoryMeta.class_test_1),
      notebook_1: await readPart(categoryMeta.notebook_1),
      enrichment_1: await readPart(categoryMeta.enrichment_1),
      written_1: await readPart(categoryMeta.written_1),
      class_test_2: await readPart(categoryMeta.class_test_2),
      notebook_2: await readPart(categoryMeta.notebook_2),
      enrichment_2: await readPart(categoryMeta.enrichment_2),
      written_2: await readPart(categoryMeta.written_2),
    };
    const halfYearly = await readPart(legacyTermMeta.half);
    const annual = await readPart(legacyTermMeta.annual);

    function cell(category: CategoryId, studentId: (typeof students)[number]["_id"]) {
      const source = legacyRead[category];
      const legacyMark = source
        ? (source.term === "half" ? halfYearly : annual)?.get(studentId)
        : undefined;
      return resolveSeparate(
        dedicated[category] !== null,
        dedicated[category]?.get(studentId)?.marksObtained,
        source ? legacyPart(legacyMark, source.part) : undefined,
      );
    }

    const rows = [];
    for (const student of students) {
      if (student.status !== "enrolled") {
        continue;
      }
      rows.push({
        studentId: student._id,
        studentName: studentName(student),
        classTest1: cell("class_test_1", student._id),
        notebook1: cell("notebook_1", student._id),
        enrichment1: cell("enrichment_1", student._id),
        written1: cell("written_1", student._id),
        classTest2: cell("class_test_2", student._id),
        notebook2: cell("notebook_2", student._id),
        enrichment2: cell("enrichment_2", student._id),
        written2: cell("written_2", student._id),
      });
    }
    rows.sort((a, b) => a.studentName.localeCompare(b.studentName));
    const classMaxima = await loadClassMaxima(ctx, args.classId);
    return {
      classLabel: `${classroom.name} ${classroom.section}`.trim(),
      students: rows,
      maxima: maximaForSubject(classMaxima, args.subjectId),
      includesEnrichmentAndNotebook: offersEnrichmentAndNotebook(classMaxima),
    };
  },
});

export const classMarkParts = query({
  args: { classId: v.id("classes") },
  returns: v.object({
    includesEnrichmentAndNotebook: v.boolean(),
  }),
  handler: async (ctx, args) => {
    await requireRoles(ctx, ["super_admin", "teacher"]);
    const classroom = await ctx.db.get("classes", args.classId);
    if (!classroom) {
      throw new ConvexError("Class not found");
    }
    const classMaxima = await loadClassMaxima(ctx, args.classId);
    return {
      includesEnrichmentAndNotebook: offersEnrichmentAndNotebook(classMaxima),
    };
  },
});

export const saveCategoryMarks = mutation({
  args: {
    classId: v.id("classes"),
    subjectId: v.id("subjects"),
    date: v.string(),
    category: reportCategoryValidator,
    marks: v.array(
      v.object({
        studentId: v.id("students"),
        cleared: v.optional(v.boolean()),
        marksObtained: v.optional(storedMarkValidator),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireRoles(ctx, ["teacher"]);
    rejectObserver(user);
    await assertTeacherAssigned(ctx, user, args.classId, args.subjectId);
    if (!isIsoDate(args.date)) {
      throw new ConvexError("Report date must be YYYY-MM-DD");
    }
    if (args.marks.length > 80) {
      throw new ConvexError("Too many students in one save");
    }
    const meta = categoryMeta[args.category];
    const classMaxima = await loadClassMaxima(ctx, args.classId);
    assertEnrichmentAndNotebookAllowed(classMaxima, args.category);
    const resolvedMax = maxForCategory(
      classMaxima,
      args.subjectId,
      args.category,
    );
    const classroom = await ctx.db.get("classes", args.classId);
    if (!classroom) {
      throw new ConvexError("Class not found");
    }
    const subject = await ctx.db.get("subjects", args.subjectId);
    if (!subject) {
      throw new ConvexError("Subject not found");
    }
    for (const mark of args.marks) {
      const student = await ctx.db.get("students", mark.studentId);
      if (
        !student ||
        student.classId !== args.classId ||
        student.status !== "enrolled"
      ) {
        throw new ConvexError("Student is not enrolled in this class");
      }
      if (mark.cleared) {
        continue;
      }
      const name = studentName(student);
      if (mark.marksObtained === undefined) {
        throw new ConvexError("Enter a mark or leave the field empty to clear it");
      }
      assertStoredMark(
        mark.marksObtained,
        resolvedMax,
        `${name}: marks must be between 0 and ${resolvedMax}, or AB`,
      );
    }

    const exams = await ctx.db
      .query("exams")
      .withIndex("by_class", (q) => q.eq("classId", args.classId))
      .take(categoryExamScan);
    const subjectExams = exams.filter(
      (item) => item.subjectId === args.subjectId,
    );
    const existingExam = pickCategoryExam(subjectExams, meta);
    const legacy = legacyRead[args.category];
    const legacyExam = legacy
      ? pickCategoryExam(subjectExams, legacyTermMeta[legacy.term])
      : undefined;
    const hasMarksToSave = args.marks.some((mark) => !mark.cleared);
    const hideLegacy =
      legacyExam !== undefined &&
      args.marks.length > 0 &&
      args.marks.every((mark) => mark.cleared === true);
    if (!existingExam && !hasMarksToSave && !hideLegacy) {
      return null;
    }
    const examId = existingExam
      ? existingExam._id
      : await ctx.db.insert("exams", {
          title: meta.title,
          classId: args.classId,
          subjectId: args.subjectId,
          date: args.date,
          maxMarks: resolvedMax,
        });
    if (
      existingExam &&
      (existingExam.maxMarks !== resolvedMax ||
        existingExam.title !== meta.title)
    ) {
      if (existingExam.maxMarks !== resolvedMax) {
        const storedMarks = await ctx.db
          .query("marks")
          .withIndex("by_exam", (q) => q.eq("examId", existingExam._id))
          .take(80);
        for (const row of storedMarks) {
          if (
            typeof row.marksObtained === "number" &&
            row.marksObtained > resolvedMax
          ) {
            throw new ConvexError(
              "Max marks is lower than a mark already saved",
            );
          }
        }
      }
      await ctx.db.patch("exams", examId, {
        title: meta.title,
        maxMarks: resolvedMax,
      });
    }

    for (const mark of args.marks) {
      const existing = await ctx.db
        .query("marks")
        .withIndex("by_exam_and_student", (q) =>
          q.eq("examId", examId).eq("studentId", mark.studentId),
        )
        .unique();
      if (mark.cleared) {
        if (existing) {
          await ctx.db.delete("marks", existing._id);
        }
        continue;
      }
      if (mark.marksObtained === undefined) {
        throw new ConvexError("Enter a mark or leave the field empty to clear it");
      }
      if (existing) {
        await ctx.db.patch("marks", existing._id, {
          marksObtained: mark.marksObtained,
        });
      } else {
        await ctx.db.insert("marks", {
          examId,
          studentId: mark.studentId,
          marksObtained: mark.marksObtained,
        });
      }
    }
    return null;
  },
});

const printCellValidator = v.union(v.number(), v.literal("AB"), v.null());

const printPartValidator = v.object({
  label: v.string(),
  total: printCellValidator,
  maxMarks: v.number(),
});

const printLineValidator = v.object({
  subjectId: v.id("subjects"),
  subjectName: v.string(),
  total: printCellValidator,
  maxMarks: v.number(),
  detail: v.optional(v.string()),
  parts: v.optional(v.array(printPartValidator)),
});

const printCategoryValidator = v.union(
  v.literal("class_test_1"),
  v.literal("half_yearly"),
  v.literal("class_test_2"),
  v.literal("annuals"),
);

const printViews = {
  class_test_1: {
    title: "Periodic test 1",
    parts: ["class_test_1"],
  },
  half_yearly: {
    title: "Half yearly",
    parts: ["written_1", "class_test_1", "enrichment_1", "notebook_1"],
  },
  class_test_2: {
    title: "Periodic test 2",
    parts: ["class_test_2"],
  },
  annuals: {
    title: "Annuals",
    parts: ["written_2", "class_test_2", "enrichment_2", "notebook_2"],
  },
} as const satisfies Record<string, { title: string; parts: readonly CategoryId[] }>;

const bundlePartLabel: Partial<Record<CategoryId, string>> = {
  written_1: "Written",
  class_test_1: "Periodic test",
  notebook_1: "Notebook",
  enrichment_1: "Subject enrichment",
  written_2: "Written",
  class_test_2: "Periodic test",
  notebook_2: "Notebook",
  enrichment_2: "Subject enrichment",
};

function formatBundleNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function combineBundle(
  parts: Array<{ label: string; total: number | "AB" | null; maxMarks: number }>,
): { total: number | "AB"; maxMarks: number; detail?: string } | null {
  const present = parts.filter(
    (part): part is { label: string; total: number | "AB"; maxMarks: number } =>
      part.total !== null,
  );
  if (present.length === 0) {
    return null;
  }
  const scored = present.filter(
    (part): part is { label: string; total: number; maxMarks: number } =>
      typeof part.total === "number",
  );
  const detail =
    present.length > 1
      ? present
          .map(
            (part) =>
              `${part.label} ${
                part.total === "AB" ? "AB" : formatBundleNumber(part.total)
              }`,
          )
          .join(" · ")
      : undefined;
  if (scored.length === 0) {
    return {
      total: "AB",
      maxMarks: present.reduce((sum, part) => sum + part.maxMarks, 0),
      detail,
    };
  }
  return {
    total: scored.reduce((sum, part) => sum + part.total, 0),
    maxMarks: scored.reduce((sum, part) => sum + part.maxMarks, 0),
    detail,
  };
}

export const printableReport = query({
  args: {
    classId: v.id("classes"),
    category: printCategoryValidator,
  },
  returns: v.object({
    classLabel: v.string(),
    categoryTitle: v.string(),
    students: v.array(
      v.object({
        studentId: v.id("students"),
        studentName: v.string(),
        admissionNumber: v.string(),
        guardianName: v.optional(v.string()),
        attendanceMarked: v.number(),
        attendancePresent: v.number(),
        attendancePercent: v.union(v.number(), v.null()),
        lines: v.array(printLineValidator),
      }),
    ),
  }),
  handler: async (ctx, args) => {
    await requireSchoolViewer(ctx);
    const classroom = await ctx.db.get("classes", args.classId);
    if (!classroom) {
      throw new Error("Class not found");
    }
    const view = printViews[args.category];
    const classMaxima = await loadClassMaxima(ctx, args.classId);
    const parts = offeredReportParts(view.parts, classMaxima);
    const exams = await ctx.db
      .query("exams")
      .withIndex("by_class", (q) => q.eq("classId", args.classId))
      .take(categoryExamScan);

    function examsBySubject(target: ExamTitleMeta) {
      const bySubject = new Map<
        (typeof exams)[number]["subjectId"],
        (typeof exams)[number]
      >();
      const subjectIds = new Set(
        exams
          .filter((exam) => matchesCategory(exam.title, target))
          .map((exam) => exam.subjectId),
      );
      for (const subjectId of subjectIds) {
        const exam = pickCategoryExam(
          exams.filter((item) => item.subjectId === subjectId),
          target,
        );
        if (exam) {
          bySubject.set(subjectId, exam);
        }
      }
      return bySubject;
    }

    async function marksFor(examId: (typeof exams)[number]["_id"] | undefined) {
      if (!examId) {
        return null;
      }
      const rows = await ctx.db
        .query("marks")
        .withIndex("by_exam", (q) => q.eq("examId", examId))
        .take(80);
      return new Map(rows.map((row) => [row.studentId, row]));
    }

    async function marksBySubject(
      bySubject: ReturnType<typeof examsBySubject>,
    ) {
      const result = new Map<
        string,
        NonNullable<Awaited<ReturnType<typeof marksFor>>>
      >();
      for (const [subjectId, exam] of bySubject) {
        const marks = await marksFor(exam._id);
        if (marks) {
          result.set(subjectId, marks);
        }
      }
      return result;
    }

    const dedicatedExam = new Map<CategoryId, ReturnType<typeof examsBySubject>>();
    const dedicatedMarks = new Map<
      CategoryId,
      Awaited<ReturnType<typeof marksBySubject>>
    >();
    for (const part of parts) {
      const examMap = examsBySubject(categoryMeta[part]);
      dedicatedExam.set(part, examMap);
      dedicatedMarks.set(part, await marksBySubject(examMap));
    }

    const legacyTerms = [
      ...new Set(
        parts.flatMap((part) => {
          const source = legacyRead[part];
          return source ? [source.term] : [];
        }),
      ),
    ];
    const legacyExam = new Map<
      keyof typeof legacyTermMeta,
      ReturnType<typeof examsBySubject>
    >();
    const legacyMarks = new Map<
      keyof typeof legacyTermMeta,
      Awaited<ReturnType<typeof marksBySubject>>
    >();
    for (const term of legacyTerms) {
      const examMap = examsBySubject(legacyTermMeta[term]);
      legacyExam.set(term, examMap);
      legacyMarks.set(term, await marksBySubject(examMap));
    }

    const subjectIds = [
      ...new Set([
        ...parts.flatMap((part) => [...(dedicatedExam.get(part)?.keys() ?? [])]),
        ...legacyTerms.flatMap((term) => [...(legacyExam.get(term)?.keys() ?? [])]),
      ]),
    ];
    const subjectNames = new Map<string, string>();
    for (const subjectId of subjectIds) {
      const subject = await ctx.db.get("subjects", subjectId);
      subjectNames.set(subjectId, subject?.name ?? "Unknown subject");
    }

    const students = await ctx.db
      .query("students")
      .withIndex("by_class", (q) => q.eq("classId", args.classId))
      .take(80);
    const rows = [];
    for (const student of students) {
      if (student.status !== "enrolled") {
        continue;
      }
      const lines = [];
      for (const subjectId of subjectIds) {
        const partCells = parts.map((part) => {
          const source = legacyRead[part];
          const legacyRow = source
            ? legacyMarks.get(source.term)?.get(subjectId)?.get(student._id)
            : undefined;
          return {
            label: bundlePartLabel[part] ?? categoryMeta[part].title,
            total: resolveSeparate(
              dedicatedExam.get(part)?.has(subjectId) ?? false,
              dedicatedMarks.get(part)?.get(subjectId)?.get(student._id)
                ?.marksObtained,
              source ? legacyPart(legacyRow, source.part) : undefined,
            ),
            maxMarks: maxForCategory(classMaxima, subjectId, part),
          };
        });
        const combined = combineBundle(partCells);
        if (!combined) {
          continue;
        }
        lines.push({
          subjectId,
          subjectName: subjectNames.get(subjectId) ?? "Unknown subject",
          total: combined.total,
          maxMarks: combined.maxMarks,
          ...(parts.length > 1
            ? {
                parts: partCells.map((cell) => ({
                  label: cell.label,
                  total: cell.total,
                  maxMarks: cell.maxMarks,
                })),
              }
            : combined.detail
              ? { detail: combined.detail }
              : {}),
        });
      }
      lines.sort((a, b) => a.subjectName.localeCompare(b.subjectName));
      const attendance = await ctx.db
        .query("attendance")
        .withIndex("by_student", (q) => q.eq("studentId", student._id))
        .take(120);
      const attendancePresent = attendance.filter(
        (row) => row.status === "present" || row.status === "late",
      ).length;
      rows.push({
        studentId: student._id,
        studentName: studentName(student),
        admissionNumber: student.admissionNumber,
        guardianName: student.guardianName,
        attendanceMarked: attendance.length,
        attendancePresent,
        attendancePercent:
          attendance.length === 0
            ? null
            : Math.round((attendancePresent / attendance.length) * 100),
        lines,
      });
    }
    rows.sort((a, b) => a.studentName.localeCompare(b.studentName));
    return {
      classLabel: `${classroom.name} ${classroom.section}`.trim(),
      categoryTitle: view.title,
      students: rows,
    };
  },
});

const studentReportCategories = [
  "class_test_1",
  "half_yearly",
  "class_test_2",
  "annuals",
] as const;

const studentReportPartValidator = v.object({
  label: v.string(),
  total: printCellValidator,
  maxMarks: v.number(),
});

const studentReportLineValidator = v.object({
  classLabel: v.string(),
  subjectName: v.string(),
  total: v.union(v.number(), v.literal("AB")),
  maxMarks: v.number(),
  parts: v.optional(v.array(studentReportPartValidator)),
});

const CLASS_SCAN_LIMIT = 12;

function roomLabel(classroom: { name: string; section: string }) {
  return `${classroom.name} ${classroom.section}`.trim();
}

export const studentAcademicReport = query({
  args: { studentId: v.id("students") },
  returns: v.union(
    v.null(),
    v.object({
      studentName: v.string(),
      admissionNumber: v.string(),
      categories: v.array(
        v.object({
          id: v.union(
            v.literal("class_test_1"),
            v.literal("half_yearly"),
            v.literal("class_test_2"),
            v.literal("annuals"),
          ),
          title: v.string(),
          lines: v.array(studentReportLineValidator),
        }),
      ),
      monthlyMaxMarks: v.number(),
      monthly: v.array(
        v.object({
          month: v.string(),
          rows: v.array(
            v.object({
              classLabel: v.string(),
              subjectName: v.string(),
              marksObtained: storedMarkValidator,
            }),
          ),
        }),
      ),
    }),
  ),
  handler: async (ctx, args) => {
    await requireSchoolViewer(ctx);
    const student = await ctx.db.get("students", args.studentId);
    if (!student) {
      return null;
    }

    const classIds: Id<"classes">[] = [];
    function addClass(classId: Id<"classes">) {
      if (!classIds.includes(classId)) {
        classIds.push(classId);
      }
    }
    const ownMarks = await ctx.db
      .query("marks")
      .withIndex("by_student", (q) => q.eq("studentId", student._id))
      .take(500);
    const seenExams = new Set<string>();
    for (const mark of ownMarks) {
      if (seenExams.has(mark.examId)) {
        continue;
      }
      seenExams.add(mark.examId);
      const exam = await ctx.db.get("exams", mark.examId);
      if (exam) {
        addClass(exam.classId);
      }
    }
    addClass(student.classId);
    const changes = await ctx.db
      .query("classChanges")
      .withIndex("by_student", (q) => q.eq("studentId", student._id))
      .take(40);
    for (const change of changes) {
      addClass(change.fromClassId);
      addClass(change.toClassId);
    }

    const studentId = student._id;
    const linesByCategory = new Map<
      (typeof studentReportCategories)[number],
      Array<{
        classLabel: string;
        subjectName: string;
        total: number | "AB";
        maxMarks: number;
        parts?: Array<{
          label: string;
          total: number | "AB" | null;
          maxMarks: number;
        }>;
      }>
    >();
    for (const categoryId of studentReportCategories) {
      linesByCategory.set(categoryId, []);
    }

    for (const classId of classIds.slice(0, CLASS_SCAN_LIMIT)) {
      const classroom = await ctx.db.get("classes", classId);
      if (!classroom) {
        continue;
      }
      const classLabel = roomLabel(classroom);
      const classMaxima = await loadClassMaxima(ctx, classId);
      const exams = await ctx.db
        .query("exams")
        .withIndex("by_class", (q) => q.eq("classId", classId))
        .take(categoryExamScan);
      const markByExam = new Map<string, Doc<"marks"> | null>();
      async function markFor(examId: Id<"exams">) {
        const cached = markByExam.get(examId);
        if (cached !== undefined) {
          return cached;
        }
        const row = await ctx.db
          .query("marks")
          .withIndex("by_exam_and_student", (q) =>
            q.eq("examId", examId).eq("studentId", studentId),
          )
          .unique();
        markByExam.set(examId, row);
        return row;
      }
      function examsBySubject(target: ExamTitleMeta) {
        const bySubject = new Map<
          (typeof exams)[number]["subjectId"],
          (typeof exams)[number]
        >();
        const subjectIds = new Set(
          exams
            .filter((exam) => matchesCategory(exam.title, target))
            .map((exam) => exam.subjectId),
        );
        for (const subjectId of subjectIds) {
          const exam = pickCategoryExam(
            exams.filter((item) => item.subjectId === subjectId),
            target,
          );
          if (exam) {
            bySubject.set(subjectId, exam);
          }
        }
        return bySubject;
      }

      for (const categoryId of studentReportCategories) {
        const view = printViews[categoryId];
        const parts = offeredReportParts(view.parts, classMaxima);
        const dedicatedExam = new Map<
          CategoryId,
          ReturnType<typeof examsBySubject>
        >();
        for (const part of parts) {
          dedicatedExam.set(part, examsBySubject(categoryMeta[part]));
        }
        const legacyTerms = [
          ...new Set(
            parts.flatMap((part) => {
              const source = legacyRead[part];
              return source ? [source.term] : [];
            }),
          ),
        ];
        const legacyExam = new Map<
          keyof typeof legacyTermMeta,
          ReturnType<typeof examsBySubject>
        >();
        for (const term of legacyTerms) {
          legacyExam.set(term, examsBySubject(legacyTermMeta[term]));
        }
        const subjectIds = [
          ...new Set([
            ...parts.flatMap((part) => [
              ...(dedicatedExam.get(part)?.keys() ?? []),
            ]),
            ...legacyTerms.flatMap((term) => [
              ...(legacyExam.get(term)?.keys() ?? []),
            ]),
          ]),
        ];
        const bucket = linesByCategory.get(categoryId) ?? [];
        for (const subjectId of subjectIds) {
          const subject = await ctx.db.get("subjects", subjectId);
          const partCells = [];
          for (const part of parts) {
            const source = legacyRead[part];
            const dedicated = dedicatedExam.get(part)?.get(subjectId);
            const legacyRowExam = source
              ? legacyExam.get(source.term)?.get(subjectId)
              : undefined;
            const dedicatedMark = dedicated
              ? await markFor(dedicated._id)
              : null;
            const legacyMark = legacyRowExam
              ? await markFor(legacyRowExam._id)
              : null;
            partCells.push({
              label: bundlePartLabel[part] ?? categoryMeta[part].title,
              total: resolveSeparate(
                dedicatedExam.get(part)?.has(subjectId) ?? false,
                dedicatedMark?.marksObtained,
                source ? legacyPart(legacyMark ?? undefined, source.part) : undefined,
              ),
              maxMarks: maxForCategory(classMaxima, subjectId, part),
            });
          }
          const combined = combineBundle(partCells);
          if (!combined) {
            continue;
          }
          bucket.push({
            classLabel,
            subjectName: subject?.name ?? "Unknown subject",
            total: combined.total,
            maxMarks: combined.maxMarks,
            ...(parts.length > 1 ? { parts: partCells } : {}),
          });
        }
        linesByCategory.set(categoryId, bucket);
      }
    }

    const categories = studentReportCategories.map((categoryId) => {
      const lines = linesByCategory.get(categoryId) ?? [];
      lines.sort(
        (left, right) =>
          left.classLabel.localeCompare(right.classLabel) ||
          left.subjectName.localeCompare(right.subjectName),
      );
      return {
        id: categoryId,
        title: printViews[categoryId].title,
        lines,
      };
    });

    const monthlyMarks = await ctx.db
      .query("monthlyTestMarks")
      .withIndex("by_student", (q) => q.eq("studentId", student._id))
      .take(1000);
    const tests = new Map<string, Doc<"monthlyTests"> | null>();
    const classes = new Map<string, Doc<"classes"> | null>();
    const subjects = new Map<string, Doc<"subjects"> | null>();
    const grouped = new Map<
      string,
      { classLabel: string; subjectName: string; marksObtained: number | "AB" }[]
    >();
    for (const mark of monthlyMarks) {
      let test = tests.get(mark.testId);
      if (test === undefined) {
        test = await ctx.db.get("monthlyTests", mark.testId);
        tests.set(mark.testId, test);
      }
      if (!test) {
        continue;
      }
      let classroom = classes.get(test.classId);
      if (classroom === undefined) {
        classroom = await ctx.db.get("classes", test.classId);
        classes.set(test.classId, classroom);
      }
      let subject = subjects.get(test.subjectId);
      if (subject === undefined) {
        subject = await ctx.db.get("subjects", test.subjectId);
        subjects.set(test.subjectId, subject);
      }
      if (!classroom || !subject) {
        continue;
      }
      const rows = grouped.get(test.month) ?? [];
      rows.push({
        classLabel: roomLabel(classroom),
        subjectName: subject.name,
        marksObtained: mark.marksObtained,
      });
      grouped.set(test.month, rows);
    }
    const monthly = [...grouped.entries()]
      .sort((left, right) => (left[0] < right[0] ? 1 : left[0] > right[0] ? -1 : 0))
      .map(([month, rows]) => ({
        month,
        rows: rows.sort(
          (left, right) =>
            left.classLabel.localeCompare(right.classLabel) ||
            left.subjectName.localeCompare(right.subjectName),
        ),
      }));

    return {
      studentName: studentName(student),
      admissionNumber: student.admissionNumber,
      categories,
      monthlyMaxMarks: 20,
      monthly,
    };
  },
});

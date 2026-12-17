import { defineSchema, defineTable } from "convex/server";
import { authTables } from "@convex-dev/auth/server";
import { v } from "convex/values";
import {
  attendanceStatusValidator,
  dayOfWeekValidator,
  collectionDiscountMethodValidator,
  feeStatusValidator,
  genderValidator,
  schoolAffiliationValidator,
  socialCategoryValidator,
  studentStatusValidator,
  staffRoleValidator,
  userRoleValidator,
  userStatusValidator,
} from "./lib/validators";

export default defineSchema({
  ...authTables,
  users: defineTable({
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),
    role: userRoleValidator,
    status: userStatusValidator,
    staffRole: v.optional(staffRoleValidator),
    classId: v.optional(v.id("classes")),
    classIds: v.optional(v.array(v.id("classes"))),
    monthlySalary: v.optional(v.number()),
    joiningDate: v.optional(v.string()),
  })
    .index("email", ["email"])
    .index("phone", ["phone"])
    .index("by_role", ["role"])
    .index("by_class", ["classId"]),

  classes: defineTable({
    name: v.string(),
    section: v.string(),
    academicYear: v.string(),
    tuitionCycle: v.optional(v.union(v.literal("monthly"), v.literal("annual"))),
    baseTuitionFee: v.optional(v.number()),
    extraFees: v.optional(
      v.array(
        v.object({
          label: v.string(),
          amount: v.number(),
        }),
      ),
    ),
    color: v.optional(v.string()),
  }).index("by_name_and_section", ["name", "section"]),

  subjects: defineTable({
    name: v.string(),
    code: v.string(),
  }).index("by_code", ["code"]),

  students: defineTable({
    admissionNumber: v.string(),
    fullName: v.optional(v.string()),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    dateOfBirth: v.optional(v.string()),
    gender: v.optional(genderValidator),
    classId: v.id("classes"),
    guardianUserId: v.optional(v.id("users")),
    guardianName: v.optional(v.string()),
    guardianPhone: v.optional(v.string()),
    aadhaarNumber: v.optional(v.string()),
    placeOfBirth: v.optional(v.string()),
    religion: v.optional(v.string()),
    caste: v.optional(v.string()),
    motherTongue: v.optional(v.string()),
    socialCategory: v.optional(socialCategoryValidator),
    motherName: v.optional(v.string()),
    fatherAadhaarNumber: v.optional(v.string()),
    motherAadhaarNumber: v.optional(v.string()),
    motherPhone: v.optional(v.string()),
    email: v.optional(v.string()),
    residentialAddress: v.optional(v.string()),
    transportRequired: v.optional(v.boolean()),
    previousSchoolAffiliation: v.optional(schoolAffiliationValidator),
    previousSchoolOther: v.optional(v.string()),
    previousSchoolName: v.optional(v.string()),
    userId: v.optional(v.id("users")),
    status: studentStatusValidator,
    discountType: v.optional(v.union(v.literal("percent"), v.literal("amount"))),
    discountValue: v.optional(v.number()),
    discountReason: v.optional(v.string()),
    admissionDate: v.optional(v.string()),
  })
    .index("by_admission_number", ["admissionNumber"])
    .index("by_class", ["classId"])
    .index("by_guardian", ["guardianUserId"])
    .index("by_guardian_phone", ["guardianPhone"])
    .index("by_user", ["userId"]),

  attendance: defineTable({
    studentId: v.id("students"),
    date: v.string(),
    status: attendanceStatusValidator,
    markedBy: v.id("users"),
  })
    .index("by_student_and_date", ["studentId", "date"])
    .index("by_date", ["date"])
    .index("by_student", ["studentId"]),

  timetables: defineTable({
    classId: v.id("classes"),
    dayOfWeek: dayOfWeekValidator,
    periodNumber: v.number(),
    subjectId: v.id("subjects"),
    teacherId: v.optional(v.id("users")),
    assistantTeacherId: v.optional(v.id("users")),
    assistantTeacherIds: v.optional(v.array(v.id("users"))),
  })
    .index("by_class", ["classId"])
    .index("by_class_day_period", ["classId", "dayOfWeek", "periodNumber"])
    .index("by_teacher", ["teacherId"])
    .index("by_day", ["dayOfWeek"]),

  homework: defineTable({
    classId: v.id("classes"),
    subjectId: v.id("subjects"),
    periodNumber: v.optional(v.number()),
    date: v.string(),
    message: v.string(),
    enteredBy: v.id("users"),
  })
    .index("by_class_and_date", ["classId", "date"])
    .index("by_class_subject_and_date", ["classId", "subjectId", "date"]),

  classwork: defineTable({
    classId: v.id("classes"),
    subjectId: v.id("subjects"),
    periodNumber: v.optional(v.number()),
    date: v.string(),
    message: v.string(),
    enteredBy: v.id("users"),
  })
    .index("by_class_and_date", ["classId", "date"])
    .index("by_class_subject_and_date", ["classId", "subjectId", "date"]),

  fees: defineTable({
    studentId: v.id("students"),
    amount: v.number(),
    dueDate: v.string(),
    status: feeStatusValidator,
    invoiceNumber: v.string(),
    paidAmount: v.optional(v.number()),
    notes: v.optional(v.string()),
    lastPaymentAt: v.optional(v.number()),
  })
    .index("by_student", ["studentId"])
    .index("by_invoice_number", ["invoiceNumber"])
    .index("by_status", ["status"]),

  feePayments: defineTable({
    studentId: v.id("students"),
    kind: v.union(v.literal("academic"), v.literal("transport")),
    amount: v.number(),
    paidOn: v.string(),
    note: v.optional(v.string()),
    mode: v.optional(v.union(v.literal("cash"), v.literal("online"))),
    discountAmount: v.optional(v.number()),
    discountReason: v.optional(v.string()),
    discountMethod: v.optional(collectionDiscountMethodValidator),
    discountLines: v.optional(
      v.array(
        v.object({
          month: v.string(),
          amount: v.number(),
        }),
      ),
    ),
    /** Months this payment may cover. When omitted, cash fills the oldest unpaid month first. */
    months: v.optional(v.array(v.string())),
  }).index("by_student", ["studentId"]),

  invoiceNotice: defineTable({
    message: v.string(),
  }),

  exams: defineTable({
    title: v.string(),
    classId: v.id("classes"),
    subjectId: v.id("subjects"),
    date: v.string(),
    maxMarks: v.number(),
  })
    .index("by_class", ["classId"])
    .index("by_subject", ["subjectId"]),

  marks: defineTable({
    examId: v.id("exams"),
    studentId: v.id("students"),
    marksObtained: v.union(v.number(), v.literal("AB")),
    remarks: v.optional(v.string()),
    notebookMarks: v.optional(v.union(v.number(), v.literal("AB"))),
    enrichmentMarks: v.optional(v.union(v.number(), v.literal("AB"))),
  })
    .index("by_exam", ["examId"])
    .index("by_student", ["studentId"])
    .index("by_exam_and_student", ["examId", "studentId"]),

  examSchedule: defineTable({
    classId: v.id("classes"),
    category: v.union(
      v.literal("class_test_1"),
      v.literal("half_yearly"),
      v.literal("class_test_2"),
      v.literal("annuals"),
    ),
    date: v.string(),
    subjectId: v.id("subjects"),
    startTime: v.optional(v.string()),
    endTime: v.optional(v.string()),
  })
    .index("by_class_and_category", ["classId", "category"])
    .index("by_class_category_and_date", ["classId", "category", "date"]),

  monthlyTests: defineTable({
    classId: v.id("classes"),
    subjectId: v.id("subjects"),
    month: v.string(),
    maxMarks: v.number(),
  })
    .index("by_class_and_month", ["classId", "month"])
    .index("by_class_subject_and_month", ["classId", "subjectId", "month"]),

  monthlyTestMarks: defineTable({
    testId: v.id("monthlyTests"),
    studentId: v.id("students"),
    marksObtained: v.union(v.number(), v.literal("AB")),
  })
    .index("by_test", ["testId"])
    .index("by_test_and_student", ["testId", "studentId"])
    .index("by_student", ["studentId"]),

  monthlyPlans: defineTable({
    classId: v.id("classes"),
    subjectId: v.id("subjects"),
    month: v.string(),
    week: v.number(),
    plan: v.string(),
    enteredBy: v.id("users"),
  })
    .index("by_class_subject_and_month", ["classId", "subjectId", "month"])
    .index("by_class_subject_month_and_week", [
      "classId",
      "subjectId",
      "month",
      "week",
    ]),

  inchargeDutyPlans: defineTable({
    teacherId: v.id("users"),
    month: v.string(),
    week: v.number(),
    plan: v.string(),
    enteredBy: v.id("users"),
  })
    .index("by_teacher_and_month", ["teacherId", "month"])
    .index("by_teacher_month_and_week", ["teacherId", "month", "week"]),

  transportRoutes: defineTable({
    name: v.string(),
    driverName: v.string(),
    vehicleNumber: v.string(),
    driverId: v.optional(v.id("users")),
    busId: v.optional(v.id("buses")),
    defaultFee: v.number(),
    status: v.union(v.literal("active"), v.literal("inactive")),
  }).index("by_status", ["status"]),

  studentTransport: defineTable({
    studentId: v.id("students"),
    routeId: v.id("transportRoutes"),
    stopName: v.optional(v.string()),
    customFee: v.optional(v.number()),
  })
    .index("by_student", ["studentId"])
    .index("by_route", ["routeId"]),

  teacherAbsences: defineTable({
    date: v.string(),
    teacherId: v.id("users"),
  })
    .index("by_date", ["date"])
    .index("by_date_and_teacher", ["date", "teacherId"]),

  staffAttendance: defineTable({
    date: v.string(),
    teacherId: v.id("users"),
    status: attendanceStatusValidator,
    markedBy: v.id("users"),
  })
    .index("by_date", ["date"])
    .index("by_date_and_teacher", ["date", "teacherId"]),

  freeClassCovers: defineTable({
    date: v.string(),
    timetableId: v.id("timetables"),
    coverTeacherId: v.id("users"),
  })
    .index("by_date", ["date"])
    .index("by_date_and_slot", ["date", "timetableId"]),

  classChanges: defineTable({
    studentId: v.id("students"),
    fromClassId: v.id("classes"),
    toClassId: v.id("classes"),
    effectiveMonth: v.string(),
    changedBy: v.id("users"),
  }).index("by_student", ["studentId"]),

  staffPayments: defineTable({
    userId: v.id("users"),
    amount: v.number(),
    paidOn: v.string(),
    month: v.string(),
    mode: v.union(v.literal("cash"), v.literal("online")),
    note: v.optional(v.string()),
    recordedBy: v.id("users"),
  })
    .index("by_user", ["userId"])
    .index("by_month", ["month"]),

  staffPayroll: defineTable({
    userId: v.id("users"),
    month: v.string(),
    baseSalary: v.number(),
    totalLeaves: v.optional(v.number()),
    paidLeavesAllowed: v.optional(v.number()),
    unpaidLeaves: v.optional(v.number()),
    leaveDeduction: v.optional(v.number()),
    advanceAdjusted: v.optional(v.number()),
    bonus: v.optional(v.number()),
    netPayable: v.optional(v.number()),
    leavesEdited: v.optional(v.boolean()),
  })
    .index("by_user", ["userId"])
    .index("by_month", ["month"])
    .index("by_user_and_month", ["userId", "month"]),

  staffSalaries: defineTable({
    userId: v.id("users"),
    monthlySalary: v.number(),
    effectiveMonth: v.string(),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_month", ["userId", "effectiveMonth"]),

  buses: defineTable({
    name: v.string(),
    number: v.string(),
    startingOdometer: v.number(),
    odometer: v.number(),
  }).index("by_number", ["number"]),

  fuelPurchases: defineTable({
    busId: v.id("buses"),
    date: v.string(),
    odometer: v.number(),
    liters: v.number(),
    price: v.number(),
    recordedBy: v.id("users"),
    original: v.optional(
      v.object({
        busId: v.id("buses"),
        date: v.string(),
        odometer: v.number(),
        liters: v.number(),
        price: v.number(),
        previousOdometer: v.number(),
      }),
    ),
  })
    .index("by_bus", ["busId"])
    .index("by_date", ["date"]),

  stockItems: defineTable({
    name: v.string(),
    nameKey: v.string(),
    quantity: v.number(),
    price: v.optional(v.number()),
  }).index("by_name", ["nameKey"]),

  stockPurchaseBatches: defineTable({
    date: v.string(),
    total: v.number(),
    recordedBy: v.id("users"),
    mode: v.optional(v.union(v.literal("cash"), v.literal("online"))),
  }).index("by_date", ["date"]),

  stockPurchases: defineTable({
    itemId: v.id("stockItems"),
    date: v.string(),
    quantity: v.number(),
    total: v.number(),
    recordedBy: v.id("users"),
    batchId: v.optional(v.id("stockPurchaseBatches")),
    mode: v.optional(v.union(v.literal("cash"), v.literal("online"))),
  })
    .index("by_date", ["date"])
    .index("by_batch", ["batchId"]),

  stockHoldings: defineTable({
    userId: v.id("users"),
    itemId: v.id("stockItems"),
    quantity: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_item", ["userId", "itemId"]),

  stockIssues: defineTable({
    itemId: v.id("stockItems"),
    quantity: v.number(),
    mode: v.union(v.literal("give"), v.literal("lend")),
    fromUserId: v.id("users"),
    toUserId: v.id("users"),
    date: v.string(),
    returnedQuantity: v.number(),
    note: v.optional(v.string()),
    recordedBy: v.id("users"),
  })
    .index("by_mode", ["mode"])
    .index("by_from", ["fromUserId"]),

  officeExpenses: defineTable({
    amount: v.number(),
    description: v.string(),
    date: v.string(),
    recordedBy: v.id("users"),
  }).index("by_date", ["date"]),

  discountBrackets: defineTable({
    name: v.string(),
    kind: v.union(v.literal("percent"), v.literal("amount")),
    value: v.number(),
    reason: v.string(),
  }).index("by_name", ["name"]),

  studentDiscountBrackets: defineTable({
    studentId: v.id("students"),
    bracketId: v.id("discountBrackets"),
  })
    .index("by_student", ["studentId"])
    .index("by_bracket", ["bracketId"]),

  /**
   * Legacy school-wide sibling concession. It is not applied. Sibling discount
   * is 100% for the lowest monthly fee when a linked group has exactly three
   * enrolled students.
   */
  siblingDiscount: defineTable({
    kind: v.union(v.literal("percent"), v.literal("amount")),
    value: v.number(),
    reason: v.string(),
  }),

  siblingGroups: defineTable({
    createdAt: v.number(),
  }),

  siblingGroupMembers: defineTable({
    groupId: v.id("siblingGroups"),
    studentId: v.id("students"),
  })
    .index("by_student", ["studentId"])
    .index("by_group", ["groupId"]),

  appeals: defineTable({
    kind: v.union(
      v.literal("discount"),
      v.literal("salary"),
      v.literal("removal"),
    ),
    summary: v.string(),
    status: v.optional(
      v.union(v.literal("pending"), v.literal("accepted"), v.literal("rejected")),
    ),
    bracketId: v.optional(v.id("discountBrackets")),
    proposedSalary: v.optional(v.number()),
    proposedJoiningDate: v.optional(v.string()),
    raisedBy: v.id("users"),
    studentId: v.optional(v.id("students")),
    staffUserId: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_kind", ["kind"])
    .index("by_student", ["studentId"])
    .index("by_staff", ["staffUserId"]),

  schoolFunds: defineTable({
    amount: v.number(),
    date: v.string(),
    note: v.optional(v.string()),
    mode: v.optional(v.union(v.literal("cash"), v.literal("online"))),
    direction: v.optional(v.union(v.literal("credit"), v.literal("debit"))),
    enteredBy: v.id("users"),
  }).index("by_date", ["date"]),

  pageStars: defineTable({
    userId: v.id("users"),
    path: v.string(),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_path", ["userId", "path"]),

  maxMarkGroups: defineTable({
    includesEnrichmentAndNotebook: v.boolean(),
    subjects: v.array(
      v.object({
        subjectId: v.id("subjects"),
        // Top-level maxima are the half-yearly set (also periodic test 1).
        writtenMax: v.number(),
        periodicTestMax: v.number(),
        enrichmentMax: v.optional(v.number()),
        notebookMax: v.optional(v.number()),
        // Absent on groups saved before terms were split. Readers copy the
        // half-yearly numbers until an annual set is stored explicitly.
        annual: v.optional(
          v.object({
            writtenMax: v.number(),
            periodicTestMax: v.number(),
            enrichmentMax: v.optional(v.number()),
            notebookMax: v.optional(v.number()),
          }),
        ),
      }),
    ),
  }),

  maxMarkGroupClasses: defineTable({
    groupId: v.id("maxMarkGroups"),
    classId: v.id("classes"),
  })
    .index("by_class", ["classId"])
    .index("by_group", ["groupId"]),
});

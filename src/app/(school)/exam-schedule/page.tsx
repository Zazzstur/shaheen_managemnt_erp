"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { toast } from "sonner";
import { canViewSchoolAdmin, isSchoolAdmin } from "@/lib/access";
import { mutationResult } from "@/lib/result";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";

const CATEGORIES = [
  { id: "class_test_1", label: "Periodic test 1" },
  { id: "half_yearly", label: "Half yearly" },
  { id: "class_test_2", label: "Periodic test 2" },
  { id: "annuals", label: "Annuals" },
] as const;

type ScheduleCategory = (typeof CATEGORIES)[number]["id"];

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

function isScheduleCategory(value: string | null): value is ScheduleCategory {
  return CATEGORIES.some((item) => item.id === value);
}

function todayIso() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

function formatIsoDate(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatAdmitDate(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

type ExamTimes = { startTime: string; endTime: string };

function formatClock(value: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) {
    return "";
  }
  const hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  return `${hour12}:${minute} ${suffix}`;
}

function formatAdmitTime(startTime?: string, endTime?: string) {
  const start = startTime ? formatClock(startTime) : "";
  const end = endTime ? formatClock(endTime) : "";
  if (start && end) {
    return `${start} – ${end}`;
  }
  return start || end;
}

const ADMIT_CARDS_PER_PAGE = 4;

function chunkAdmitCards<T>(items: T[], size: number) {
  const pages: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    pages.push(items.slice(index, index + size));
  }
  return pages;
}

function MonthCalendar({
  selected,
  scheduled,
  selectionKey,
  savedMonth,
  scheduleReady,
  disabled,
  onSelect,
}: {
  selected: ReadonlySet<string>;
  scheduled: ReadonlySet<string>;
  selectionKey: string;
  savedMonth: string | null;
  scheduleReady: boolean;
  disabled?: boolean;
  onSelect: (day: string) => void;
}) {
  const todayMonth = todayIso().slice(0, 7);
  const [view, setView] = useState(todayMonth);
  const [userMoved, setUserMoved] = useState(false);
  const [sync, setSync] = useState<{ key: string; month: string | null }>({
    key: "",
    month: null,
  });
  if (sync.key !== selectionKey) {
    const month = scheduleReady ? savedMonth : null;
    setSync({ key: selectionKey, month });
    setUserMoved(false);
    setView(month ?? todayMonth);
  } else if (!userMoved && scheduleReady && savedMonth !== sync.month) {
    setSync({ key: selectionKey, month: savedMonth });
    setView(savedMonth ?? todayMonth);
  }
  const [year, month] = view.split("-").map(Number);
  const firstWeekday = new Date(year, month - 1, 1).getDay();
  const count = new Date(year, month, 0).getDate();
  const today = todayIso();
  const label = new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  function shift(delta: number) {
    const next = new Date(year, month - 1 + delta, 1);
    setUserMoved(true);
    setView(
      `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`,
    );
  }

  return (
    <div className="w-full max-w-sm">
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          aria-label="Previous month"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => shift(-1)}
        >
          <ChevronLeft className="size-4" />
        </button>
        <span className="text-sm font-medium">{label}</span>
        <button
          type="button"
          aria-label="Next month"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => shift(1)}
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 text-center">
        {WEEKDAYS.map((day, index) => (
          <span
            key={`${day}-${index}`}
            className="py-1 text-xs font-medium text-muted-foreground"
          >
            {day}
          </span>
        ))}
        {Array.from({ length: firstWeekday }, (_, index) => (
          <span key={`pad-${index}`} />
        ))}
        {Array.from({ length: count }, (_, index) => {
          const day = `${view}-${String(index + 1).padStart(2, "0")}`;
          const isSelected = selected.has(day);
          const isScheduled = scheduled.has(day);
          return (
            <button
              key={day}
              type="button"
              aria-pressed={isSelected}
              disabled={disabled}
              aria-label={
                isScheduled
                  ? `${formatIsoDate(day)}, exam scheduled`
                  : formatIsoDate(day)
              }
              className={cn(
                "relative mx-auto flex size-10 items-center justify-center rounded-md text-sm",
                isSelected && "bg-foreground text-background",
                !isSelected && "hover:bg-muted",
                !isSelected &&
                  isScheduled &&
                  day !== today &&
                  "ring-1 ring-primary/50",
                day === today && !isSelected && "ring-1 ring-foreground/25",
              )}
              onClick={() => onSelect(day)}
            >
              {index + 1}
              {isScheduled ? (
                <span
                  aria-hidden
                  className={cn(
                    "absolute bottom-1 size-1 rounded-full",
                    isSelected ? "bg-background" : "bg-primary",
                  )}
                />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AdmitCardSheet({
  studentName,
  fatherName,
  classLabel,
  admissionNumber,
  categoryTitle,
  schedule,
}: {
  studentName: string;
  fatherName: string;
  classLabel: string;
  admissionNumber: string;
  categoryTitle: string;
  schedule: {
    date: string;
    subjectName: string;
    startTime?: string;
    endTime?: string;
  }[];
}) {
  const fields = [
    ["Student name", studentName],
    ["Father's name", fatherName || "—"],
    ["Class", classLabel],
    ["Admission number", admissionNumber],
  ] as const;

  return (
    <article className="admit-card">
      <header className="admit-card-head">
        <p className="admit-card-school">Shaheen Academy Champaran</p>
        <h2 className="admit-card-title">Admit card</h2>
        <p className="admit-card-category">{categoryTitle}</p>
      </header>
      <dl className="admit-card-fields">
        {fields.map(([label, value]) => (
          <div key={label} className="contents">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="admit-card-schedule-title">Exam schedule</h3>
      {schedule.length === 0 ? (
        <p className="admit-card-empty">
          No subjects are scheduled for this exam.
        </p>
      ) : (
        <ol className="admit-card-schedule">
          {schedule.map((line) => (
            <li key={line.date}>
              <span className="admit-card-date">{formatAdmitDate(line.date)}</span>
              <span className="admit-card-subject">{line.subjectName}</span>
              <span className="admit-card-time">
                {formatAdmitTime(line.startTime, line.endTime)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

function SelectedDateList({
  dates,
  scheduleByDate,
}: {
  dates: string[];
  scheduleByDate: ReadonlyMap<
    string,
    { subjectId: Id<"subjects">; subjectName: string }
  >;
}) {
  return (
    <ul className="space-y-1">
      {dates.map((day) => {
        const stored = scheduleByDate.get(day);
        return (
          <li key={day} className="text-sm font-medium">
            {formatIsoDate(day)}
            {stored ? (
              <span className="font-normal text-muted-foreground">
                {" "}
                — {stored.subjectName}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export default function ExamSchedulePage() {
  const me = useQuery(api.users.me);
  const allowed = me ? canViewSchoolAdmin(me) : false;
  const canSave = me ? isSchoolAdmin(me) : false;
  const allClasses = useQuery(
    api.catalog.listClasses,
    allowed ? {} : "skip",
  );
  const [category, setCategory] = useState<ScheduleCategory | "">("");
  const [classId, setClassId] = useState<Id<"classes"> | "">("");
  const [pendingKey, setPendingKey] = useState("");
  const [pendingAdds, setPendingAdds] = useState<string[]>([]);
  const [pendingRemoves, setPendingRemoves] = useState<string[]>([]);
  const [timeKey, setTimeKey] = useState("");
  const [timeDrafts, setTimeDrafts] = useState<Record<string, ExamTimes>>({});
  const [savingDate, setSavingDate] = useState<string | null>(null);
  const [admitNotice, setAdmitNotice] = useState<string | null>(null);
  const saveSlot = useMutation(api.examSchedule.save);
  const removeSlot = useMutation(api.examSchedule.remove);
  const timetable = useQuery(
    api.timetables.listForClass,
    allowed && classId ? { classId } : "skip",
  );
  const schedule = useQuery(
    api.examSchedule.list,
    allowed && classId && category ? { classId, category } : "skip",
  );
  const admitCards = useQuery(
    api.examSchedule.admitCards,
    allowed && classId && category ? { classId, category } : "skip",
  );

  const classOptions = useMemo(() => {
    return (allClasses ?? [])
      .map((classroom) => ({
        id: classroom._id,
        label: `${classroom.name} ${classroom.section}`.trim(),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [allClasses]);

  const selectionKey = classId && category ? `${classId}:${category}` : "";
  const filtersChanged = pendingKey !== selectionKey;
  if (filtersChanged) {
    setPendingKey(selectionKey);
    setPendingAdds([]);
    setPendingRemoves([]);
  }
  if (timeKey !== selectionKey) {
    setTimeKey(selectionKey);
    setTimeDrafts({});
  }
  const pendingAddsNow = filtersChanged ? [] : pendingAdds;
  const pendingRemovesNow = filtersChanged ? [] : pendingRemoves;

  useEffect(() => {
    setAdmitNotice(null);
  }, [classId, category]);

  useEffect(() => {
    if (schedule === undefined) {
      return;
    }
    setTimeDrafts((current) => {
      let changed = false;
      const next = { ...current };
      for (const [day, draft] of Object.entries(current)) {
        const stored = schedule.find((row) => row.date === day);
        if (!stored) {
          continue;
        }
        if (
          (stored.startTime ?? "") === draft.startTime &&
          (stored.endTime ?? "") === draft.endTime
        ) {
          delete next[day];
          changed = true;
        }
      }
      return changed ? next : current;
    });
    const saved = new Set(schedule.map((row) => row.date));
    setPendingAdds((current) => {
      const next = current.filter((day) => !saved.has(day));
      return next.length === current.length ? current : next;
    });
    setPendingRemoves((current) => {
      const next = current.filter((day) => saved.has(day));
      return next.length === current.length ? current : next;
    });
  }, [schedule]);

  useEffect(() => {
    if (!classId) {
      return;
    }
    if (!allowed || allClasses === undefined) {
      return;
    }
    if (!classOptions.some((item) => item.id === classId)) {
      setClassId("");
    }
  }, [allowed, classId, classOptions, allClasses]);

  const dates = useMemo(() => {
    const removed = new Set(pendingRemovesNow);
    const merged = new Set<string>();
    if (selectionKey && schedule) {
      for (const row of schedule) {
        if (!removed.has(row.date)) {
          merged.add(row.date);
        }
      }
    }
    for (const day of pendingAddsNow) {
      if (!removed.has(day)) {
        merged.add(day);
      }
    }
    return [...merged].sort();
  }, [selectionKey, schedule, pendingAddsNow, pendingRemovesNow]);
  const selectedDates = useMemo(() => new Set(dates), [dates]);
  const scheduledDates = useMemo(
    () => new Set((schedule ?? []).map((row) => row.date)),
    [schedule],
  );
  const scheduleByDate = useMemo(() => {
    const rows = new Map<
      string,
      {
        subjectId: Id<"subjects">;
        subjectName: string;
        startTime?: string;
        endTime?: string;
      }
    >();
    for (const row of schedule ?? []) {
      rows.set(row.date, {
        subjectId: row.subjectId,
        subjectName: row.subjectName,
        startTime: row.startTime,
        endTime: row.endTime,
      });
    }
    return rows;
  }, [schedule]);
  const subjectOptions = useMemo(() => {
    const names = new Map<string, string>();
    for (const slot of timetable ?? []) {
      names.set(slot.subjectId, slot.subjectName);
    }
    for (const day of dates) {
      const stored = scheduleByDate.get(day);
      if (stored && !names.has(stored.subjectId)) {
        names.set(stored.subjectId, stored.subjectName);
      }
    }
    return [...names.entries()]
      .map(([id, name]) => ({ id: id as Id<"subjects">, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [timetable, dates, scheduleByDate]);

  const latestRef = useRef({
    classId,
    category,
    canSave,
    scheduleByDate,
    timeDrafts,
  });
  latestRef.current = {
    classId,
    category,
    canSave,
    scheduleByDate,
    timeDrafts,
  };
  const saveQueue = useRef(new Map<string, Promise<void>>());

  if (me === undefined) {
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  }
  if (!allowed) {
    return (
      <p className="text-sm text-muted-foreground">
        Exam schedule is for the office.
      </p>
    );
  }

  const classesLoading = allClasses === undefined;
  const selectedClass = classOptions.find((item) => item.id === classId);
  const selectedCategory = CATEGORIES.find((item) => item.id === category);
  const saving = savingDate !== null;

  async function onToggleDate(day: string) {
    if (savingDate) {
      return;
    }
    if (!dates.includes(day)) {
      setPendingRemoves((current) => current.filter((item) => item !== day));
      setPendingAdds((current) =>
        current.includes(day) ? current : [...current, day],
      );
      return;
    }
    setPendingAdds((current) => current.filter((item) => item !== day));
    const persisted = scheduleByDate.has(day);
    if (!persisted) {
      return;
    }
    if (canSave && classId && category) {
      setPendingRemoves((current) =>
        current.includes(day) ? current : [...current, day],
      );
      setSavingDate(day);
      try {
        await removeSlot({ classId, category, date: day });
      } catch (error) {
        setPendingRemoves((current) => current.filter((item) => item !== day));
        toast.error(mutationResult(error).message);
      } finally {
        setSavingDate(null);
      }
      return;
    }
    setPendingRemoves((current) =>
      current.includes(day) ? current : [...current, day],
    );
  }

  function timesFor(day: string): ExamTimes {
    const stored = scheduleByDate.get(day);
    const draft = timeDrafts[day];
    return {
      startTime: draft?.startTime ?? stored?.startTime ?? "",
      endTime: draft?.endTime ?? stored?.endTime ?? "",
    };
  }

  function onTimeDraft(day: string, field: keyof ExamTimes, value: string) {
    setTimeDrafts((current) => {
      const stored = scheduleByDate.get(day);
      const previous = current[day] ?? {
        startTime: stored?.startTime ?? "",
        endTime: stored?.endTime ?? "",
      };
      return { ...current, [day]: { ...previous, [field]: value } };
    });
  }

  async function onSubjectChange(day: string, subjectId: Id<"subjects">) {
    if (!canSave || !classId || !category || savingDate) {
      return;
    }
    const times = timesFor(day);
    const stored = scheduleByDate.get(day);
    if (
      stored?.subjectId === subjectId &&
      (stored.startTime ?? "") === times.startTime &&
      (stored.endTime ?? "") === times.endTime
    ) {
      return;
    }
    if (times.startTime && times.endTime && times.startTime >= times.endTime) {
      toast.error("Exam end time must be after the start time");
      return;
    }
    setSavingDate(day);
    try {
      await saveSlot({
        classId,
        category,
        date: day,
        subjectId,
        startTime: times.startTime,
        endTime: times.endTime,
      });
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setSavingDate(null);
    }
  }

  function queueTimeSave(day: string) {
    const previous = saveQueue.current.get(day) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(async () => {
      const snap = latestRef.current;
      if (!snap.canSave || !snap.classId || !snap.category) {
        return;
      }
      const stored = snap.scheduleByDate.get(day);
      if (!stored) {
        return;
      }
      const draft = snap.timeDrafts[day];
      const startTime = draft?.startTime ?? stored.startTime ?? "";
      const endTime = draft?.endTime ?? stored.endTime ?? "";
      if (
        (stored.startTime ?? "") === startTime &&
        (stored.endTime ?? "") === endTime
      ) {
        return;
      }
      if (startTime && endTime && startTime >= endTime) {
        toast.error("Exam end time must be after the start time");
        return;
      }
      try {
        await saveSlot({
          classId: snap.classId,
          category: snap.category,
          date: day,
          subjectId: stored.subjectId,
          startTime,
          endTime,
        });
      } catch (error) {
        toast.error(mutationResult(error).message);
      }
    });
    saveQueue.current.set(day, next);
  }

  function onPrintAdmitCards() {
    if (!classId) {
      setAdmitNotice("Select a class to print admit cards.");
      return;
    }
    if (!category) {
      setAdmitNotice("Select a category to print admit cards.");
      return;
    }
    if (admitCards === undefined) {
      setAdmitNotice("Admit cards are still loading.");
      return;
    }
    if (admitCards.students.length === 0) {
      setAdmitNotice("No enrolled students in this class.");
      return;
    }
    setAdmitNotice(null);
    window.print();
  }

  return (
    <div className="exam-schedule-page">
      <style>{`
        .admit-print-sheets { display: none; }
        @media print {
          @page { size: A4 portrait; margin: 0; }
          html, body {
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
          }
          .min-h-screen {
            min-height: 0 !important;
            height: auto !important;
            background: white !important;
          }
          main,
          .exam-schedule-page,
          .admit-print-sheets {
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
          }
          .admit-print-sheets { display: block !important; }
          .admit-print-page {
            box-sizing: border-box;
            width: 210mm;
            height: calc(297mm - 1px);
            max-height: calc(297mm - 1px);
            margin: 0;
            padding: 6mm;
            display: grid;
            grid-template-columns: 1fr 1fr;
            grid-template-rows: 1fr 1fr;
            gap: 3mm;
            overflow: hidden;
            break-after: page;
            page-break-after: always;
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .admit-print-page:last-child {
            break-after: auto;
            page-break-after: auto;
          }
          .admit-card {
            box-sizing: border-box;
            width: 100%;
            height: 100%;
            min-height: 0;
            max-height: 100%;
            margin: 0;
            padding: 2.5mm 3mm 2mm;
            overflow: hidden;
            border: 0.25mm solid #000;
            background: #fff;
            color: #000;
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .admit-card-head {
            border-bottom: 0.2mm solid #000;
            padding-bottom: 1mm;
            text-align: center;
            line-height: 1.15;
          }
          .admit-card-school {
            margin: 0;
            font-size: 8pt;
            font-weight: 600;
            letter-spacing: 0.01em;
          }
          .admit-card-title {
            margin: 0.4mm 0 0;
            font-size: 10pt;
            font-weight: 700;
          }
          .admit-card-category {
            margin: 0.3mm 0 0;
            font-size: 8pt;
            font-weight: 600;
          }
          .admit-card-fields {
            display: grid;
            grid-template-columns: 28mm 1fr;
            column-gap: 1.5mm;
            row-gap: 0.5mm;
            margin: 1.6mm 0 0;
            font-size: 8.5pt;
            line-height: 1.2;
          }
          .admit-card-fields dt {
            font-weight: 600;
          }
          .admit-card-fields dd {
            margin: 0;
            overflow-wrap: anywhere;
          }
          .admit-card-schedule-title {
            margin: 2mm 0 0;
            font-size: 8.5pt;
            font-weight: 700;
            line-height: 1.2;
          }
          .admit-card-empty {
            margin: 0.8mm 0 0;
            font-size: 8pt;
            line-height: 1.2;
          }
          .admit-card-schedule {
            margin: 0.8mm 0 0;
            padding: 0;
            list-style: none;
          }
          .admit-card-schedule li {
            display: grid;
            grid-template-columns: 20mm minmax(0, 1fr) auto;
            column-gap: 1.5mm;
            align-items: baseline;
            padding: 0.35mm 0;
            font-size: 8pt;
            line-height: 1.2;
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .admit-card-date {
            white-space: nowrap;
          }
          .admit-card-subject {
            overflow-wrap: anywhere;
          }
          .admit-card-time {
            white-space: nowrap;
            text-align: right;
            font-size: 7.5pt;
          }
        }
      `}</style>
      <div className="space-y-6 print:hidden">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Exam schedule</h1>
        <p className="text-sm text-muted-foreground">
          Choose a term exam and class, then put one subject on each date.
        </p>
      </div>

      <div className="grid max-w-3xl gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label>Category</Label>
          <Select
            value={category || null}
            items={Object.fromEntries(
              CATEGORIES.map((item) => [item.id, item.label]),
            )}
            onValueChange={(value) => {
              if (isScheduleCategory(value)) {
                setCategory(value);
              }
            }}
          >
            <SelectTrigger className="w-full">
              <span className="truncate">
                {selectedCategory?.label ?? "Select category"}
              </span>
            </SelectTrigger>
            <SelectContent>
              {CATEGORIES.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Class</Label>
          {classesLoading ? (
            <p className="text-sm text-muted-foreground">Loading classes…</p>
          ) : classOptions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No classes have been added yet.
            </p>
          ) : (
            <Select
              value={classId || null}
              items={Object.fromEntries(
                classOptions.map((item) => [item.id, item.label]),
              )}
              onValueChange={(value) => {
                setClassId((value as Id<"classes">) || "");
              }}
            >
              <SelectTrigger className="w-full">
                <span className="truncate">
                  {selectedClass?.label ?? "Select class"}
                </span>
              </SelectTrigger>
              <SelectContent>
                {classOptions.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={!classId}
          onClick={onPrintAdmitCards}
        >
          Print admit card
        </Button>
        {!classId ? (
          <p className="text-sm text-muted-foreground">
            Select a class to print admit cards.
          </p>
        ) : admitNotice ? (
          <p className="text-sm text-muted-foreground">{admitNotice}</p>
        ) : null}
      </div>

      <MonthCalendar
        selected={selectedDates}
        scheduled={classId && category && schedule ? scheduledDates : new Set()}
        selectionKey={selectionKey}
        savedMonth={
          schedule && schedule.length > 0 ? schedule[0].date.slice(0, 7) : null
        }
        scheduleReady={Boolean(classId && category && schedule)}
        disabled={saving}
        onSelect={(day) => {
          void onToggleDate(day);
        }}
      />

      {classId && category && schedule === undefined ? (
        <p className="text-sm text-muted-foreground">Loading schedule…</p>
      ) : null}

      <div className="max-w-md space-y-4">
        {classId && category && schedule === undefined ? null : dates.length === 0 ? (
          <p className="text-sm text-muted-foreground">No dates selected.</p>
        ) : !classId || !category ? (
          <>
            <SelectedDateList dates={dates} scheduleByDate={scheduleByDate} />
            <p className="text-sm text-muted-foreground">
              Select a category and class to choose a subject.
            </p>
          </>
        ) : timetable === undefined || schedule === undefined ? (
          <>
            <SelectedDateList dates={dates} scheduleByDate={scheduleByDate} />
            <p className="text-sm text-muted-foreground">Loading subjects…</p>
          </>
        ) : subjectOptions.length === 0 ? (
          <>
            <SelectedDateList dates={dates} scheduleByDate={scheduleByDate} />
            <p className="text-sm text-muted-foreground">
              No subjects are on this class timetable.
            </p>
          </>
        ) : (
          <ul className="space-y-4">
            {dates.map((day) => {
              const stored = scheduleByDate.get(day);
              const subjectName =
                subjectOptions.find((item) => item.id === stored?.subjectId)
                  ?.name ?? stored?.subjectName;
              return (
                <li key={day} className="space-y-2">
                  <p className="text-sm font-medium">{formatIsoDate(day)}</p>
                  {canSave ? (
                    <Select
                      value={stored?.subjectId || null}
                      items={Object.fromEntries(
                        subjectOptions.map((item) => [item.id, item.name]),
                      )}
                      disabled={saving}
                      onValueChange={(value) => {
                        if (value) {
                          void onSubjectChange(day, value as Id<"subjects">);
                        }
                      }}
                    >
                      <SelectTrigger
                        className="w-full"
                        aria-label={`Subject for ${formatIsoDate(day)}`}
                      >
                        <span className="truncate">
                          {savingDate === day
                            ? "Saving…"
                            : (subjectName ?? "Select subject")}
                        </span>
                      </SelectTrigger>
                      <SelectContent>
                        {subjectOptions.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {subjectName ??
                        "Observers cannot change the schedule."}
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label htmlFor={`exam-start-${day}`}>Start</Label>
                      <Input
                        id={`exam-start-${day}`}
                        type="time"
                        step={60}
                        value={timesFor(day).startTime}
                        disabled={!canSave || saving}
                        aria-label={`Start time for ${formatIsoDate(day)}`}
                        onChange={(event) =>
                          onTimeDraft(day, "startTime", event.target.value)
                        }
                        onBlur={() => queueTimeSave(day)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`exam-end-${day}`}>End</Label>
                      <Input
                        id={`exam-end-${day}`}
                        type="time"
                        step={60}
                        value={timesFor(day).endTime}
                        disabled={!canSave || saving}
                        aria-label={`End time for ${formatIsoDate(day)}`}
                        onChange={(event) =>
                          onTimeDraft(day, "endTime", event.target.value)
                        }
                        onBlur={() => queueTimeSave(day)}
                      />
                    </div>
                  </div>
                  {!stored &&
                  (timesFor(day).startTime || timesFor(day).endTime) ? (
                    <p className="text-xs text-muted-foreground">
                      Choose a subject to save these times.
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      </div>
      {admitCards && admitCards.students.length > 0 ? (
        <div className="admit-print-sheets" aria-hidden="true">
          {chunkAdmitCards(admitCards.students, ADMIT_CARDS_PER_PAGE).map(
            (page) => (
              <section key={page[0].studentId} className="admit-print-page">
                {page.map((student) => (
                  <AdmitCardSheet
                    key={student.studentId}
                    studentName={student.studentName}
                    fatherName={student.fatherName}
                    classLabel={student.classLabel}
                    admissionNumber={student.admissionNumber}
                    categoryTitle={admitCards.categoryTitle}
                    schedule={admitCards.schedule}
                  />
                ))}
              </section>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

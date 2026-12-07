"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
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
  return "";
}

type ClockParts = {
  hour: string;
  minute: string;
  period: "" | "AM" | "PM";
};

const CLOCK_HOURS = Array.from({ length: 12 }, (_, index) => String(index + 1));
const CLOCK_MINUTES = Array.from({ length: 60 }, (_, index) =>
  String(index).padStart(2, "0"),
);

function emptyClock(): ClockParts {
  return { hour: "", minute: "", period: "" };
}

function parseExamClock(value: string): ClockParts {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) {
    return emptyClock();
  }
  const hour24 = Number(match[1]);
  return {
    hour: String(hour24 % 12 || 12),
    minute: match[2],
    period: hour24 >= 12 ? "PM" : "AM",
  };
}

function clockTo24(parts: ClockParts) {
  if (!parts.hour || !CLOCK_MINUTES.includes(parts.minute) || !parts.period) {
    return null;
  }
  const hour12 = Number(parts.hour);
  if (!CLOCK_HOURS.includes(parts.hour) || !Number.isInteger(hour12)) {
    return null;
  }
  let hour24 = hour12 % 12;
  if (parts.period === "PM") {
    hour24 += 12;
  }
  return `${String(hour24).padStart(2, "0")}:${parts.minute}`;
}

function ExamClockField({
  idPrefix,
  label,
  value,
  disabled,
  groupLabel,
  onChange,
  onCommit,
}: {
  idPrefix: string;
  label: string;
  value: string;
  disabled?: boolean;
  groupLabel: string;
  onChange: (value: string) => void;
  onCommit: () => void;
}) {
  const parsed = parseExamClock(value);
  const [parts, setParts] = useState<ClockParts>(parsed);
  const [source, setSource] = useState(value);
  if (source !== value) {
    setSource(value);
    setParts(parsed);
  }

  function publish(next: ClockParts) {
    const minute =
      /^\d{1,2}$/.test(next.minute) && Number(next.minute) <= 59
        ? String(Number(next.minute)).padStart(2, "0")
        : next.minute;
    const hour =
      /^\d{1,2}$/.test(next.hour) &&
      Number(next.hour) >= 1 &&
      Number(next.hour) <= 12
        ? String(Number(next.hour))
        : next.hour;
    const normalized =
      minute === next.minute && hour === next.hour
        ? next
        : { ...next, hour, minute };
    setParts(normalized);
    const stored = clockTo24(normalized);
    if (!stored || stored === value) {
      return;
    }
    onChange(stored);
    onCommit();
  }

  const periodItems = { AM: "AM", PM: "PM" };

  return (
    <div className="space-y-1">
      <Label htmlFor={`${idPrefix}-hour`}>{label}</Label>
      <div className="flex items-center gap-1" role="group" aria-label={groupLabel}>
        <Input
          id={`${idPrefix}-hour`}
          inputMode="numeric"
          maxLength={2}
          placeholder="HH"
          disabled={disabled}
          aria-label={`${groupLabel} hour`}
          className="w-11 shrink-0 px-1 text-center tabular-nums"
          value={parts.hour}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, "").slice(0, 2);
            const hour = Number(digits);
            if (
              digits !== "" &&
              (!Number.isInteger(hour) || hour < 1 || hour > 12)
            ) {
              return;
            }
            const next = { ...parts, hour: digits };
            if (digits.length === 2) {
              publish(next);
              return;
            }
            setParts(next);
          }}
          onBlur={(event) => {
            const digits = event.currentTarget.value.replace(/\D/g, "").slice(0, 2);
            const hour = Number(digits);
            if (
              digits === "" ||
              !Number.isInteger(hour) ||
              hour < 1 ||
              hour > 12
            ) {
              setParts(parseExamClock(value));
              return;
            }
            publish({ ...parts, hour: String(hour) });
          }}
        />
        <span className="text-sm text-muted-foreground" aria-hidden="true">
          :
        </span>
        <Input
          inputMode="numeric"
          maxLength={2}
          placeholder="MM"
          disabled={disabled}
          aria-label={`${groupLabel} minute`}
          className="w-11 shrink-0 px-1 text-center tabular-nums"
          value={parts.minute}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, "").slice(0, 2);
            if (digits !== "" && Number(digits) > 59) {
              return;
            }
            const next = { ...parts, minute: digits };
            if (digits.length === 2) {
              publish(next);
              return;
            }
            setParts(next);
          }}
          onBlur={(event) => {
            const digits = event.currentTarget.value.replace(/\D/g, "").slice(0, 2);
            if (digits === "" || Number(digits) > 59) {
              setParts(parseExamClock(value));
              return;
            }
            publish({ ...parts, minute: digits });
          }}
        />
        <Select
          value={parts.period || null}
          items={periodItems}
          disabled={disabled}
          onValueChange={(period) => {
            if (period !== "AM" && period !== "PM") {
              return;
            }
            publish({ ...parts, period });
          }}
        >
          <SelectTrigger
            className="w-[4.75rem] shrink-0 px-1.5"
            aria-label={`${groupLabel} AM or PM`}
          >
            <span className={parts.period ? undefined : "text-muted-foreground"}>
              {parts.period || "AM/PM"}
            </span>
          </SelectTrigger>
          <SelectContent className="min-w-20">
            <SelectItem value="AM">AM</SelectItem>
            <SelectItem value="PM">PM</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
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
      <div className="admit-card-schedule-block">
        <h3 className="admit-card-schedule-title">Exam schedule</h3>
        {schedule.length === 0 ? (
          <p className="admit-card-empty">
            No subjects are scheduled for this exam.
          </p>
        ) : (
          <table className="admit-card-schedule">
            <thead>
              <tr>
                <th scope="col" className="admit-card-date">
                  Date
                </th>
                <th scope="col" className="admit-card-subject">
                  Subject
                </th>
                <th scope="col" className="admit-card-time">
                  Time
                </th>
              </tr>
            </thead>
            <tbody>
              {schedule.map((line, index) => (
                <tr
                  key={`${line.date}-${line.subjectName}-${line.startTime ?? ""}-${index}`}
                >
                  <td className="admit-card-date">{formatAdmitDate(line.date)}</td>
                  <td className="admit-card-subject">{line.subjectName}</td>
                  <td className="admit-card-time">
                    {formatAdmitTime(line.startTime, line.endTime)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <footer className="admit-card-signs">
        <div className="admit-card-sign">
          <span className="admit-card-sign-space" />
          <span className="admit-card-sign-label">Accountant</span>
        </div>
        <div className="admit-card-sign">
          <span className="admit-card-sign-space" />
          <span className="admit-card-sign-label">Class teacher</span>
        </div>
      </footer>
    </article>
  );
}

function SelectedDateList({
  dates,
  namesByDate,
}: {
  dates: string[];
  namesByDate: ReadonlyMap<string, string[]>;
}) {
  return (
    <ul className="space-y-1">
      {dates.map((day) => {
        const names = namesByDate.get(day) ?? [];
        return (
          <li key={day} className="text-sm font-medium">
            {formatIsoDate(day)}
            {names.length > 0 ? (
              <span className="font-normal text-muted-foreground">
                {" "}
                — {names.join(", ")}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

type SlotDraft = {
  subjectId: string;
  startTime: string;
  endTime: string;
};

function extraDate(key: string) {
  return key.startsWith("extra|") ? key.split("|")[1] : "";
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
  const [slotDrafts, setSlotDrafts] = useState<Record<string, SlotDraft>>({});
  const [extraKeys, setExtraKeys] = useState<string[]>([]);
  const [hiddenBlanks, setHiddenBlanks] = useState<string[]>([]);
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
    setSlotDrafts({});
    setExtraKeys([]);
    setHiddenBlanks([]);
  }
  const pendingAddsNow = filtersChanged ? [] : pendingAdds;
  const pendingRemovesNow = filtersChanged ? [] : pendingRemoves;
  const extraKeysNow = timeKey !== selectionKey ? [] : extraKeys;
  const hiddenBlanksNow = timeKey !== selectionKey ? [] : hiddenBlanks;
  const slotDraftsNow = timeKey !== selectionKey ? {} : slotDrafts;

  useEffect(() => {
    setAdmitNotice(null);
  }, [classId, category]);

  useEffect(() => {
    if (schedule === undefined) {
      return;
    }
    setSlotDrafts((current) => {
      let changed = false;
      const next = { ...current };
      for (const [key, draft] of Object.entries(current)) {
        const stored = schedule.find((row) => row.id === key);
        if (!stored) {
          continue;
        }
        if (
          stored.subjectId === draft.subjectId &&
          (stored.startTime ?? "") === draft.startTime &&
          (stored.endTime ?? "") === draft.endTime
        ) {
          delete next[key];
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
    for (const key of extraKeysNow) {
      const day = extraDate(key);
      if (day && !removed.has(day)) {
        merged.add(day);
      }
    }
    return [...merged].sort();
  }, [selectionKey, schedule, pendingAddsNow, pendingRemovesNow, extraKeysNow]);
  const selectedDates = useMemo(() => new Set(dates), [dates]);
  const scheduledDates = useMemo(
    () => new Set((schedule ?? []).map((row) => row.date)),
    [schedule],
  );
  const namesByDate = useMemo(() => {
    const rows = new Map<string, string[]>();
    for (const row of schedule ?? []) {
      const names = rows.get(row.date) ?? [];
      names.push(row.subjectName);
      rows.set(row.date, names);
    }
    return rows;
  }, [schedule]);
  const subjectOptions = useMemo(() => {
    const names = new Map<string, string>();
    for (const slot of timetable ?? []) {
      names.set(slot.subjectId, slot.subjectName);
    }
    for (const row of schedule ?? []) {
      if (!names.has(row.subjectId)) {
        names.set(row.subjectId, row.subjectName);
      }
    }
    return [...names.entries()]
      .map(([id, name]) => ({ id: id as Id<"subjects">, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [timetable, schedule]);

  const latestRef = useRef({
    classId,
    category,
    canSave,
    schedule,
    slotDrafts: slotDraftsNow,
  });
  latestRef.current = {
    classId,
    category,
    canSave,
    schedule,
    slotDrafts: slotDraftsNow,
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
    setExtraKeys((current) => current.filter((key) => extraDate(key) !== day));
    setHiddenBlanks((current) => current.filter((item) => item !== day));
    const persisted = (schedule ?? []).some((row) => row.date === day);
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

  function blankDraft(
    stored?: {
      subjectId: Id<"subjects">;
      startTime?: string;
      endTime?: string;
    },
  ): SlotDraft {
    return {
      subjectId: stored?.subjectId ?? "",
      startTime: stored?.startTime ?? "",
      endTime: stored?.endTime ?? "",
    };
  }

  function editorsFor(day: string) {
    const saved = (schedule ?? []).filter((row) => row.date === day);
    const extras = extraKeysNow.filter((key) => extraDate(key) === day);
    const showBlank =
      saved.length === 0 &&
      !(hiddenBlanksNow.includes(day) && extras.length > 0);
    const rows = [
      ...(showBlank
        ? [
            (() => {
              const key = `new|${day}`;
              const draft = slotDraftsNow[key] ?? blankDraft();
              return {
                key,
                slotId: undefined as Id<"examSchedule"> | undefined,
                subjectId: draft.subjectId as Id<"subjects"> | "",
                subjectName: undefined as string | undefined,
                startTime: draft.startTime,
                endTime: draft.endTime,
              };
            })(),
          ]
        : []),
      ...saved.map((row) => {
        const draft = slotDraftsNow[row.id] ?? blankDraft(row);
        return {
          key: row.id,
          slotId: row.id,
          subjectId: (draft.subjectId || row.subjectId) as Id<"subjects"> | "",
          subjectName: row.subjectName,
          startTime: draft.startTime,
          endTime: draft.endTime,
        };
      }),
      ...extras.map((key) => {
        const draft = slotDraftsNow[key] ?? blankDraft();
        return {
          key,
          slotId: undefined,
          subjectId: draft.subjectId as Id<"subjects"> | "",
          subjectName: undefined,
          startTime: draft.startTime,
          endTime: draft.endTime,
        };
      }),
    ];
    if (rows.length > 0) {
      return rows;
    }
    const key = `new|${day}`;
    const draft = slotDraftsNow[key] ?? blankDraft();
    return [
      {
        key,
        slotId: undefined,
        subjectId: draft.subjectId as Id<"subjects"> | "",
        subjectName: undefined,
        startTime: draft.startTime,
        endTime: draft.endTime,
      },
    ];
  }

  function onTimeDraft(
    key: string,
    stored: { subjectId: Id<"subjects">; startTime?: string; endTime?: string } | undefined,
    field: keyof SlotDraft,
    value: string,
  ) {
    const base = latestRef.current.slotDrafts;
    const previous = base[key] ?? blankDraft(stored);
    latestRef.current.slotDrafts = {
      ...base,
      [key]: { ...previous, [field]: value },
    };
    setSlotDrafts((current) => {
      const previousDraft = current[key] ?? blankDraft(stored);
      const next = { ...current, [key]: { ...previousDraft, [field]: value } };
      latestRef.current.slotDrafts = next;
      return next;
    });
  }

  function addExam(day: string) {
    setHiddenBlanks((current) => current.filter((item) => item !== day));
    setExtraKeys((current) => [
      ...current,
      `extra|${day}|${crypto.randomUUID()}`,
    ]);
  }

  async function onRemoveExam(
    day: string,
    exam: { key: string; slotId?: Id<"examSchedule"> },
  ) {
    if (!exam.slotId) {
      if (exam.key.startsWith("new|")) {
        setHiddenBlanks((current) =>
          current.includes(day) ? current : [...current, day],
        );
      }
      setExtraKeys((current) => current.filter((key) => key !== exam.key));
      setSlotDrafts((current) => {
        if (!(exam.key in current)) {
          return current;
        }
        const next = { ...current };
        delete next[exam.key];
        return next;
      });
      return;
    }
    if (!canSave || !classId || !category || savingDate) {
      return;
    }
    setSavingDate(exam.key);
    try {
      await removeSlot({ classId, category, date: day, slotId: exam.slotId });
      setSlotDrafts((current) => {
        if (!(exam.key in current)) {
          return current;
        }
        const next = { ...current };
        delete next[exam.key];
        return next;
      });
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setSavingDate(null);
    }
  }

  async function onSubjectChange(
    day: string,
    exam: { key: string; slotId?: Id<"examSchedule">; startTime: string; endTime: string },
    subjectId: Id<"subjects">,
  ) {
    if (!canSave || !classId || !category || savingDate) {
      return;
    }
    const draft = slotDraftsNow[exam.key];
    const startTime = draft?.startTime ?? exam.startTime;
    const endTime = draft?.endTime ?? exam.endTime;
    const stored = exam.slotId
      ? (schedule ?? []).find((row) => row.id === exam.slotId)
      : undefined;
    if (
      stored?.subjectId === subjectId &&
      (stored.startTime ?? "") === startTime &&
      (stored.endTime ?? "") === endTime
    ) {
      return;
    }
    if (startTime && endTime && startTime >= endTime) {
      toast.error("Exam end time must be after the start time");
      return;
    }
    setSavingDate(exam.key);
    try {
      await saveSlot({
        classId,
        category,
        date: day,
        subjectId,
        ...(exam.slotId ? { slotId: exam.slotId } : {}),
        startTime,
        endTime,
      });
      if (!exam.slotId) {
        setExtraKeys((current) => current.filter((key) => key !== exam.key));
        setSlotDrafts((current) => {
          if (!(exam.key in current)) {
            return current;
          }
          const next = { ...current };
          delete next[exam.key];
          return next;
        });
      }
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setSavingDate(null);
    }
  }

  function queueTimeSave(
    day: string,
    exam: { key: string; slotId?: Id<"examSchedule"> },
  ) {
    const previous = saveQueue.current.get(exam.key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(async () => {
      const snap = latestRef.current;
      if (!snap.canSave || !snap.classId || !snap.category || !exam.slotId) {
        return;
      }
      const stored = (snap.schedule ?? []).find((row) => row.id === exam.slotId);
      if (!stored) {
        return;
      }
      const draft = snap.slotDrafts[exam.key];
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
          slotId: exam.slotId,
          startTime,
          endTime,
        });
      } catch (error) {
        toast.error(mutationResult(error).message);
      }
    });
    saveQueue.current.set(exam.key, next);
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
            display: flex;
            flex-direction: column;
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
            grid-template-columns: 46mm 1fr;
            column-gap: 1.5mm;
            row-gap: 0.4mm;
            margin: 1.4mm 0 0;
            font-size: 14.5pt;
            line-height: 1.12;
          }
          .admit-card-fields dt {
            font-weight: 700;
          }
          .admit-card-fields dd {
            margin: 0;
            overflow-wrap: anywhere;
          }
          .admit-card-schedule-block {
            margin-top: 2mm;
            border-top: 0.4mm solid #000;
            border-bottom: 0.4mm solid #000;
            padding: 1.2mm 0 1.3mm;
            text-align: center;
          }
          .admit-card-schedule-title {
            margin: 0;
            font-size: 10pt;
            font-weight: 700;
            line-height: 1.15;
            text-align: center;
            text-decoration: underline;
            text-underline-offset: 0.45mm;
          }
          .admit-card-empty {
            margin: 0.8mm 0 0;
            font-size: 10pt;
            font-weight: 700;
            line-height: 1.2;
            text-align: center;
          }
          .admit-card-schedule {
            width: max-content;
            max-width: 100%;
            margin: 0.8mm auto 0;
            border-collapse: separate;
            border-spacing: 1.35mm 1.15mm;
            table-layout: auto;
          }
          .admit-card-schedule th,
          .admit-card-schedule td {
            padding: 0.2mm 0.2mm;
            font-size: 10pt;
            font-weight: 700;
            line-height: 1.15;
            text-align: center;
            vertical-align: baseline;
          }
          .admit-card-schedule th {
            padding-bottom: 0.2mm;
          }
          .admit-card-schedule tr {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .admit-card-date,
          .admit-card-subject,
          .admit-card-time {
            white-space: nowrap;
          }
          .admit-card-signs {
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            gap: 5mm;
            margin-top: auto;
            padding: 2mm 2mm 0.2mm;
          }
          .admit-card-sign {
            display: flex;
            flex: 1 1 0;
            flex-direction: column;
            align-items: center;
            min-width: 0;
            text-align: center;
          }
          .admit-card-sign-space {
            display: block;
            width: 32mm;
            max-width: 100%;
            height: 9mm;
            border-bottom: 0.35mm solid #000;
          }
          .admit-card-sign-label {
            margin-top: 0.8mm;
            font-size: 10pt;
            font-weight: 700;
            line-height: 1.1;
          }
        }
      `}</style>
      <div className="space-y-6 print:hidden">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Exam schedule</h1>
        <p className="text-sm text-muted-foreground">
          Choose a term exam and class, then add each exam. A day can have more than one.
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
            <SelectedDateList dates={dates} namesByDate={namesByDate} />
            <p className="text-sm text-muted-foreground">
              Select a category and class to choose a subject.
            </p>
          </>
        ) : timetable === undefined || schedule === undefined ? (
          <>
            <SelectedDateList dates={dates} namesByDate={namesByDate} />
            <p className="text-sm text-muted-foreground">Loading subjects…</p>
          </>
        ) : subjectOptions.length === 0 ? (
          <>
            <SelectedDateList dates={dates} namesByDate={namesByDate} />
            <p className="text-sm text-muted-foreground">
              No subjects are on this class timetable.
            </p>
          </>
        ) : (
          <ul className="space-y-4">
            {dates.map((day) => {
              const editors = editorsFor(day);
              return (
                <li key={day} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">{formatIsoDate(day)}</p>
                    {canSave ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label={`Add another exam on ${formatIsoDate(day)}`}
                        disabled={saving}
                        onClick={() => addExam(day)}
                      >
                        <Plus />
                      </Button>
                    ) : null}
                  </div>
                  <ul className="space-y-3">
                    {editors.map((exam, index) => {
                      const subjectName =
                        subjectOptions.find((item) => item.id === exam.subjectId)
                          ?.name ?? exam.subjectName;
                      const stored = exam.slotId
                        ? (schedule ?? []).find((row) => row.id === exam.slotId)
                        : undefined;
                      return (
                        <li key={exam.key} className="space-y-2">
                          <div className="flex items-start gap-2">
                            <div className="min-w-0 flex-1">
                              {canSave ? (
                                <Select
                                  value={exam.subjectId || null}
                                  items={Object.fromEntries(
                                    subjectOptions.map((item) => [item.id, item.name]),
                                  )}
                                  disabled={saving}
                                  onValueChange={(value) => {
                                    if (value) {
                                      void onSubjectChange(
                                        day,
                                        exam,
                                        value as Id<"subjects">,
                                      );
                                    }
                                  }}
                                >
                                  <SelectTrigger
                                    className="w-full"
                                    aria-label={`Subject ${index + 1} for ${formatIsoDate(day)}`}
                                  >
                                    <span className="truncate">
                                      {savingDate === exam.key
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
                            </div>
                            {canSave && editors.length > 1 ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Remove exam ${index + 1} on ${formatIsoDate(day)}`}
                                disabled={saving}
                                onClick={() => void onRemoveExam(day, exam)}
                              >
                                <X />
                              </Button>
                            ) : null}
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <ExamClockField
                              idPrefix={`exam-start-${exam.key}`}
                              label="Start"
                              value={exam.startTime}
                              disabled={!canSave || saving}
                              groupLabel={`Start time ${index + 1} for ${formatIsoDate(day)}`}
                              onChange={(value) =>
                                onTimeDraft(exam.key, stored, "startTime", value)
                              }
                              onCommit={() => queueTimeSave(day, exam)}
                            />
                            <ExamClockField
                              idPrefix={`exam-end-${exam.key}`}
                              label="End"
                              value={exam.endTime}
                              disabled={!canSave || saving}
                              groupLabel={`End time ${index + 1} for ${formatIsoDate(day)}`}
                              onChange={(value) =>
                                onTimeDraft(exam.key, stored, "endTime", value)
                              }
                              onCommit={() => queueTimeSave(day, exam)}
                            />
                          </div>
                          {!exam.slotId && (exam.startTime || exam.endTime) ? (
                            <p className="text-xs text-muted-foreground">
                              Choose a subject to save these times.
                            </p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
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

"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { toast } from "sonner";
import { canViewSchoolAdmin } from "@/lib/access";
import { mutationResult } from "@/lib/result";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const PLAN_MAX = 2000;
const WEEK_NAMES = [
  "First week",
  "Second week",
  "Third week",
  "Fourth week",
  "Fifth week",
  "Sixth week",
] as const;
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function currentMonth() {
  const ist = new Date(Date.now() + IST_OFFSET_MS);
  const month = String(ist.getUTCMonth() + 1).padStart(2, "0");
  return `${ist.getUTCFullYear()}-${month}`;
}

function weeksOfMonth(monthKey: string) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthKey);
  if (!match) {
    return [];
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 2000 || year > 2100) {
    return [];
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthName = MONTH_SHORT[month - 1] ?? "";
  const weeks = [];
  let startDay = 1;
  while (startDay <= lastDay && weeks.length < WEEK_NAMES.length) {
    const weekday = new Date(Date.UTC(year, month - 1, startDay)).getUTCDay();
    const daysUntilSunday = weekday === 0 ? 0 : 7 - weekday;
    const endDay = Math.min(startDay + daysUntilSunday, lastDay);
    const range =
      startDay === endDay
        ? `${startDay} ${monthName} ${year}`
        : `${startDay} ${monthName} – ${endDay} ${monthName} ${year}`;
    weeks.push({
      week: weeks.length + 1,
      name: WEEK_NAMES[weeks.length],
      range,
    });
    startDay = endDay + 1;
  }
  return weeks;
}

function canUsePlanner(user: { role: string; staffRole?: string }) {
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

export default function MonthlyPlannerPage() {
  const me = useQuery(api.users.me);
  const allowed = me ? canUsePlanner(me) : false;
  const readOnly = me?.staffRole === "observer";
  const classes = useQuery(api.monthlyPlanner.listClasses, allowed ? {} : "skip");
  const [classId, setClassId] = useState<Id<"classes"> | "">("");
  const [subjectId, setSubjectId] = useState<Id<"subjects"> | "">("");
  const [month, setMonth] = useState(currentMonth);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [loadedKey, setLoadedKey] = useState("");
  const [savingWeek, setSavingWeek] = useState<number | null>(null);
  const save = useMutation(api.monthlyPlanner.save);

  const subjects = useQuery(
    api.monthlyPlanner.listSubjects,
    allowed && classId ? { classId } : "skip",
  );
  const weeks = useMemo(() => weeksOfMonth(month), [month]);
  const plans = useQuery(
    api.monthlyPlanner.forClassMonth,
    allowed && classId && subjectId && month
      ? { classId, subjectId, month }
      : "skip",
  );
  const selectionKey =
    classId && subjectId && month ? `${classId}:${subjectId}:${month}` : "";

  useEffect(() => {
    if (!selectionKey || plans === undefined || loadedKey === selectionKey) {
      return;
    }
    const next: Record<number, string> = {};
    for (const row of plans) {
      next[row.week] = row.plan;
    }
    setDrafts(next);
    setLoadedKey(selectionKey);
  }, [plans, selectionKey, loadedKey]);

  if (me === undefined || (allowed && classes === undefined)) {
    return <p className="text-sm text-muted-foreground">Loading planner…</p>;
  }
  if (me === null) {
    return (
      <p className="text-sm text-muted-foreground">
        Signed in, but no user profile was found.
      </p>
    );
  }
  if (!allowed) {
    return (
      <p className="text-sm text-muted-foreground">
        Monthly planner is for teachers, class teachers, incharges, and data
        entry.
      </p>
    );
  }
  if (classes === undefined) {
    return <p className="text-sm text-muted-foreground">Loading planner…</p>;
  }

  const savedPlan = (week: number) =>
    plans?.find((row) => row.week === week)?.plan ?? "";
  const ready = Boolean(
    classId && subjectId && weeks.length > 0 && loadedKey === selectionKey,
  );
  const ownSubjectsOnly = Boolean(me && !canViewSchoolAdmin(me));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Monthly planner</h1>
        <p className="text-sm text-muted-foreground">
          Choose a class, a subject, and a month, then write what you will teach
          each week. The boxes accept Hindi and Urdu.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Class, subject, and month</CardTitle>
          <CardDescription>
            The first week starts on the 1st. Each week ends on Sunday, and the last week ends on the last day of the month.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="planner-class">Class</Label>
            <Select
              value={classId || null}
              items={Object.fromEntries(
                (classes ?? []).map((classroom) => [
                  classroom.classId,
                  classroom.classLabel,
                ]),
              )}
              onValueChange={(value) => {
                const nextClassId = (value as Id<"classes">) || "";
                setClassId(nextClassId);
                setSubjectId("");
              }}
            >
              <SelectTrigger id="planner-class" className="w-full">
                <span className="truncate">
                  {classes?.find((classroom) => classroom.classId === classId)
                    ?.classLabel ?? "Select class"}
                </span>
              </SelectTrigger>
              <SelectContent>
                {(classes ?? []).map((classroom) => (
                  <SelectItem key={classroom.classId} value={classroom.classId}>
                    {classroom.classLabel}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="planner-subject">Subject</Label>
            <Select
              value={subjectId || null}
              disabled={!classId || subjects === undefined}
              items={Object.fromEntries(
                (subjects ?? []).map((subject) => [
                  subject.subjectId,
                  subject.subjectName,
                ]),
              )}
              onValueChange={(value) => {
                setSubjectId((value as Id<"subjects">) || "");
              }}
            >
              <SelectTrigger id="planner-subject" className="w-full">
                <span className="truncate">
                  {subjects?.find((subject) => subject.subjectId === subjectId)
                    ?.subjectName ?? "Select subject"}
                </span>
              </SelectTrigger>
              <SelectContent>
                {(subjects ?? []).map((subject) => (
                  <SelectItem key={subject.subjectId} value={subject.subjectId}>
                    {subject.subjectName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="planner-month">Month</Label>
            <Input
              id="planner-month"
              type="month"
              min="2000-01"
              max="2100-12"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {classes.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No classes are assigned to you yet.
        </p>
      ) : !classId ? (
        <p className="text-sm text-muted-foreground">
          Choose a class to write its monthly plan.
        </p>
      ) : subjects === undefined ? (
        <p className="text-sm text-muted-foreground">Loading subjects…</p>
      ) : subjects.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {ownSubjectsOnly
            ? "You do not teach a subject in this class."
            : "This class has no subjects on the timetable."}
        </p>
      ) : !subjectId ? (
        <p className="text-sm text-muted-foreground">
          Choose a subject to write its monthly plan.
        </p>
      ) : weeks.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Choose a month to see its weeks.
        </p>
      ) : !ready || plans === undefined ? (
        <p className="text-sm text-muted-foreground">Loading this month…</p>
      ) : (
        <div className="space-y-4">
          {weeks.map((week) => {
            const draft = drafts[week.week] ?? "";
            const unchanged = draft.trim() === savedPlan(week.week);
            return (
              <Card key={week.week}>
                <CardHeader>
                  <CardTitle>{week.name}</CardTitle>
                  <CardDescription>{week.range}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Label htmlFor={`planner-week-${week.week}`} className="sr-only">
                    {week.name} plan
                  </Label>
                  <Textarea
                    id={`planner-week-${week.week}`}
                    value={draft}
                    dir="auto"
                    lang="und"
                    readOnly={readOnly}
                    maxLength={PLAN_MAX}
                    placeholder="What will you teach this week?"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    className="script-text min-h-28 leading-[2]"
                    onChange={(event) => {
                      const value = event.target.value;
                      setDrafts((current) => ({
                        ...current,
                        [week.week]: value,
                      }));
                    }}
                  />
                  {readOnly ? null : (
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        disabled={
                          savingWeek === week.week ||
                          unchanged ||
                          !classId ||
                          !subjectId
                        }
                        onClick={() => {
                          if (!classId || !subjectId) {
                            return;
                          }
                          const savingClassId = classId;
                          const savingSubjectId = subjectId;
                          setSavingWeek(week.week);
                          void save({
                            classId: savingClassId,
                            subjectId: savingSubjectId,
                            month,
                            week: week.week,
                            plan: draft,
                          })
                            .then(() => {
                              toast.success(`${week.name} saved`);
                            })
                            .catch((error: unknown) => {
                              toast.error(mutationResult(error).message);
                            })
                            .finally(() => {
                              setSavingWeek((current) =>
                                current === week.week ? null : current,
                              );
                            });
                        }}
                      >
                        {savingWeek === week.week ? "Saving…" : "Save"}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

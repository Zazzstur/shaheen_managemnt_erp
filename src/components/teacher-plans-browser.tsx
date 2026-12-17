"use client";

import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { PersonField } from "@/components/person-field";
import { currentMonth, weeksOfMonth } from "@/lib/planner-month";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function TeacherPlansBrowser({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  const teachers = useQuery(api.timetables.listTimetableTeachers, {});
  const [teacherId, setTeacherId] = useState<Id<"users"> | "">("");
  const [month, setMonth] = useState(currentMonth);
  const weeks = useMemo(() => weeksOfMonth(month), [month]);
  const plans = useQuery(
    api.monthlyPlanner.forTeacherMonth,
    teacherId && month ? { teacherId, month } : "skip",
  );
  const selected = (teachers ?? []).find((teacher) => teacher._id === teacherId);

  if (teachers === undefined) {
    return <p className="text-sm text-muted-foreground">Loading planner…</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Teacher and month</CardTitle>
          <CardDescription>
            The first week starts on the 1st. Each week ends on Sunday, and the
            last week ends on the last day of the month.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="planner-teacher">Teacher</Label>
            <PersonField
              people={teachers.map((teacher) => ({
                id: teacher._id,
                label: teacher.name,
                searchText: teacher.name,
              }))}
              selectedId={teacherId || undefined}
              selectedLabel={selected?.name}
              placeholder="Search teachers"
              searchPlaceholder="Search teachers"
              listLabel="Teachers"
              onSelect={(id) => setTeacherId(id as Id<"users">)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="planner-admin-month">Month</Label>
            <Input
              id="planner-admin-month"
              type="month"
              min="2000-01"
              max="2100-12"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            />
          </div>
        </CardContent>
      </Card>
      {!teacherId ? (
        <p className="text-sm text-muted-foreground">
          Search for a teacher to see their monthly plan.
        </p>
      ) : weeks.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Choose a month to see its weeks.
        </p>
      ) : plans === undefined ? (
        <p className="text-sm text-muted-foreground">Loading this month…</p>
      ) : plans.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          This teacher has no classes on the timetable.
        </p>
      ) : (
        <div className="space-y-4">
          {plans.map((group) => {
            const duty = group.kind === "incharge_duty";
            return (
              <Card key={duty ? "incharge-duty" : `${group.classId}:${group.subjectId}`}>
                <CardHeader>
                  <CardTitle>{duty ? "Incharge duty" : group.classLabel}</CardTitle>
                  <CardDescription>
                    {duty ? "Not tied to a class or subject." : group.subjectName}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {weeks.map((week) => {
                    const plan =
                      group.weeks.find((row) => row.week === week.week)?.plan ??
                      "";
                    return (
                      <div key={week.week} className="space-y-1">
                        <p className="font-medium">{week.name}</p>
                        <p className="text-sm text-muted-foreground">{week.range}</p>
                        <p
                          dir="auto"
                          lang="und"
                          className={
                            plan
                              ? "script-text text-sm whitespace-pre-wrap"
                              : "text-sm text-muted-foreground"
                          }
                        >
                          {plan || "No plan entered."}
                        </p>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

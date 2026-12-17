"use client";

import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { TeacherPlansBrowser } from "@/components/teacher-plans-browser";
import { canOpenTeachersMonthlyPlanner } from "@/lib/access";

export default function TeachersMonthlyPlannerPage() {
  const me = useQuery(api.users.me);
  if (me === undefined) {
    return <p className="text-sm text-muted-foreground">Loading planner…</p>;
  }
  if (me === null) {
    return (
      <p className="text-sm text-muted-foreground">
        Signed in, but no user profile was found.
      </p>
    );
  }
  if (!canOpenTeachersMonthlyPlanner(me)) {
    return (
      <p className="text-sm text-muted-foreground">
        Teachers monthly planner is for incharges and the office.
      </p>
    );
  }
  return (
    <TeacherPlansBrowser
      title="Teachers monthly planner"
      description="Choose a teacher and a month to read the plan they saved. This page does not change their plan."
    />
  );
}

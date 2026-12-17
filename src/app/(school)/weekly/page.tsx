"use client";

import { useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { canViewSchoolAdmin } from "@/lib/access";
import { categoryTotals, schoolToday, weeklyTotals, type Week } from "./weekly-totals";

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const creditColor = "text-green-700 dark:text-green-400";
const debitColor = "text-red-700 dark:text-red-400";

function WeekRow({ week }: { week: Week }) {
  const [open, setOpen] = useState(false);
  const categories = categoryTotals(week);
  const toggleLabel = open ? "Hide categories" : "Show categories";
  const range = `${date.format(week.start)} – ${date.format(week.end)}`;

  return (
    <section className="space-y-3 p-4">
      <div className="grid items-center gap-3 @2xl:grid-cols-2">
        <div>
          <h2 className="flex flex-wrap items-center gap-2 font-semibold">
            {range}
            {week.isCurrent && <Badge>This week</Badge>}
          </h2>
          {categories.length === 0 ? (
            <p className="mt-1 text-muted-foreground">No credits or debits this week.</p>
          ) : (
            <button
              type="button"
              className="mt-1 inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
              aria-expanded={open}
              aria-label={`${toggleLabel} for ${range}`}
              onClick={() => setOpen(!open)}
            >
              {toggleLabel}
              <ChevronDown className={`size-4 ${open ? "rotate-180" : ""}`} />
            </button>
          )}
        </div>
        <dl className="flex flex-wrap gap-3 tabular-nums @2xl:text-right">
          <div className="flex-1">
            <dt className="text-muted-foreground">Credits</dt>
            <dd className={`text-base font-semibold ${creditColor}`}>
              {rupees.format(week.creditPaise / 100)}
            </dd>
          </div>
          <div className="flex-1">
            <dt className="text-muted-foreground">Debits</dt>
            <dd className={`text-base font-semibold ${debitColor}`}>
              {rupees.format(week.debitPaise / 100)}
            </dd>
          </div>
        </dl>
      </div>
      {open && categories.length > 0 && (
        <ul className="divide-y rounded-lg bg-muted/50 px-3">
          {categories.map(({ key, label, paise, credit }) => (
            <li key={key} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{label}</span>
              <span className={`font-medium tabular-nums ${credit ? creditColor : debitColor}`}>
                {credit ? "+" : "−"}{rupees.format(paise / 100)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function WeeklyPage() {
  const me = useQuery(api.users.me);
  const allowed = me && me.staffRole !== "data_entry" && canViewSchoolAdmin(me);
  const summary = useQuery(api.cashFlow.summary, allowed ? {} : "skip");
  const [today, setToday] = useState(schoolToday);

  useEffect(() => {
    const timer = window.setInterval(() => setToday(schoolToday()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  if (me === undefined || (allowed && summary === undefined)) {
    return <p className="text-sm text-muted-foreground">Loading weekly totals…</p>;
  }
  if (!allowed || !summary) {
    return (
      <p className="text-sm text-muted-foreground">
        {me ? "You do not have access to weekly cash flow." : "Your account is not available. Sign in again."}
      </p>
    );
  }

  const weeks = weeklyTotals(summary.movements, today);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Weekly</h1>
        <p className="text-sm text-muted-foreground">
          Total credits and debits from Monday through Sunday (IST).
        </p>
      </div>
      <Card className="@container gap-0 divide-y py-0">
        {weeks.map((week) => <WeekRow key={week.start} week={week} />)}
      </Card>
    </div>
  );
}

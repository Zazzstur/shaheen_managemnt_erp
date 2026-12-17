"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { toast } from "sonner";
import { isHalfDayCount, leavePay } from "@convex/lib/payroll";
import { canViewSchoolAdmin, isSchoolAdmin } from "@/lib/access";
import { mutationResult } from "@/lib/result";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type PaymentMode = "cash" | "online";

type Payment = {
  id: Id<"staffPayments">;
  amount: number;
  paidOn: string;
  mode: PaymentMode;
  note?: string;
};

type PayStatus = "PENDING" | "PARTIAL" | "PAID";

type SalaryMonth = {
  month: string;
  salary: number;
  totalLeaves: number;
  paidLeavesAllowed: number;
  unpaidLeaves: number;
  leaveDeduction: number;
  advanceAdjusted: number;
  bonus: number;
  netPayable: number;
  applied: number;
  left: number;
  status: PayStatus;
  leaveKnown: boolean;
};

type StaffPayRow = {
  userId: Id<"users">;
  name: string;
  roleLabel: string;
  monthlySalary?: number;
  joiningDate?: string;
  monthSalaries: SalaryMonth[];
  paid: number;
  advance: number;
  due?: number;
  payments: Payment[];
};

function money(value: number) {
  return value.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function todayIso() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function monthLabel(month: string) {
  const [year, raw] = month.split("-");
  const name = MONTH_NAMES[Number(raw) - 1] ?? month;
  return `${name} ${year ?? ""}`.trim();
}

function deductionLabel(amount: number) {
  if (amount <= 0) {
    return money(0);
  }
  return `−${money(amount)}`;
}

function durationLabel(days: number) {
  const rounded = Math.round(days * 2) / 2;
  return rounded === 1 ? "1 day" : `${rounded} days`;
}

function LeaveEditor({
  line,
  userId,
  name,
  open,
  onOpenChange,
}: {
  line: SalaryMonth;
  userId: Id<"users">;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const adjust = useMutation(api.staff.adjustLeaves);
  const [totalLeaves, setTotalLeaves] = useState(String(line.totalLeaves));
  const [paidLeavesAllowed, setPaidLeavesAllowed] = useState(
    String(line.paidLeavesAllowed),
  );
  const [saving, setSaving] = useState(false);
  const total = Number(totalLeaves);
  const paid = Number(paidLeavesAllowed);
  const preview =
    isHalfDayCount(total) && isHalfDayCount(paid)
      ? leavePay({
          baseSalary: line.salary,
          totalLeaves: total,
          paidLeavesAllowed: paid,
          advanceAdjusted: line.advanceAdjusted,
          bonus: line.bonus,
        })
      : null;

  useEffect(() => {
    if (!open) {
      return;
    }
    setTotalLeaves(String(line.totalLeaves));
    setPaidLeavesAllowed(String(line.paidLeavesAllowed));
  }, [open, line.totalLeaves, line.paidLeavesAllowed, line.month]);

  async function onSave() {
    if (!preview) {
      toast.error("Leaves must be between 0 and 31 in steps of 0.5");
      return;
    }
    setSaving(true);
    try {
      await adjust({
        userId,
        month: line.month,
        totalLeaves: total,
        paidLeavesAllowed: paid,
      });
      toast.success(`Updated leave for ${name}`);
      onOpenChange(false);
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Leave for {monthLabel(line.month)}</DialogTitle>
          <DialogDescription>
            {name} gets the paid leaves below. Each extra leave, including half
            days, deducts one thirtieth of {money(line.salary)}.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor={`leaves-${userId}-${line.month}`}>Total leaves</Label>
            <Input
              id={`leaves-${userId}-${line.month}`}
              type="number"
              inputMode="decimal"
              min={0}
              max={31}
              step="0.5"
              value={totalLeaves}
              onChange={(event) => setTotalLeaves(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`paid-leaves-${userId}-${line.month}`}>
              Paid leaves
            </Label>
            <Input
              id={`paid-leaves-${userId}-${line.month}`}
              type="number"
              inputMode="decimal"
              min={0}
              max={31}
              step="0.5"
              value={paidLeavesAllowed}
              onChange={(event) => setPaidLeavesAllowed(event.target.value)}
            />
          </div>
        </div>
        {preview ? (
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <p>Daily rate {money(preview.dailyRate)}</p>
            <p>Unpaid leaves {preview.unpaidLeaves}</p>
            <p>Deduction {deductionLabel(preview.leaveDeduction)}</p>
            <p>Net payable {money(preview.netPayable)}</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Enter leaves in steps of 0.5.
          </p>
        )}
        <Button type="button" disabled={saving || !preview} onClick={() => void onSave()}>
          {saving ? "Saving…" : "Save leave"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function PayDetail({
  row,
  month,
  readOnly = false,
}: {
  row: StaffPayRow;
  month: string;
  readOnly?: boolean;
}) {
  const record = useMutation(api.staff.recordPayment);
  const due = row.due;
  const [paidOn, setPaidOn] = useState(todayIso);
  const [amount, setAmount] = useState(due && due > 0 ? String(due) : "");
  const [mode, setMode] = useState<PaymentMode>("cash");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingMonth, setEditingMonth] = useState<string | null>(null);
  const monthsDue = row.monthSalaries.filter(
    (line) => line.status !== "PAID" || line.month === month,
  );
  const editing = row.monthSalaries.find((line) => line.month === editingMonth);

  async function onRecord() {
    const value = Number(amount);
    const cents = Math.round(value * 100);
    if (
      !Number.isFinite(value) ||
      value <= 0 ||
      value > 10_000_000 ||
      Math.abs(value * 100 - cents) > 1e-6
    ) {
      toast.error("Enter a payment amount greater than 0");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) {
      toast.error("Choose the date the salary was paid");
      return;
    }
    setSaving(true);
    try {
      await record({
        userId: row.userId,
        amount: value,
        paidOn,
        month: paidOn.slice(0, 7),
        mode,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(`Recorded salary payment for ${row.name}`);
      setNote("");
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardDescription>{row.roleLabel}</CardDescription>
        <CardTitle className="text-xl break-words">{row.name}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <div className="min-w-0">
            <p className="text-muted-foreground">Salary</p>
            <p className="text-lg font-medium break-words tabular-nums">
              {row.monthlySalary === undefined ? "—" : money(row.monthlySalary)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-muted-foreground">Paid</p>
            <p className="text-lg font-medium break-words tabular-nums">
              {row.paid > 0 ? money(row.paid) : "—"}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-muted-foreground">Total due</p>
            <p className="text-lg font-medium break-words tabular-nums">
              {due === undefined ? "—" : money(due)}
            </p>
          </div>
        </div>
        {row.advance > 0 ? (
          <p className="text-sm text-muted-foreground">
            {money(row.advance)} is advance beyond the months charged. It is
            already counted in Paid and is not part of Total due.
          </p>
        ) : null}
        {row.monthSalaries.length === 0 ? (
          <p className="text-sm text-muted-foreground">No months to charge.</p>
        ) : monthsDue.length === 0 ? (
          <p className="text-sm text-muted-foreground">No salary is due.</p>
        ) : (
          <>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Month</th>
                    <th className="py-2 pr-3 font-medium">Salary</th>
                    <th className="py-2 pr-3 font-medium">Leaves</th>
                    <th className="py-2 pr-3 font-medium">Deduction</th>
                    <th className="py-2 pr-3 font-medium">Net payable</th>
                    <th className="py-2 pr-3 font-medium">Applied</th>
                    <th className="py-2 pr-3 font-medium">Left</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 font-medium">
                      <span className="sr-only">Edit</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {monthsDue.map((line) => (
                    <tr key={line.month} className="border-b last:border-0">
                      <td className="py-2 pr-3">{monthLabel(line.month)}</td>
                      <td className="py-2 pr-3 tabular-nums">{money(line.salary)}</td>
                      <td className="py-2 pr-3 tabular-nums">
                        {line.leaveKnown
                          ? `${line.totalLeaves} / ${line.paidLeavesAllowed} / ${line.unpaidLeaves}`
                          : "—"}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">
                        {line.leaveKnown ? deductionLabel(line.leaveDeduction) : "—"}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">{money(line.netPayable)}</td>
                      <td className="py-2 pr-3 tabular-nums">{money(line.applied)}</td>
                      <td className="py-2 pr-3 tabular-nums">{money(line.left)}</td>
                      <td className="py-2 pr-3">{line.status}</td>
                      <td className="py-2 text-right">
                        {readOnly ? null : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingMonth(line.month)}
                          >
                            Edit
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="pt-2 text-xs text-muted-foreground">
                Leaves are total / paid / unpaid. One paid leave is included each month.
              </p>
            </div>
            <div className="divide-y rounded-lg border sm:hidden">
              {monthsDue.map((line) => (
                <div key={line.month} className="space-y-2 px-3 py-2 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-medium">{monthLabel(line.month)}</p>
                    <p className="shrink-0">{line.status}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="min-w-0">
                      <p className="text-muted-foreground">Salary</p>
                      <p className="break-words tabular-nums">{money(line.salary)}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-muted-foreground">Leaves</p>
                      <p className="break-words tabular-nums">
                        {line.leaveKnown
                          ? `${line.totalLeaves} / ${line.paidLeavesAllowed} / ${line.unpaidLeaves}`
                          : "—"}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-muted-foreground">Deduction</p>
                      <p className="break-words tabular-nums">
                        {line.leaveKnown ? deductionLabel(line.leaveDeduction) : "—"}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-muted-foreground">Net payable</p>
                      <p className="break-words tabular-nums">{money(line.netPayable)}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-muted-foreground">Applied</p>
                      <p className="break-words tabular-nums">{money(line.applied)}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-muted-foreground">Left</p>
                      <p className="break-words tabular-nums">{money(line.left)}</p>
                    </div>
                  </div>
                  {readOnly ? null : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setEditingMonth(line.month)}
                    >
                      Edit leaves
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
        {editing ? (
          <LeaveEditor
            key={`${editing.month}:${editing.totalLeaves}:${editing.paidLeavesAllowed}`}
            line={editing}
            userId={row.userId}
            name={row.name}
            open
            onOpenChange={(next) => {
              if (!next) {
                setEditingMonth(null);
              }
            }}
          />
        ) : null}
        {readOnly ? (
          <p className="text-sm text-muted-foreground">
            Read-only. Observers cannot record salary.
          </p>
        ) : (
        <div className="flex min-w-0 flex-col gap-3">
          <div className="grid gap-2">
            <Label htmlFor={`amount-${row.userId}`}>Amount</Label>
            <Input
              id={`amount-${row.userId}`}
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              placeholder="0.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid min-w-0 gap-2">
              <Label htmlFor={`date-${row.userId}`}>Paid on</Label>
              <Input
                id={`date-${row.userId}`}
                type="date"
                className="w-full min-w-0"
                value={paidOn}
                onChange={(event) => setPaidOn(event.target.value)}
              />
            </div>
            <div className="grid min-w-0 gap-2">
              <Label htmlFor={`mode-${row.userId}`}>Mode</Label>
              <Select
                value={mode}
                items={{ cash: "Cash", online: "Online" }}
                onValueChange={(next) => {
                  if (next === "cash" || next === "online") {
                    setMode(next);
                  }
                }}
              >
                <SelectTrigger id={`mode-${row.userId}`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="online">Online</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`note-${row.userId}`}>Note</Label>
            <Input
              id={`note-${row.userId}`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          <Button
            type="button"
            className="w-full sm:w-auto"
            disabled={saving}
            onClick={() => void onRecord()}
          >
            {saving ? "Saving…" : "Record"}
          </Button>
        </div>
        )}
        {row.payments.length > 0 ? (
          <div className="space-y-1 text-sm">
            <p className="font-medium">Payments</p>
            {row.payments.map((payment) => (
              <p key={payment.id} className="text-muted-foreground">
                {payment.paidOn}: {money(payment.amount)} ·{" "}
                {payment.mode === "cash" ? "Cash" : "Online"}
                {payment.note ? ` · ${payment.note}` : ""}
              </p>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function PaymentRoster({
  rows,
  month,
  onMonth,
  readOnly = false,
}: {
  rows: StaffPayRow[];
  month: string;
  onMonth: (month: string) => void;
  readOnly?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<Id<"users"> | null>(null);
  const [summary, setSummary] = useState<"due" | "leave" | "paid" | null>(null);
  const [allTime, setAllTime] = useState(false);
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) {
      return rows;
    }
    return rows.filter((row) =>
      [row.name, row.roleLabel].some((value) => value.toLowerCase().includes(query)),
    );
  }, [rows, search]);
  const dueTotal = rows.reduce((sum, row) => sum + (row.due ?? 0), 0);
  const dueRecords = rows.filter((row) => (row.due ?? 0) > 0);
  const paidRecords = rows
    .flatMap((row) =>
      row.payments
        .filter((payment) => allTime || payment.paidOn.startsWith(month))
        .map((payment) => ({
          payment,
          userId: row.userId,
          name: row.name,
        })),
    )
    .sort(
      (left, right) =>
        right.payment.paidOn.localeCompare(left.payment.paidOn) ||
        left.name.localeCompare(right.name),
    );
  const paidTotal = paidRecords.reduce((sum, record) => sum + record.payment.amount, 0);
  const leaveRecords = rows.flatMap((row) => {
    const lines = row.monthSalaries.filter(
      (line) => line.leaveKnown && (allTime || line.month === month),
    );
    const totalLeaves = lines.reduce((sum, line) => sum + line.totalLeaves, 0);
    const unpaidLeaves = lines.reduce((sum, line) => sum + line.unpaidLeaves, 0);
    const leaveDeduction = lines.reduce((sum, line) => sum + line.leaveDeduction, 0);
    if (allTime ? totalLeaves <= 0 : leaveDeduction <= 0) {
      return [];
    }
    return [{ row, totalLeaves, unpaidLeaves, leaveDeduction }];
  });
  const leaveDeductionTotal = leaveRecords.reduce(
    (sum, record) => sum + record.leaveDeduction,
    0,
  );
  const leaveDuration = leaveRecords.reduce((sum, record) => sum + record.totalLeaves, 0);

  function showStaff(userId: Id<"users">) {
    setSelectedId(userId);
    document.getElementById(`staff-pay-${userId}`)?.scrollIntoView({
      block: "nearest",
    });
  }

  function toggleSummary(next: "due" | "leave" | "paid") {
    setSummary((current) => (current === next ? null : next));
  }

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-2">
          <Label htmlFor="payment-month">Month</Label>
          <Input
            id="payment-month"
            type="month"
            min="2000-01"
            max={todayIso().slice(0, 7)}
            value={month}
            onChange={(event) => {
              onMonth(event.target.value);
              setAllTime(false);
            }}
          />
        </div>
        <Button
          type="button"
          variant={allTime ? "default" : "outline"}
          aria-pressed={allTime}
          onClick={() => setAllTime((current) => !current)}
        >
          All time
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <button
          type="button"
          aria-pressed={summary === "due"}
          className="flex flex-col gap-4 rounded-xl bg-card p-4 text-left text-sm ring-1 ring-foreground/10 hover:bg-muted aria-pressed:bg-muted"
          onClick={() => toggleSummary("due")}
        >
          <span className="text-muted-foreground">Total due</span>
          <span className="text-2xl font-medium tabular-nums">{money(dueTotal)}</span>
          <span className="text-muted-foreground">
            Salary still owed from each joining date through today, after leave deductions.
          </span>
        </button>
        <button
          type="button"
          aria-pressed={summary === "leave"}
          className="flex flex-col gap-4 rounded-xl bg-card p-4 text-left text-sm ring-1 ring-foreground/10 hover:bg-muted aria-pressed:bg-muted"
          onClick={() => toggleSummary("leave")}
        >
          <span className="text-muted-foreground">
            {allTime ? "Leave duration" : "Leave deductions"}
          </span>
          <span className="text-2xl font-medium tabular-nums">
            {allTime ? durationLabel(leaveDuration) : money(leaveDeductionTotal)}
          </span>
          <span className="text-muted-foreground">
            {allTime
              ? `Leave taken since each joining date. Unpaid deductions total ${money(leaveDeductionTotal)}.`
              : `Unpaid leave in ${monthLabel(month)}, at one thirtieth of salary per day.`}
          </span>
        </button>
        <button
          type="button"
          aria-pressed={summary === "paid"}
          className="flex flex-col gap-4 rounded-xl bg-card p-4 text-left text-sm ring-1 ring-foreground/10 hover:bg-muted aria-pressed:bg-muted"
          onClick={() => toggleSummary("paid")}
        >
          <span className="text-muted-foreground">Paid</span>
          <span className="text-2xl font-medium tabular-nums">{money(paidTotal)}</span>
          <span className="text-muted-foreground">
            {allTime
              ? "Payments recorded since staff joined."
              : `Payments recorded in ${monthLabel(month)}.`}
          </span>
        </button>
      </div>
      {summary === "due" ? (
        dueRecords.length === 0 ? (
          <p className="text-sm text-muted-foreground">No salary is due.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {dueRecords.map((row) => (
              <button
                key={row.userId}
                type="button"
                className="w-full rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted"
                onClick={() => showStaff(row.userId)}
              >
                <span className="font-medium">{row.name}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {row.roleLabel} · Due {money(row.due ?? 0)}
                </span>
              </button>
            ))}
          </div>
        )
      ) : null}
      {summary === "leave" ? (
        leaveRecords.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {allTime
              ? "No leave has been recorded."
              : `No unpaid leave in ${monthLabel(month)}.`}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {leaveRecords.map(({ row, totalLeaves, unpaidLeaves, leaveDeduction }) => (
              <button
                key={row.userId}
                type="button"
                className="w-full rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted"
                onClick={() => showStaff(row.userId)}
              >
                <span className="font-medium">{row.name}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {durationLabel(totalLeaves)} · {unpaidLeaves} unpaid ·{" "}
                  {deductionLabel(leaveDeduction)}
                </span>
              </button>
            ))}
          </div>
        )
      ) : null}
      {summary === "paid" ? (
        paidRecords.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {allTime
              ? "No payments recorded yet."
              : `No payments recorded in ${monthLabel(month)}.`}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {paidRecords.map(({ payment, userId, name }) => (
              <button
                key={payment.id}
                type="button"
                className="w-full rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted"
                onClick={() => showStaff(userId)}
              >
                <span className="font-medium">{name}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {payment.paidOn} · {money(payment.amount)} ·{" "}
                  {payment.mode === "cash" ? "Cash" : "Online"}
                  {payment.note ? ` · ${payment.note}` : ""}
                </span>
              </button>
            ))}
          </div>
        )
      ) : null}
      <div className="grid min-w-0 max-w-xl gap-2">
        <Label htmlFor="payment-search">Search staff</Label>
        <Input
          id="payment-search"
          value={search}
          placeholder="Name or role"
          autoComplete="off"
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No staff accounts yet.</p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">No matching staff.</p>
      ) : (
        <div className="flex min-w-0 flex-col gap-2">
          {visible.map((row) => {
            const open = row.userId === selectedId;
            const dueLabel =
              row.due === undefined
                ? ""
                : row.due > 0
                  ? ` · Due ${money(row.due)}`
                  : " · Paid";
            return (
              <div
                key={row.userId}
                id={`staff-pay-${row.userId}`}
                className="flex min-w-0 flex-col gap-2"
              >
                <button
                  type="button"
                  aria-pressed={open}
                  aria-expanded={open}
                  className="w-full min-w-0 rounded-lg border px-3 py-2 text-left text-sm break-words hover:bg-muted aria-pressed:bg-muted"
                  onClick={() => setSelectedId(row.userId)}
                >
                  <span className="font-medium">{row.name}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {row.roleLabel}
                    {dueLabel}
                  </span>
                </button>
                {open ? (
                  <PayDetail
                    key={`${row.userId}:${row.paid}:${row.due ?? ""}:${row.payments.length}:${month}`}
                    readOnly={readOnly}
                    row={row}
                    month={month}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function StaffPaymentsPage() {
  const me = useQuery(api.users.me);
  const allowed = me ? canViewSchoolAdmin(me) : false;
  const canEdit = me ? isSchoolAdmin(me) : false;
  const [asOf] = useState(todayIso);
  const [month, setMonth] = useState(() => todayIso().slice(0, 7));
  const generate = useMutation(api.staff.generatePayroll);
  const rows = useQuery(
    api.staff.ledger,
    allowed && month ? { asOf, month } : "skip",
  );

  useEffect(() => {
    if (!canEdit || !/^\d{4}-\d{2}$/.test(month)) {
      return;
    }
    let cancelled = false;
    void generate({ month }).catch((error: unknown) => {
      if (!cancelled) {
        toast.error(mutationResult(error).message);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [canEdit, generate, month]);

  return (
    <div className="min-w-0 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Staff payments</h1>
        <p className="text-sm text-muted-foreground">
          Record salary paid to each staff member. Total due is every month since they joined, minus payments already recorded. Each month includes 1 paid leave. Further leave is deducted at 1/30 of that month&apos;s salary.
        </p>
      </div>
      {me === undefined || (allowed && rows === undefined) ? (
        <p className="text-sm text-muted-foreground">Loading staff payments…</p>
      ) : me === null ? (
        <p className="text-sm text-destructive">
          Your account is not available. Sign in again.
        </p>
      ) : !allowed ? (
        <p className="text-sm text-muted-foreground">
          Only super admins and data entry can record staff payments.
        </p>
      ) : rows ? (
        <PaymentRoster
          rows={rows}
          month={month}
          onMonth={setMonth}
          readOnly={!canEdit}
        />
      ) : null}
    </div>
  );
}

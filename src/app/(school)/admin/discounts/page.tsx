"use client";

import { FormEvent, useState } from "react";
import { cn } from "@/lib/utils";
import { SiblingPanel } from "./sibling-panel";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { toast } from "sonner";
import { canViewSchoolAdmin, isOfficeAccount } from "@/lib/access";
import { mutationResult } from "@/lib/result";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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

type Kind = "percent" | "amount";

function money(value: number) {
  return value.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  });
}

const VISIBLE_ASSIGNED = 5;

function bracketSummary(kind: Kind, value: number) {
  if (kind === "percent") {
    return `${value}% of the monthly academic fee`;
  }
  return `${money(value)} off the monthly academic fee`;
}

function fatherLabel(name: string | null) {
  return name ? `Father ${name}` : "Father name not recorded";
}

function parseValue(kind: Kind, raw: string) {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  if (kind === "percent" && value > 100) {
    return null;
  }
  if (kind === "amount" && value > 10_000_000) {
    return null;
  }
  return value;
}

export default function DiscountsPage() {
  const me = useQuery(api.users.me);
  const allowed =
    me !== undefined &&
    me !== null &&
    (canViewSchoolAdmin(me) || me.role === "parent" || me.role === "student");
  const brackets = useQuery(api.discounts.list, allowed ? {} : "skip");
  const sibling = useQuery(
    api.siblingDiscount.overview,
    allowed ? {} : "skip",
  );
  const createBracket = useMutation(api.discounts.create);
  const canEdit = me ? isOfficeAccount(me) : false;
  const [mode, setMode] = useState<"general" | "sibling">("general");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("percent");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  function resetForm() {
    setName("");
    setValue("");
    setReason("");
    setKind("percent");
  }

  function closeForm() {
    setOpen(false);
    resetForm();
  }

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    if (saving) {
      return;
    }
    const parsed = parseValue(kind, value);
    if (!name.trim()) {
      toast.error("Enter a name for the discount bracket");
      return;
    }
    if (parsed === null) {
      toast.error(
        kind === "percent"
          ? "Enter a percent greater than 0 and at most 100"
          : "Enter a rupee amount greater than 0",
      );
      return;
    }
    if (!reason.trim()) {
      toast.error("Enter a reason for the discount");
      return;
    }
    setSaving(true);
    try {
      await createBracket({
        name: name.trim(),
        kind,
        value: parsed,
        reason: reason.trim(),
      });
      toast.success("Discount bracket created");
      closeForm();
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setSaving(false);
    }
  }

  if (
    me === undefined ||
    (allowed && (brackets === undefined || sibling === undefined))
  ) {
    return <p className="text-sm text-muted-foreground">Loading discounts…</p>;
  }
  if (me === null) {
    return (
      <p className="text-sm text-destructive">
        Your account is not available. Sign in again.
      </p>
    );
  }
  if (!allowed || brackets === undefined) {
    return (
      <p className="text-sm text-muted-foreground">
        Discounts are available to the same people who can open Fees.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <div
        className="inline-flex rounded-lg bg-muted p-[3px]"
        role="tablist"
        aria-label="Discount type"
      >
        {(
          [
            ["general", "General"],
            ["sibling", "Sibling"],
          ] as const
        ).map(([item, label]) => {
          const active = mode === item;
          return (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={active}
              className={cn(
                "rounded-md px-3 py-1 text-sm font-medium transition-colors",
                active
                  ? "bg-background text-foreground shadow-sm"
                  : "text-foreground/60 hover:text-foreground",
              )}
              onClick={() => setMode(item)}
            >
              {label}
            </button>
          );
        })}
      </div>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Discount</h1>
          <p className="text-sm text-muted-foreground">
            {mode === "general"
              ? "A bracket is a named concession on the monthly academic fee. Assign a student to one bracket. That amount is taken off each month's academic fee. A rupee bracket cannot be higher than that student's monthly academic fee."
              : "Link brothers and sisters into one group. Search for a student, then tick the other enrolled students with the same father name who are actually siblings. Father name only narrows the list. When a group has exactly three enrolled students, the one with the lowest monthly academic fee gets 100% off that fee every month. If those fees tie, the lower admission number gets it. Any other group size gives no sibling discount. A general bracket still applies on its own."}
          </p>
        </div>
        {mode === "general" && canEdit ? (
          <Button
            type="button"
            className="shrink-0"
            onClick={() => setOpen(true)}
          >
            Add new bracket
          </Button>
        ) : null}
      </div>

      {mode === "general" && canEdit ? (
        <Dialog
          open={open}
          onOpenChange={(next) => {
            if (next) {
              setOpen(true);
              return;
            }
            if (saving) {
              return;
            }
            closeForm();
          }}
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>New bracket</DialogTitle>
              <DialogDescription>
                Percent of the monthly academic fee, or a fixed amount in
                rupees, plus the reason.
              </DialogDescription>
            </DialogHeader>
            <form className="space-y-4" onSubmit={(event) => void onCreate(event)}>
              <div className="space-y-2">
                <Label htmlFor="discount-name">Name</Label>
                <Input
                  id="discount-name"
                  value={name}
                  maxLength={60}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="discount-kind">Type</Label>
                <select
                  id="discount-kind"
                  className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
                  value={kind}
                  onChange={(event) => setKind(event.target.value as Kind)}
                >
                  <option value="percent">Percent of monthly fee</option>
                  <option value="amount">Rupee amount</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="discount-value">
                  {kind === "percent" ? "Percent" : "Amount (₹)"}
                </Label>
                <Input
                  id="discount-value"
                  inputMode="decimal"
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  placeholder={kind === "percent" ? "10" : "500.00"}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="discount-reason">Reason</Label>
                <Textarea
                  id="discount-reason"
                  value={reason}
                  maxLength={200}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Why this discount is given"
                />
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={closeForm}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving…" : "Create bracket"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : mode === "general" && me.staffRole === "observer" ? (
        <p className="text-sm text-muted-foreground">
          Read-only. Observers cannot change discount brackets.
        </p>
      ) : null}

      {mode === "sibling" && sibling ? (
        <SiblingPanel
          groups={sibling.groups}
          canEdit={canEdit}
          office={canViewSchoolAdmin(me)}
          observer={me.staffRole === "observer"}
        />
      ) : null}

      {mode === "general" && brackets.length === 0 ? (
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">
              {canEdit
                ? "No discount brackets yet."
                : "No discount bracket is assigned."}
            </p>
          </CardContent>
        </Card>
      ) : null}
      {mode === "general"
        ? brackets.map((bracket) => (
            <BracketCard
              key={bracket.id}
              bracket={bracket}
              canEdit={canEdit}
              appealMode={me?.role === "admin"}
            />
          ))
        : null}
    </div>
  );
}

function BracketCard({
  bracket,
  canEdit,
  appealMode,
}: {
  bracket: {
    id: Id<"discountBrackets">;
    name: string;
    kind: Kind;
    value: number;
    reason: string;
    students: Array<{
      studentId: Id<"students">;
      studentName: string;
      admissionNumber: string;
      classLabel: string;
      fatherName: string | null;
      assignedAt: number;
      pending?: boolean;
    }>;
  };
  canEdit: boolean;
  appealMode: boolean;
}) {
  const assign = useMutation(api.discounts.assign);
  const unassign = useMutation(api.discounts.unassign);
  const remove = useMutation(api.discounts.remove);
  const [term, setTerm] = useState("");
  const [busy, setBusy] = useState(false);
  const [showAllAssigned, setShowAllAssigned] = useState(false);
  const assignedByRecency = [...bracket.students].sort(
    (left, right) =>
      right.assignedAt - left.assignedAt ||
      left.studentName.localeCompare(right.studentName),
  );
  const hasMoreAssigned = assignedByRecency.length > VISIBLE_ASSIGNED;
  const visibleAssigned =
    showAllAssigned || !hasMoreAssigned
      ? assignedByRecency
      : assignedByRecency.slice(0, VISIBLE_ASSIGNED);
  const hits = useQuery(
    api.discounts.searchStudents,
    canEdit && term.trim().length >= 1 ? { term: term.trim() } : "skip",
  );

  async function onAssign(studentId: Id<"students">) {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await assign({ bracketId: bracket.id, studentId });
      toast.success(
        appealMode
          ? "Appeal sent to the super admin"
          : "Student assigned to this bracket",
      );
      setTerm("");
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onUnassign(studentId: Id<"students">) {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await unassign({ studentId });
      toast.success("Student removed from the bracket");
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onRemove() {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await remove({ bracketId: bracket.id });
      toast.success("Discount bracket deleted");
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{bracket.name}</CardTitle>
        <CardDescription>
          {bracketSummary(bracket.kind, bracket.value)}. {bracket.reason}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {canEdit ? (
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor={`assign-${bracket.id}`}>Assign a student</Label>
              <Input
                id={`assign-${bracket.id}`}
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                placeholder="Name or admission number"
              />
            </div>
            {term.trim().length >= 1 && hits === undefined ? (
              <p className="text-sm text-muted-foreground">Searching…</p>
            ) : null}
            {hits && hits.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No enrolled student matches that search.
              </p>
            ) : null}
            {hits && hits.length > 0 ? (
              <ul className="space-y-2">
                {hits.map((hit) => (
                  <li
                    key={hit.studentId}
                    className="flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <span className="min-w-0 flex-1 leading-5 break-words">
                      {hit.studentName}{" "}
                      <span className="text-muted-foreground">
                        {hit.admissionNumber} · {hit.classLabel} ·{" "}
                        {fatherLabel(hit.fatherName)} · monthly fee{" "}
                        {money(hit.monthlyAcademicFee)}
                        {hit.bracketName
                          ? ` · currently ${hit.bracketName}`
                          : ""}
                      </span>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      className="shrink-0"
                      disabled={busy || hit.pendingBracketId === bracket.id}
                      onClick={() => void onAssign(hit.studentId)}
                    >
                      {hit.pendingBracketId === bracket.id
                        ? "Pending"
                        : appealMode
                          ? "Appeal"
                          : hit.bracketName
                            ? "Move here"
                            : "Assign"}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {visibleAssigned.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No students are on this bracket.
          </p>
        ) : (
          <ul className="space-y-2">
            {visibleAssigned.map((student) => (
              <li
                key={student.studentId}
                className="flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <span className="min-w-0 flex-1 leading-5 break-words">
                  {student.studentName}{" "}
                  <span className="text-muted-foreground">
                    {student.admissionNumber} · {student.classLabel} ·{" "}
                    {fatherLabel(student.fatherName)}
                    {student.pending ? " · pending" : ""}
                  </span>
                </span>
                {canEdit && !student.pending ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    disabled={busy}
                    onClick={() => void onUnassign(student.studentId)}
                  >
                    Remove
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {hasMoreAssigned ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowAllAssigned((open) => !open)}
          >
            {showAllAssigned ? "Show less" : "Show more"}
          </Button>
        ) : null}

        {canEdit ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void onRemove()}
          >
            Delete bracket
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

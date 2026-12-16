"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { describeSiblingOutcome } from "@convex/lib/siblingDiscountRule";
import { toast } from "sonner";
import { mutationResult } from "@/lib/result";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type Groups = FunctionReturnType<typeof api.siblingDiscount.overview>["groups"];
type Group = Groups[number];
type Member = Group["members"][number];

function money(value: number) {
  return value.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  });
}

function outcomeFor(
  members: readonly {
    studentId: string;
    studentName: string;
    admissionNumber: string;
    monthlyAcademicFee: number;
    enrolled: boolean;
  }[],
) {
  return describeSiblingOutcome(
    members.map((member) => ({
      id: member.studentId,
      name: member.studentName,
      admissionNumber: member.admissionNumber,
      monthlyFee: member.monthlyAcademicFee,
      status: member.enrolled ? "enrolled" : "withdrawn",
    })),
  );
}

export function SiblingPanel({
  groups,
  canEdit,
  office,
  observer,
}: {
  groups: Groups;
  canEdit: boolean;
  office: boolean;
  observer: boolean;
}) {
  if (!office) {
    return <FamilyGroups groups={groups} />;
  }
  return (
    <OfficeGroups groups={groups} canEdit={canEdit} observer={observer} />
  );
}

function FamilyGroups({ groups }: { groups: Groups }) {
  if (groups.length === 0) {
    return (
      <Card>
        <CardContent className="pt-6">
          <p className="text-sm text-muted-foreground">
            No sibling group is saved for the students you can view.
          </p>
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <GroupCard key={group.groupId} group={group} canEdit={false} />
      ))}
    </div>
  );
}

function OfficeGroups({
  groups,
  canEdit,
  observer,
}: {
  groups: Groups;
  canEdit: boolean;
  observer: boolean;
}) {
  const [picked, setPicked] = useState<Id<"students"> | null>(null);
  return (
    <div className="space-y-6">
      {observer ? (
        <p className="text-sm text-muted-foreground">
          Read-only. Observers cannot change sibling groups.
        </p>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Sibling group</CardTitle>
          <CardDescription>
            Search by name or admission number. The list after that is every
            other enrolled student with the same father name. Tick the ones
            who are actually siblings, then save. Sharing a phone or a guardian
            account does not link them.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <StudentPick
            pickedId={picked}
            onPick={setPicked}
          />
          {picked ? (
            <GroupEditor
              key={picked}
              studentId={picked}
              canEdit={canEdit}
            />
          ) : null}
        </CardContent>
      </Card>
      <section className="space-y-2">
        <h2 className="text-sm font-medium">Saved groups</h2>
        {groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No sibling groups are saved yet.
          </p>
        ) : (
          groups.map((group) => (
            <GroupCard
              key={group.groupId}
              group={group}
              canEdit={canEdit}
              onOpen={setPicked}
            />
          ))
        )}
      </section>
    </div>
  );
}

function GroupCard({
  group,
  canEdit,
  onOpen,
}: {
  group: Group;
  canEdit: boolean;
  onOpen?: (studentId: Id<"students">) => void;
}) {
  const outcome = outcomeFor(group.members);
  const father = group.fatherName?.trim() || "Father name not recorded";
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{father}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul>
          {group.members.map((member) => (
            <MemberRow
              key={member.studentId}
              member={member}
              recipient={outcome.recipientId === member.studentId}
              tied={outcome.tiedForLowest}
              canEdit={canEdit}
              onOpen={onOpen}
            />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function MemberRow({
  member,
  recipient,
  tied,
  canEdit,
  onOpen,
}: {
  member: Member;
  recipient: boolean;
  tied: boolean;
  canEdit: boolean;
  onOpen?: (studentId: Id<"students">) => void;
}) {
  const remove = useMutation(api.siblingDiscount.removeMember);
  const [busy, setBusy] = useState(false);
  async function onRemove() {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await remove({ studentId: member.studentId });
      toast.success("Student removed from the sibling group");
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setBusy(false);
    }
  }
  const discount = !member.enrolled
    ? "Not enrolled"
    : recipient
      ? tied
        ? "100% off · lowest admission number"
        : "100% off"
      : "None";
  return (
    <li className="space-y-1.5 border-t py-2 first:border-t-0 first:pt-0 last:pb-0">
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
        <span className="font-medium">{member.studentName}</span>
        <span className="text-muted-foreground">{member.admissionNumber}</span>
        <span className="text-muted-foreground">{member.classLabel}</span>
        <span>{money(member.monthlyAcademicFee)}</span>
        <span>{discount}</span>
      </p>
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          {member.enrolled && onOpen ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpen(member.studentId)}
            >
              Change
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void onRemove()}
          >
            Remove
          </Button>
        </div>
      ) : null}
    </li>
  );
}

type PickHit = {
  studentId: Id<"students">;
  studentName: string;
  admissionNumber: string;
  classLabel: string;
};

function StudentPick({
  pickedId,
  onPick,
}: {
  pickedId: Id<"students"> | null;
  onPick: (studentId: Id<"students"> | null) => void;
}) {
  const [term, setTerm] = useState("");
  const hits = useQuery(
    api.siblingDiscount.searchStudents,
    !pickedId && term.trim().length >= 1 ? { term: term.trim() } : "skip",
  );
  return (
    <div className="space-y-2">
      <Label htmlFor="sibling-student-search">Student</Label>
      {pickedId ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onPick(null)}
          >
            Choose a different student
          </Button>
        </div>
      ) : (
        <Input
          id="sibling-student-search"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder="Name or admission number"
        />
      )}
      {!pickedId && term.trim().length >= 1 && hits === undefined ? (
        <p className="text-sm text-muted-foreground">Searching…</p>
      ) : null}
      {!pickedId && hits && hits.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No enrolled student matches that search.
        </p>
      ) : null}
      {!pickedId && hits && hits.length > 0 ? (
        <ul className="space-y-2">
          {hits.map((hit) => (
            <li key={hit.studentId}>
              <button
                type="button"
                className="text-left text-sm hover:underline"
                onClick={() => {
                  onPick(hit.studentId);
                  setTerm("");
                }}
              >
                <PickLabel hit={hit} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function PickLabel({
  hit,
}: {
  hit: PickHit & { fatherName?: string | null; monthlyAcademicFee?: number };
}) {
  return (
    <>
      {hit.studentName}{" "}
      <span className="text-muted-foreground">
        {hit.admissionNumber} · {hit.classLabel}
        {hit.fatherName ? ` · ${hit.fatherName}` : ""}
      </span>
    </>
  );
}

function GroupEditor({
  studentId,
  canEdit,
}: {
  studentId: Id<"students">;
  canEdit: boolean;
}) {
  const data = useQuery(api.siblingDiscount.candidates, { studentId });
  const save = useMutation(api.siblingDiscount.saveGroup);
  const [checked, setChecked] = useState<Id<"students">[]>([]);
  const [synced, setSynced] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectionKey = data
    ? [
        ...data.candidates
          .filter((row) => row.inThisGroup)
          .map((row) => row.studentId),
        ...data.extraMembers.map((row) => row.studentId),
      ]
        .sort()
        .join("|")
    : null;
  const syncKey = selectionKey === null ? null : `${studentId}:${selectionKey}`;
  if (data && syncKey && syncKey !== synced) {
    setSynced(syncKey);
    setChecked([
      ...data.candidates
        .filter((row) => row.inThisGroup)
        .map((row) => row.studentId),
      ...data.extraMembers.map((row) => row.studentId),
    ]);
  }

  if (data === undefined || syncKey !== synced) {
    return <p className="text-sm text-muted-foreground">Loading students…</p>;
  }

  const checkedSet = new Set(checked);
  const selected = [
    {
      studentId: data.studentId,
      studentName: data.studentName,
      admissionNumber: data.admissionNumber,
      monthlyAcademicFee: data.monthlyAcademicFee,
      enrolled: true,
    },
    ...data.candidates
      .filter((row) => checkedSet.has(row.studentId))
      .map((row) => ({
        studentId: row.studentId,
        studentName: row.studentName,
        admissionNumber: row.admissionNumber,
        monthlyAcademicFee: row.monthlyAcademicFee,
        enrolled: true,
      })),
    ...data.extraMembers
      .filter((row) => checkedSet.has(row.studentId))
      .map((row) => ({
        studentId: row.studentId,
        studentName: row.studentName,
        admissionNumber: row.admissionNumber,
        monthlyAcademicFee: row.monthlyAcademicFee,
        enrolled: row.enrolled,
      })),
  ];
  const outcome = outcomeFor(selected);
  const preview =
    checked.length === 0
      ? data.inGroup
        ? `${data.studentName} will be removed from the sibling group. The other students in that group stay linked.`
        : "Select the enrolled students with this father name who are actually siblings."
      : outcome.summary;

  function toggle(id: Id<"students">, on: boolean) {
    setChecked((current) => {
      const next = new Set(current);
      if (on) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return [...next];
    });
  }

  async function onSave() {
    if (saving) {
      return;
    }
    setSaving(true);
    try {
      await save({ studentId, siblingIds: checked });
      toast.success(
        checked.length === 0
          ? "Student removed from the sibling group"
          : "Sibling group saved",
      );
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setSaving(false);
    }
  }

  const saveLabel =
    checked.length === 0 && data.inGroup
      ? "Remove this student from the group"
      : "Save sibling group";

  return (
    <div className="space-y-4 border-t pt-4">
      <div>
        <p className="text-sm font-medium">
          {data.studentName}{" "}
          <span className="font-normal text-muted-foreground">
            {data.admissionNumber} · {data.classLabel} · monthly fee{" "}
            {money(data.monthlyAcademicFee)}
          </span>
        </p>
        <p className="text-sm text-muted-foreground">
          {data.fatherName
            ? `Father name: ${data.fatherName}`
            : "This student has no father name on file, so no one can be listed as a possible sibling."}
        </p>
      </div>
      {data.fatherName && data.candidates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No other enrolled student has the father name {data.fatherName}.
        </p>
      ) : null}
      {data.candidates.length > 0 ? (
        <ul className="space-y-3">
          {data.candidates.map((row) => (
            <li key={row.studentId} className="flex items-start gap-3">
              <Checkbox
                id={`sibling-${row.studentId}`}
                checked={checkedSet.has(row.studentId)}
                disabled={!canEdit || saving}
                onCheckedChange={(value) =>
                  toggle(row.studentId, value === true)
                }
              />
              <Label
                htmlFor={`sibling-${row.studentId}`}
                className="items-start text-sm leading-5 font-normal"
              >
                <span>
                  {row.studentName}{" "}
                  <span className="text-muted-foreground">
                    {row.admissionNumber} · {row.classLabel} · monthly fee{" "}
                    {money(row.monthlyAcademicFee)}
                    {row.inAnotherGroup
                      ? " · already in another sibling group"
                      : ""}
                  </span>
                </span>
              </Label>
            </li>
          ))}
        </ul>
      ) : null}
      {data.extraMembers.length > 0 ? (
        <div className="space-y-3">
          <p className="text-sm font-medium">Already in this group</p>
          <ul className="space-y-3">
            {data.extraMembers.map((row) => (
              <li key={row.studentId} className="flex items-start gap-3">
                <Checkbox
                  id={`sibling-extra-${row.studentId}`}
                  checked={checkedSet.has(row.studentId)}
                  disabled={!canEdit || saving}
                  onCheckedChange={(value) =>
                    toggle(row.studentId, value === true)
                  }
                />
                <Label
                  htmlFor={`sibling-extra-${row.studentId}`}
                  className="items-start text-sm leading-5 font-normal"
                >
                  <span>
                    {row.studentName}{" "}
                    <span className="text-muted-foreground">
                      {row.admissionNumber} · {row.classLabel} · monthly fee{" "}
                      {money(row.monthlyAcademicFee)}
                      {row.enrolled ? "" : " · not enrolled"}
                      {` · ${row.note}`}
                    </span>
                  </span>
                </Label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-sm">{preview}</p>
      {canEdit ? (
        <Button
          type="button"
          disabled={saving || (checked.length === 0 && !data.inGroup)}
          onClick={() => void onSave()}
        >
          {saving ? "Saving…" : saveLabel}
        </Button>
      ) : null}
    </div>
  );
}

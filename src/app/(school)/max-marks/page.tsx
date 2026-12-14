"use client";

import { Component, useMemo, useState, type ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const MARK_CAP = 1000;

type EnrichmentChoice = "yes" | "no" | "";
type TermId = "half_yearly" | "annual";
type SavedGroup = FunctionReturnType<typeof api.maxMarks.list>[number];
type TermNumbers = SavedGroup["subjects"][number]["halfYearly"];

type SubjectDraft = {
  written: string;
  periodic: string;
  enrichment: string;
  notebook: string;
};

type TermDrafts = Record<TermId, SubjectDraft>;

const TERM_NAME: Record<TermId, string> = {
  half_yearly: "half yearly",
  annual: "annual",
};

const TERM_HINT: Record<TermId, string> = {
  half_yearly: "Used for half yearly and periodic test 1.",
  annual: "Used for annuals and periodic test 2.",
};

function classLabel(classroom: { name: string; section: string }) {
  return `${classroom.name} ${classroom.section}`.trim();
}

function compareLabels(left: string, right: string) {
  return left.localeCompare(right, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

function formatMax(value: number) {
  return Number.isInteger(value) ? String(value) : String(value);
}

function parseMax(raw: string) {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0 || value > MARK_CAP) {
    return null;
  }
  return value;
}

function emptyDraft(): SubjectDraft {
  return { written: "", periodic: "", enrichment: "", notebook: "" };
}

function emptyTermDrafts(): TermDrafts {
  return { half_yearly: emptyDraft(), annual: emptyDraft() };
}

function draftFromNumbers(row: TermNumbers): SubjectDraft {
  return {
    written: formatMax(row.writtenMax),
    periodic: formatMax(row.periodicTestMax),
    enrichment:
      row.enrichmentMax === undefined ? "" : formatMax(row.enrichmentMax),
    notebook: row.notebookMax === undefined ? "" : formatMax(row.notebookMax),
  };
}

function readTerm(
  subjectName: string,
  term: TermId,
  draft: SubjectDraft,
  includeEnrichment: boolean,
) {
  const termName = TERM_NAME[term];
  const writtenMax = parseMax(draft.written);
  if (writtenMax === null) {
    return {
      ok: false as const,
      message: `${subjectName} ${termName} written max marks must be greater than 0 and at most ${MARK_CAP}`,
    };
  }
  const periodicTestMax = parseMax(draft.periodic);
  if (periodicTestMax === null) {
    return {
      ok: false as const,
      message: `${subjectName} ${termName} periodic test max marks must be greater than 0 and at most ${MARK_CAP}`,
    };
  }
  if (!includeEnrichment) {
    return {
      ok: true as const,
      value: { writtenMax, periodicTestMax },
    };
  }
  const enrichmentMax = parseMax(draft.enrichment);
  const notebookMax = parseMax(draft.notebook);
  if (enrichmentMax === null || notebookMax === null) {
    return {
      ok: false as const,
      message: `Enter ${termName} subject enrichment and notebook max marks for ${subjectName}`,
    };
  }
  return {
    ok: true as const,
    value: { writtenMax, periodicTestMax, enrichmentMax, notebookMax },
  };
}

function readBothTerms(
  subjects: Array<{ subjectId: Id<"subjects">; subjectName: string }>,
  drafts: Record<string, TermDrafts>,
  includeEnrichment: boolean,
  activeTerm: TermId,
) {
  const payload = [];
  const order: TermId[] =
    activeTerm === "half_yearly"
      ? ["half_yearly", "annual"]
      : ["annual", "half_yearly"];
  for (const subject of subjects) {
    const draft = drafts[subject.subjectId] ?? emptyTermDrafts();
    let halfYearly: ReturnType<typeof readTerm>["value"] | undefined;
    let annual: ReturnType<typeof readTerm>["value"] | undefined;
    for (const term of order) {
      const read = readTerm(
        subject.subjectName,
        term,
        draft[term],
        includeEnrichment,
      );
      if (!read.ok) {
        return read;
      }
      if (term === "half_yearly") {
        halfYearly = read.value;
      } else {
        annual = read.value;
      }
    }
    if (!halfYearly || !annual) {
      return {
        ok: false as const,
        message: `Enter half yearly and annual max marks for ${subject.subjectName}`,
      };
    }
    payload.push({
      subjectId: subject.subjectId,
      halfYearly,
      annual,
    });
  }
  return { ok: true as const, subjects: payload };
}

function TermToggle({
  term,
  onChange,
}: {
  term: TermId;
  onChange: (term: TermId) => void;
}) {
  return (
    <div className="space-y-2">
      <Label>Term</Label>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Exam term">
        <Button
          type="button"
          variant={term === "half_yearly" ? "default" : "outline"}
          aria-pressed={term === "half_yearly"}
          onClick={() => onChange("half_yearly")}
        >
          Half yearly
        </Button>
        <Button
          type="button"
          variant={term === "annual" ? "default" : "outline"}
          aria-pressed={term === "annual"}
          onClick={() => onChange("annual")}
        >
          Annual
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{TERM_HINT[term]}</p>
    </div>
  );
}

function SubjectMaxFields({
  subjectId,
  subjectName,
  draft,
  includeEnrichment,
  idPrefix,
  onChange,
}: {
  subjectId: string;
  subjectName: string;
  draft: SubjectDraft;
  includeEnrichment: boolean;
  idPrefix: string;
  onChange: (field: keyof SubjectDraft, value: string) => void;
}) {
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <p className="font-medium">{subjectName}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-${subjectId}-written`}>Written</Label>
          <Input
            id={`${idPrefix}-${subjectId}-written`}
            inputMode="decimal"
            value={draft.written}
            onChange={(event) => onChange("written", event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-${subjectId}-periodic`}>
            Periodic test
          </Label>
          <Input
            id={`${idPrefix}-${subjectId}-periodic`}
            inputMode="decimal"
            value={draft.periodic}
            onChange={(event) => onChange("periodic", event.target.value)}
          />
        </div>
        {includeEnrichment ? (
          <>
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-${subjectId}-enrichment`}>
                Subject enrichment
              </Label>
              <Input
                id={`${idPrefix}-${subjectId}-enrichment`}
                inputMode="decimal"
                value={draft.enrichment}
                onChange={(event) => onChange("enrichment", event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-${subjectId}-notebook`}>
                Notebook
              </Label>
              <Input
                id={`${idPrefix}-${subjectId}-notebook`}
                inputMode="decimal"
                value={draft.notebook}
                onChange={(event) => onChange("notebook", event.target.value)}
              />
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

class MaxMarksErrorBoundary extends Component<
  { children: ReactNode },
  { message: string | null }
> {
  state = { message: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { message: mutationResult(error).message };
  }

  render() {
    if (this.state.message) {
      return (
        <p className="text-sm text-destructive">
          Could not load max marks. {this.state.message}
        </p>
      );
    }
    return this.props.children;
  }
}

function MaxMarksScreen() {
  const me = useQuery(api.users.me);
  if (me === undefined) {
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  }
  if (me === null || (me.role !== "teacher" && me.role !== "super_admin")) {
    return (
      <p className="text-sm text-muted-foreground">
        Only staff can set max marks.
      </p>
    );
  }
  return <MaxMarksEditor canEdit={me.staffRole !== "observer"} />;
}

function MaxMarksEditor({ canEdit }: { canEdit: boolean }) {
  const classes = useQuery(api.catalog.listClasses);
  const groups = useQuery(api.maxMarks.list);
  const removeGroup = useMutation(api.maxMarks.remove);
  const [removingId, setRemovingId] = useState<Id<"maxMarkGroups"> | null>(
    null,
  );

  const sortedClasses = useMemo(() => {
    return [...(classes ?? [])].sort((left, right) =>
      compareLabels(classLabel(left), classLabel(right)),
    );
  }, [classes]);

  async function onDelete(groupId: Id<"maxMarkGroups">) {
    setRemovingId(groupId);
    try {
      await removeGroup({ groupId });
      toast.success("Group deleted");
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Max marks</h1>
        <p className="text-sm text-muted-foreground">
          Set half-yearly and annual written and periodic test maxima for a
          group of classes. Each subject can have its own maximum for each
          term. Subject enrichment and notebook are included only when that
          group uses them. A class can belong to one group.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Saved groups</CardTitle>
          <CardDescription>
            Each group is one class selection. Half yearly and annual each keep
            their own maxima for the subjects those classes are taught.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {groups === undefined ? (
            <p className="text-sm text-muted-foreground">Loading groups…</p>
          ) : groups.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No max marks groups yet.
            </p>
          ) : (
            groups.map((group) => (
              <SavedGroupCard
                key={group.groupId}
                group={group}
                canEdit={canEdit}
                removing={removingId === group.groupId}
                onDelete={() => void onDelete(group.groupId)}
              />
            ))
          )}
        </CardContent>
      </Card>

      {canEdit ? (
        <NewGroupForm
          classes={sortedClasses}
          classesLoading={classes === undefined}
          groups={groups}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Observers can view max marks but cannot save them.
        </p>
      )}
    </div>
  );
}

function SavedGroupCard({
  group,
  canEdit,
  removing,
  onDelete,
}: {
  group: SavedGroup;
  canEdit: boolean;
  removing: boolean;
  onDelete: () => void;
}) {
  const updateGroup = useMutation(api.maxMarks.update);
  const [term, setTerm] = useState<TermId>("half_yearly");
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, TermDrafts>>({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const classIds = group.classes.map((classroom) => classroom.classId);
  const taught = useQuery(
    api.maxMarks.subjectsForClasses,
    editing && classIds.length > 0 ? { classIds } : "skip",
  );

  function beginEdit() {
    const next: Record<string, TermDrafts> = {};
    for (const subject of group.subjects) {
      next[subject.subjectId] = {
        half_yearly: draftFromNumbers(subject.halfYearly),
        annual: draftFromNumbers(subject.annual),
      };
    }
    setDrafts(next);
    setFormError("");
    setEditing(true);
  }

  function updateDraft(
    subjectId: string,
    field: keyof SubjectDraft,
    value: string,
  ) {
    setDrafts((current) => {
      const existing = current[subjectId] ?? emptyTermDrafts();
      return {
        ...current,
        [subjectId]: {
          ...existing,
          [term]: {
            ...existing[term],
            [field]: value,
          },
        },
      };
    });
  }

  async function onSave() {
    setFormError("");
    if (taught === undefined) {
      setFormError("Subjects are still loading");
      return;
    }
    if (taught.length === 0) {
      setFormError("No subjects are on the timetable for the selected classes");
      return;
    }
    const read = readBothTerms(
      taught,
      drafts,
      group.includesEnrichmentAndNotebook,
      term,
    );
    if (!read.ok) {
      setFormError(read.message);
      return;
    }
    setSaving(true);
    try {
      await updateGroup({ groupId: group.groupId, subjects: read.subjects });
      setEditing(false);
      toast.success("Max marks saved");
    } catch (error) {
      const message = mutationResult(error).message;
      setFormError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium">
            {group.classes.map((classroom) => classroom.classLabel).join(", ")}
          </p>
          <p className="text-sm text-muted-foreground">
            {group.includesEnrichmentAndNotebook
              ? "Includes subject enrichment and notebook"
              : "Subject enrichment and notebook stay at the usual maximum of 5"}
          </p>
        </div>
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            {editing ? null : (
              <Button type="button" variant="outline" onClick={beginEdit}>
                Edit maxima
              </Button>
            )}
            <Button
              type="button"
              variant="destructive"
              disabled={removing}
              onClick={onDelete}
            >
              Delete group
            </Button>
          </div>
        ) : null}
      </div>
      <TermToggle term={term} onChange={setTerm} />
      {group.subjects.length === 0 && !editing ? (
        <p className="text-sm text-muted-foreground">
          This group has no subjects.
        </p>
      ) : editing ? (
        taught === undefined ? (
          <p className="text-sm text-muted-foreground">Loading subjects…</p>
        ) : taught.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No subjects are on the timetable for the selected classes.
          </p>
        ) : (
          <div className="space-y-3">
            {taught.map((subject) => {
              const draft = drafts[subject.subjectId]?.[term] ?? emptyDraft();
              return (
                <SubjectMaxFields
                  key={subject.subjectId}
                  subjectId={subject.subjectId}
                  subjectName={subject.subjectName}
                  draft={draft}
                  includeEnrichment={group.includesEnrichmentAndNotebook}
                  idPrefix={`${group.groupId}-${term}`}
                  onChange={(field, value) =>
                    updateDraft(subject.subjectId, field, value)
                  }
                />
              );
            })}
          </div>
        )
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Subject</TableHead>
              <TableHead>Written</TableHead>
              <TableHead>Periodic test</TableHead>
              {group.includesEnrichmentAndNotebook ? (
                <>
                  <TableHead>Subject enrichment</TableHead>
                  <TableHead>Notebook</TableHead>
                </>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {group.subjects.map((subject) => {
              const selected =
                term === "half_yearly" ? subject.halfYearly : subject.annual;
              return (
                <TableRow key={subject.subjectId}>
                  <TableCell>{subject.subjectName}</TableCell>
                  <TableCell>{formatMax(selected.writtenMax)}</TableCell>
                  <TableCell>{formatMax(selected.periodicTestMax)}</TableCell>
                  {group.includesEnrichmentAndNotebook ? (
                    <>
                      <TableCell>
                        {selected.enrichmentMax === undefined
                          ? "—"
                          : formatMax(selected.enrichmentMax)}
                      </TableCell>
                      <TableCell>
                        {selected.notebookMax === undefined
                          ? "—"
                          : formatMax(selected.notebookMax)}
                      </TableCell>
                    </>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {formError ? (
        <p className="text-sm text-destructive">{formError}</p>
      ) : null}
      {editing ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={saving || taught === undefined}
            onClick={() => void onSave()}
          >
            Save changes
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => {
              setEditing(false);
              setFormError("");
            }}
          >
            Cancel
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function NewGroupForm({
  classes,
  classesLoading,
  groups,
}: {
  classes: Array<{ _id: Id<"classes">; name: string; section: string }>;
  classesLoading: boolean;
  groups:
    | Array<{
        classes: Array<{ classId: Id<"classes">; classLabel: string }>;
      }>
    | undefined;
}) {
  const createGroup = useMutation(api.maxMarks.create);
  const [selected, setSelected] = useState<Id<"classes">[]>([]);
  const [choice, setChoice] = useState<EnrichmentChoice>("");
  const [term, setTerm] = useState<TermId>("half_yearly");
  const [drafts, setDrafts] = useState<Record<string, TermDrafts>>({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const subjects = useQuery(
    api.maxMarks.subjectsForClasses,
    selected.length > 0 ? { classIds: selected } : "skip",
  );

  function toggleClass(classId: Id<"classes">, on: boolean) {
    setFormError("");
    setSelected((current) =>
      on ? [...current, classId] : current.filter((id) => id !== classId),
    );
  }

  function updateDraft(
    subjectId: string,
    field: keyof SubjectDraft,
    value: string,
  ) {
    setDrafts((current) => {
      const existing = current[subjectId] ?? emptyTermDrafts();
      return {
        ...current,
        [subjectId]: {
          ...existing,
          [term]: {
            ...existing[term],
            [field]: value,
          },
        },
      };
    });
  }

  function membershipNote(classId: Id<"classes">) {
    const group = groups?.find((item) =>
      item.classes.some((classroom) => classroom.classId === classId),
    );
    if (!group) {
      return null;
    }
    const labels = group.classes.map((classroom) => classroom.classLabel);
    return `Already in the group for ${labels.join(", ")}`;
  }

  async function onSave() {
    setFormError("");
    if (selected.length === 0) {
      setFormError("Select at least one class");
      return;
    }
    if (choice !== "yes" && choice !== "no") {
      setFormError(
        "Choose whether these classes have subject enrichment and notebook",
      );
      return;
    }
    if (subjects === undefined) {
      setFormError("Subjects are still loading");
      return;
    }
    if (subjects.length === 0) {
      setFormError("No subjects are on the timetable for the selected classes");
      return;
    }
    const taken = selected.flatMap((classId) => {
      const note = membershipNote(classId);
      const classroom = classes.find((item) => item._id === classId);
      return note && classroom ? [`${classLabel(classroom)}: ${note}`] : [];
    });
    if (taken.length > 0) {
      setFormError(taken.join(". "));
      return;
    }
    const read = readBothTerms(
      subjects,
      drafts,
      choice === "yes",
      term,
    );
    if (!read.ok) {
      setFormError(read.message);
      return;
    }
    setSaving(true);
    try {
      await createGroup({
        classIds: selected,
        includesEnrichmentAndNotebook: choice === "yes",
        subjects: read.subjects,
      });
      setSelected([]);
      setChoice("");
      setTerm("half_yearly");
      setDrafts({});
      toast.success("Max marks saved");
    } catch (error) {
      const message = mutationResult(error).message;
      setFormError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>New group</CardTitle>
        <CardDescription>
          Pick the classes that share these maxima, then enter half-yearly and
          annual maxima for each subject they are taught. Switching terms keeps
          the other set.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-2">
          <Label>Classes</Label>
          {classesLoading ? (
            <p className="text-sm text-muted-foreground">Loading classes…</p>
          ) : classes.length === 0 ? (
            <p className="text-sm text-muted-foreground">No classes yet.</p>
          ) : (
            <div className="grid max-h-64 gap-1 overflow-y-auto rounded-lg border p-2 sm:grid-cols-2">
              {classes.map((classroom) => {
                const checked = selected.includes(classroom._id);
                const note = membershipNote(classroom._id);
                return (
                  <label
                    key={classroom._id}
                    className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 hover:bg-muted"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(value) =>
                        toggleClass(classroom._id, value === true)
                      }
                    />
                    <span className="text-sm">
                      {classLabel(classroom)}
                      {note ? (
                        <span className="block text-muted-foreground">
                          {note}
                        </span>
                      ) : null}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <TermToggle term={term} onChange={setTerm} />

        <div className="space-y-2">
          <Label>Subject enrichment and notebook</Label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={choice === "yes" ? "default" : "outline"}
              aria-pressed={choice === "yes"}
              onClick={() => setChoice("yes")}
            >
              These classes have them
            </Button>
            <Button
              type="button"
              variant={choice === "no" ? "default" : "outline"}
              aria-pressed={choice === "no"}
              onClick={() => setChoice("no")}
            >
              These classes do not
            </Button>
          </div>
        </div>

        {selected.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Select classes to list their subjects.
          </p>
        ) : subjects === undefined ? (
          <p className="text-sm text-muted-foreground">Loading subjects…</p>
        ) : subjects.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No subjects are on the timetable for the selected classes.
          </p>
        ) : choice === "" ? (
          <p className="text-sm text-muted-foreground">
            Choose whether these classes have subject enrichment and notebook.
          </p>
        ) : (
          <div className="space-y-3">
            {subjects.map((subject) => {
              const draft =
                drafts[subject.subjectId]?.[term] ?? emptyDraft();
              return (
                <SubjectMaxFields
                  key={subject.subjectId}
                  subjectId={subject.subjectId}
                  subjectName={subject.subjectName}
                  draft={draft}
                  includeEnrichment={choice === "yes"}
                  idPrefix={`new-${term}`}
                  onChange={(field, value) =>
                    updateDraft(subject.subjectId, field, value)
                  }
                />
              );
            })}
          </div>
        )}

        {formError ? (
          <p className="text-sm text-destructive">{formError}</p>
        ) : null}

        <Button
          type="button"
          disabled={saving || groups === undefined}
          onClick={() => void onSave()}
        >
          Save group
        </Button>
      </CardContent>
    </Card>
  );
}

export default function MaxMarksPage() {
  return (
    <MaxMarksErrorBoundary>
      <MaxMarksScreen />
    </MaxMarksErrorBoundary>
  );
}

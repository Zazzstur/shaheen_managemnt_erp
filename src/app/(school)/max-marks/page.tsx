"use client";

import { Component, useMemo, useState, type ReactNode } from "react";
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

type SubjectDraft = {
  written: string;
  periodic: string;
  enrichment: string;
  notebook: string;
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
          Set written and periodic test maxima for a group of classes. Each
          subject can have its own maximum. Subject enrichment and notebook are
          included only when that group uses them. A class can belong to one
          group.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Saved groups</CardTitle>
          <CardDescription>
            Each group is one class selection and the maxima for the subjects
            those classes are taught.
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
              <div
                key={group.groupId}
                className="space-y-3 rounded-lg border p-4"
              >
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
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={removingId === group.groupId}
                      onClick={() => void onDelete(group.groupId)}
                    >
                      Delete group
                    </Button>
                  ) : null}
                </div>
                {group.subjects.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    This group has no subjects.
                  </p>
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
                      {group.subjects.map((subject) => (
                        <TableRow key={subject.subjectId}>
                          <TableCell>{subject.subjectName}</TableCell>
                          <TableCell>{formatMax(subject.writtenMax)}</TableCell>
                          <TableCell>
                            {formatMax(subject.periodicTestMax)}
                          </TableCell>
                          {group.includesEnrichmentAndNotebook ? (
                            <>
                              <TableCell>
                                {subject.enrichmentMax === undefined
                                  ? "—"
                                  : formatMax(subject.enrichmentMax)}
                              </TableCell>
                              <TableCell>
                                {subject.notebookMax === undefined
                                  ? "—"
                                  : formatMax(subject.notebookMax)}
                              </TableCell>
                            </>
                          ) : null}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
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
  const [drafts, setDrafts] = useState<Record<string, SubjectDraft>>({});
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
    setDrafts((current) => ({
      ...current,
      [subjectId]: {
        ...(current[subjectId] ?? emptyDraft()),
        [field]: value,
      },
    }));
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
    const payload = [];
    for (const subject of subjects) {
      const draft = drafts[subject.subjectId] ?? emptyDraft();
      const writtenMax = parseMax(draft.written);
      const periodicTestMax = parseMax(draft.periodic);
      if (writtenMax === null) {
        setFormError(
          `${subject.subjectName} written max marks must be greater than 0 and at most ${MARK_CAP}`,
        );
        return;
      }
      if (periodicTestMax === null) {
        setFormError(
          `${subject.subjectName} periodic test max marks must be greater than 0 and at most ${MARK_CAP}`,
        );
        return;
      }
      if (choice === "yes") {
        const enrichmentMax = parseMax(draft.enrichment);
        const notebookMax = parseMax(draft.notebook);
        if (enrichmentMax === null || notebookMax === null) {
          setFormError(
            `Enter subject enrichment and notebook max marks for ${subject.subjectName}`,
          );
          return;
        }
        payload.push({
          subjectId: subject.subjectId,
          writtenMax,
          periodicTestMax,
          enrichmentMax,
          notebookMax,
        });
      } else {
        payload.push({
          subjectId: subject.subjectId,
          writtenMax,
          periodicTestMax,
        });
      }
    }
    setSaving(true);
    try {
      await createGroup({
        classIds: selected,
        includesEnrichmentAndNotebook: choice === "yes",
        subjects: payload,
      });
      setSelected([]);
      setChoice("");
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
          Pick the classes that share these maxima, then enter a maximum for
          each subject they are taught.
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
              const draft = drafts[subject.subjectId] ?? emptyDraft();
              return (
                <div key={subject.subjectId} className="space-y-2 rounded-lg border p-3">
                  <p className="font-medium">{subject.subjectName}</p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-1">
                      <Label htmlFor={`${subject.subjectId}-written`}>
                        Written
                      </Label>
                      <Input
                        id={`${subject.subjectId}-written`}
                        inputMode="decimal"
                        value={draft.written}
                        onChange={(event) =>
                          updateDraft(
                            subject.subjectId,
                            "written",
                            event.target.value,
                          )
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`${subject.subjectId}-periodic`}>
                        Periodic test
                      </Label>
                      <Input
                        id={`${subject.subjectId}-periodic`}
                        inputMode="decimal"
                        value={draft.periodic}
                        onChange={(event) =>
                          updateDraft(
                            subject.subjectId,
                            "periodic",
                            event.target.value,
                          )
                        }
                      />
                    </div>
                    {choice === "yes" ? (
                      <>
                        <div className="space-y-1">
                          <Label htmlFor={`${subject.subjectId}-enrichment`}>
                            Subject enrichment
                          </Label>
                          <Input
                            id={`${subject.subjectId}-enrichment`}
                            inputMode="decimal"
                            value={draft.enrichment}
                            onChange={(event) =>
                              updateDraft(
                                subject.subjectId,
                                "enrichment",
                                event.target.value,
                              )
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`${subject.subjectId}-notebook`}>
                            Notebook
                          </Label>
                          <Input
                            id={`${subject.subjectId}-notebook`}
                            inputMode="decimal"
                            value={draft.notebook}
                            onChange={(event) =>
                              updateDraft(
                                subject.subjectId,
                                "notebook",
                                event.target.value,
                              )
                            }
                          />
                        </div>
                      </>
                    ) : null}
                  </div>
                </div>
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

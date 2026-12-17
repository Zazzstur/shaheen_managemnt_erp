"use client";

import { useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { toast } from "sonner";
import { mutationResult } from "@/lib/result";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const PAGE_SIZE = 25;
const appealTypes = {
  discount: "Discount",
  salary: "Salary",
  removal: "Removal",
};
const statuses = {
  pending: "Pending",
  accepted: "Accepted",
  rejected: "Rejected",
};

function formatWhen(createdAt: number) {
  return new Date(createdAt).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function AppealsPage() {
  const me = useQuery(api.users.me);
  const canView =
    me?.role === "super_admin" &&
    me.staffRole !== "observer" &&
    me.staffRole !== "data_entry";
  const [section, setSection] = useState<"active" | "history">("active");
  const active = section === "active";
  const { results: appeals, status, loadMore } = usePaginatedQuery(
    api.appeals.list,
    canView ? { section } : "skip",
    { initialNumItems: PAGE_SIZE },
  );
  const acceptAppeal = useMutation(api.appeals.accept);
  const acceptAllAppeals = useMutation(api.appeals.acceptAll);
  const rejectAppeal = useMutation(api.appeals.reject);
  const [deciding, setDeciding] = useState<{
    id: Id<"appeals">;
    decision: "accept" | "reject";
  } | null>(null);
  const [acceptingAll, setAcceptingAll] = useState(false);
  const busy = deciding !== null || acceptingAll;

  async function onAcceptAll() {
    if (!active || busy) {
      return;
    }
    setAcceptingAll(true);
    try {
      const accepted = await acceptAllAppeals({});
      toast.success(
        accepted === 1 ? "1 appeal accepted." : `${accepted} appeals accepted.`,
      );
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setAcceptingAll(false);
    }
  }

  async function onDecide(appealId: Id<"appeals">, decision: "accept" | "reject") {
    if (!active || busy) {
      return;
    }
    setDeciding({ id: appealId, decision });
    try {
      if (decision === "accept") {
        await acceptAppeal({ appealId });
        toast.success("Appeal accepted.");
      } else {
        await rejectAppeal({ appealId });
        toast.success("Appeal rejected.");
      }
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setDeciding(null);
    }
  }

  if (me === undefined) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading appeals…
      </p>
    );
  }
  if (me === null) {
    return (
      <p className="text-sm text-destructive">
        Your account is not available. Sign in again.
      </p>
    );
  }
  if (!canView) {
    return (
      <p className="text-sm text-muted-foreground">
        Only a super admin can open appeals.
      </p>
    );
  }

  const content = (
    <div className="@container space-y-4">
      {status === "LoadingFirstPage" ? (
        <p role="status" className="text-muted-foreground">
          {active ? "Loading appeals…" : "Loading appeal history…"}
        </p>
      ) : appeals.length === 0 ? (
        <p role="status" className="text-muted-foreground">
          {active ? "No pending appeals." : "No past appeals yet."}
        </p>
      ) : (
        <Table className="table-fixed">
          <TableHeader className="@max-2xl:sr-only">
            <TableRow>
              <TableHead className="w-32">When</TableHead>
              <TableHead className="w-24">Type</TableHead>
              <TableHead>Appeal</TableHead>
              <TableHead className="w-1/5">From</TableHead>
              <TableHead className={active ? "w-44" : "w-28"}>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {appeals.map((appeal) => (
              <TableRow
                key={appeal.id}
                className="@max-2xl:grid @max-2xl:gap-1 @max-2xl:py-3 @max-2xl:*:p-0"
              >
                <TableCell className="whitespace-normal text-muted-foreground">
                  {formatWhen(appeal.createdAt)}
                </TableCell>
                <TableCell>{appealTypes[appeal.kind]}</TableCell>
                <TableCell className="font-medium whitespace-normal wrap-anywhere">
                  {appeal.summary}
                </TableCell>
                <TableCell className="whitespace-normal wrap-anywhere">
                  <span className="@2xl:hidden">From: </span>
                  {appeal.raisedByName}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={appeal.status === "rejected" ? "destructive" : "secondary"}
                  >
                    {appeal.status ? statuses[appeal.status] : "Recorded"}
                  </Badge>
                  {active && appeal.canAccept && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => void onDecide(appeal.id, "accept")}
                      >
                        {deciding?.id === appeal.id && deciding.decision === "accept"
                          ? "Accepting…"
                          : "Accept"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={() => void onDecide(appeal.id, "reject")}
                      >
                        {deciding?.id === appeal.id && deciding.decision === "reject"
                          ? "Rejecting…"
                          : "Reject"}
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {(status === "CanLoadMore" || status === "LoadingMore") && (
        <Button
          type="button"
          variant="outline"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(PAGE_SIZE)}
        >
          {status === "LoadingMore" ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Appeals</h1>
        <p className="text-sm text-muted-foreground">
          {active
            ? "Review pending discount, salary, and removal appeals."
            : "View accepted, rejected, and previously recorded appeals."}
        </p>
      </div>
      <Tabs
        value={section}
        onValueChange={(value) => setSection(value === "history" ? "history" : "active")}
        className="gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList aria-label="Appeal sections">
            <TabsTrigger value="active" className="px-4">Appeals</TabsTrigger>
            <TabsTrigger value="history" className="px-4">History</TabsTrigger>
          </TabsList>
          {active && (
            <Button
              type="button"
              disabled={busy || !appeals.some((appeal) => appeal.canAccept)}
              onClick={() => void onAcceptAll()}
            >
              {acceptingAll ? "Accepting…" : "Accept all"}
            </Button>
          )}
        </div>
        <TabsContent value="active">{active && content}</TabsContent>
        <TabsContent value="history">{!active && content}</TabsContent>
      </Tabs>
    </div>
  );
}

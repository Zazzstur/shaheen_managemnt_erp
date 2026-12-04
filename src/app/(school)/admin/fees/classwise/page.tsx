"use client";

import { Component, useState, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { feeYearLabel, feeYearStartYear } from "@convex/lib/feeLedger";
import { canViewSchoolAdmin } from "@/lib/access";
import { mutationResult } from "@/lib/result";
import { TintedName } from "@/components/tinted-name";
import { Button } from "@/components/ui/button";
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
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function money(value: number) {
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function feeYearHeading(iso: string) {
  const start = feeYearStartYear(iso);
  return `${feeYearLabel(start)} (1 April ${start} – 31 March ${start + 1})`;
}

class ClasswiseErrorBoundary extends Component<
  { resetKey: string; children: ReactNode },
  { message: string | null; resetKey: string }
> {
  state = { message: null as string | null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: unknown) {
    return { message: mutationResult(error).message };
  }

  static getDerivedStateFromProps(
    props: { resetKey: string },
    state: { resetKey: string; message: string | null },
  ) {
    if (props.resetKey !== state.resetKey) {
      return { message: null, resetKey: props.resetKey };
    }
    return null;
  }

  render() {
    if (this.state.message) {
      return (
        <div className="space-y-3">
          <p className="text-sm text-destructive">
            Could not load classwise dues. {this.state.message}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => this.setState({ message: null })}
          >
            Try again
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

function ClasswiseDues({ asOf }: { asOf: string }) {
  const me = useQuery(api.users.me);
  const isViewer = me ? canViewSchoolAdmin(me) : false;
  const report = useQuery(
    api.fees.classwiseDues,
    isViewer ? { asOf } : "skip",
  );

  if (me === undefined) {
    return <p className="text-sm text-muted-foreground">Loading classwise dues…</p>;
  }

  if (!isViewer) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">Classwise dues</h1>
        <p className="text-sm text-muted-foreground">
          Class balances are available on the office fees screen.
        </p>
        <Button variant="outline" render={<Link href="/admin/fees" />}>
          Back to fees
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Classwise dues</h1>
          <p className="text-sm text-muted-foreground">
            Fee year {feeYearHeading(asOf)}. Outstanding academic and transport
            balances through today, using the same total as Fees.
          </p>
        </div>
        <Button variant="outline" render={<Link href="/admin/fees" />}>
          Back to fees
        </Button>
      </div>

      {report === undefined ? (
        <p className="text-sm text-muted-foreground">Loading classwise dues…</p>
      ) : report.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No enrolled students to group by class.
        </p>
      ) : (
        <Card>
          <CardHeader>
            <CardDescription>Total due</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {money(report.totalDue)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Class</TableHead>
                  <TableHead className="text-right">Academic</TableHead>
                  <TableHead className="text-right">Transport</TableHead>
                  <TableHead className="text-right">Due</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.rows.map((row) => (
                  <TableRow key={row.classId}>
                    <TableCell>
                      <TintedName name={row.classLabel} color={row.classColor} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {money(row.academicDue)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {money(row.transportDue)}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {money(row.due)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {money(report.totalAcademicDue)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {money(report.totalTransportDue)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {money(report.totalDue)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function ClasswiseDuesPage() {
  const [asOf] = useState(todayIso);
  return (
    <ClasswiseErrorBoundary resetKey={asOf}>
      <ClasswiseDues asOf={asOf} />
    </ClasswiseErrorBoundary>
  );
}

"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { toast } from "sonner";
import { canViewSchoolAdmin, isSchoolAdmin } from "@/lib/access";
import { mutationResult } from "@/lib/result";
import { Badge } from "@/components/ui/badge";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function money(value: number) {
  return value.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  });
}

function formatDay(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}

const MAX_LITERS = 2_000;
const MAX_PRICE = 500_000;

function parseNumber(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function decimalDraft(value: string, places: number) {
  const negative = value.trim().startsWith("-");
  const cleaned = value.replace(/[^\d.]/g, "");
  const dot = cleaned.indexOf(".");
  const draft =
    dot === -1
      ? cleaned
      : `${cleaned.slice(0, dot)}.${cleaned
          .slice(dot + 1)
          .replace(/\./g, "")
          .slice(0, places)}`;
  return negative ? `-${draft}` : draft;
}

function parseBoundedDecimal(value: string, places: number, max: number) {
  const trimmed = value.trim();
  if (!new RegExp(`^\\d+(\\.\\d{1,${places}})?$`).test(trimmed)) {
    return null;
  }
  const amount = Number(trimmed);
  if (!Number.isFinite(amount) || amount <= 0 || amount > max) {
    return null;
  }
  const factor = 10 ** places;
  return Math.round(amount * factor) / factor;
}

function parseLiters(value: string) {
  return parseBoundedDecimal(value, 3, MAX_LITERS);
}

function parsePrice(value: string) {
  return parseBoundedDecimal(value, 2, MAX_PRICE);
}

function invalidFuelMessage(litersRaw: string, litersValue: number | null, priceRaw: string, priceValue: number | null) {
  if (litersValue === null && litersRaw.trim()) {
    return "Enter litres greater than 0, up to 2,000, with at most 3 decimal places";
  }
  if (priceValue === null && priceRaw.trim()) {
    return "Enter a price greater than 0, up to 5,00,000, with at most 2 decimal places";
  }
  return "Enter the odometer, litres, and price";
}

function formatMileage(value: number | null) {
  return value === null ? "—" : `${value.toFixed(2)} km/L`;
}

function previewMileage(
  bus: {
    startingOdometer: number;
    readings: { fillId: string; odometer: number }[];
  },
  fillId: string,
  odometer: number,
  liters: number,
) {
  const earlier = bus.readings.filter(
    (row) => row.fillId !== fillId && row.odometer < odometer,
  );
  const previous =
    earlier.length > 0
      ? Math.max(...earlier.map((row) => row.odometer))
      : bus.startingOdometer;
  const distance = Math.round((odometer - previous) * 10) / 10;
  if (distance <= 0 || liters <= 0) {
    return null;
  }
  return Math.round((distance / liters) * 100) / 100;
}

type OriginalFill = {
  busName: string;
  busNumber: string;
  date: string;
  odometer: number;
  liters: number;
  price: number;
  mileage: number | null;
};

export default function FuelPage() {
  const me = useQuery(api.users.me);
  const [month, setMonth] = useState(() => todayIso().slice(0, 7));
  const allowed = me ? canViewSchoolAdmin(me) : false;
  const canEdit = me ? isSchoolAdmin(me) : false;
  const overview = useQuery(
    api.fuel.overview,
    allowed ? { month } : "skip",
  );
  const addBus = useMutation(api.fuel.addBus);
  const recordFuel = useMutation(api.fuel.recordFuel);
  const updateFuel = useMutation(api.fuel.updateFuel);

  const [busName, setBusName] = useState("");
  const [busNumber, setBusNumber] = useState("");
  const [busOdometer, setBusOdometer] = useState("");
  const [addingBus, setAddingBus] = useState(false);

  const [busId, setBusId] = useState("");
  const [date, setDate] = useState(todayIso);
  const [odometer, setOdometer] = useState("");
  const [liters, setLiters] = useState("");
  const [price, setPrice] = useState("");
  const [savingFuel, setSavingFuel] = useState(false);
  const [editing, setEditing] = useState<{
    fillId: Id<"fuelPurchases">;
    busId: string;
    date: string;
    odometer: string;
    liters: string;
    price: string;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [originalFill, setOriginalFill] = useState<OriginalFill | null>(null);

  const editMileage = useMemo(() => {
    if (!editing) {
      return null;
    }
    const bus = (overview?.buses ?? []).find((row) => row.busId === editing.busId);
    const reading = parseNumber(editing.odometer);
    const fuel = parseNumber(editing.liters);
    if (!bus || !Number.isFinite(reading) || !Number.isFinite(fuel)) {
      return null;
    }
    return previewMileage(bus, editing.fillId, reading, fuel);
  }, [editing, overview?.buses]);

  const busItems = useMemo(() => {
    const items: Record<string, string> = {};
    for (const bus of overview?.buses ?? []) {
      items[bus.busId] = `${bus.name} · ${bus.number}`;
    }
    return items;
  }, [overview?.buses]);

  const chart = useMemo(() => {
    const rows = (overview?.buses ?? []).filter((bus) => bus.monthExpense > 0);
    const max = rows.reduce((highest, bus) => Math.max(highest, bus.monthExpense), 0);
    return { rows, max };
  }, [overview?.buses]);

  async function onAddBus() {
    const reading = parseNumber(busOdometer);
    if (!busName.trim() || !busNumber.trim() || !Number.isFinite(reading)) {
      toast.error("Enter the bus name, number, and odometer reading");
      return;
    }
    setAddingBus(true);
    try {
      await addBus({
        name: busName,
        number: busNumber,
        odometer: reading,
      });
      toast.success("Bus added");
      setBusName("");
      setBusNumber("");
      setBusOdometer("");
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setAddingBus(false);
    }
  }

  async function onRecordFuel() {
    const reading = parseNumber(odometer);
    const fuel = parseLiters(liters);
    const amount = parsePrice(price);
    if (!busId) {
      toast.error("Select a bus");
      return;
    }
    if (!date || !Number.isFinite(reading) || fuel === null || amount === null) {
      toast.error(invalidFuelMessage(liters, fuel, price, amount));
      return;
    }
    setSavingFuel(true);
    try {
      await recordFuel({
        busId: busId as Id<"buses">,
        date,
        odometer: reading,
        liters: fuel,
        price: amount,
      });
      toast.success("Fuel recorded");
      setOdometer("");
      setLiters("");
      setPrice("");
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setSavingFuel(false);
    }
  }

  async function onSaveEdit() {
    if (!editing) {
      return;
    }
    const reading = parseNumber(editing.odometer);
    const fuel = parseLiters(editing.liters);
    const amount = parsePrice(editing.price);
    if (!editing.busId) {
      toast.error("Select a bus");
      return;
    }
    if (
      !editing.date ||
      !Number.isFinite(reading) ||
      fuel === null ||
      amount === null
    ) {
      toast.error(
        invalidFuelMessage(editing.liters, fuel, editing.price, amount),
      );
      return;
    }
    setSavingEdit(true);
    try {
      await updateFuel({
        fillId: editing.fillId,
        busId: editing.busId as Id<"buses">,
        date: editing.date,
        odometer: reading,
        liters: fuel,
        price: amount,
      });
      toast.success("Fuel updated");
      setEditing(null);
    } catch (error) {
      toast.error(mutationResult(error).message);
    } finally {
      setSavingEdit(false);
    }
  }

  if (me === undefined || (allowed && overview === undefined)) {
    return <p className="text-sm text-muted-foreground">Loading fuel records…</p>;
  }
  if (me === null) {
    return (
      <p className="text-sm text-destructive">
        Your account is not available. Sign in again.
      </p>
    );
  }
  if (!allowed || overview === undefined) {
    return (
      <p className="text-sm text-muted-foreground">
        Only super admins and data entry can record fuel.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Fuel</h1>
          <p className="text-sm text-muted-foreground">
            Record fuel added to each bus. Mileage is the kilometres since the
            previous reading, divided by the litres filled.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="fuel-month">Month</Label>
          <Input
            id="fuel-month"
            type="month"
            value={month}
            onChange={(event) => {
              if (event.target.value) {
                setMonth(event.target.value);
              }
            }}
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Fuel expense</CardTitle>
          <CardDescription>
            {money(overview.monthTotal)} spent this month
          </CardDescription>
        </CardHeader>
        <CardContent>
          {chart.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No fuel expense recorded for this month.
            </p>
          ) : (
            <div className="flex h-64 items-end gap-4 overflow-x-auto border-b pt-2">
              {chart.rows.map((bus) => {
                const height = Math.max(8, (bus.monthExpense / chart.max) * 200);
                return (
                  <div
                    key={bus.busId}
                    className="flex min-w-16 flex-1 flex-col items-center justify-end gap-2"
                  >
                    <span className="text-xs font-medium">
                      {money(bus.monthExpense)}
                    </span>
                    <div
                      className="w-full max-w-16 rounded-t-md bg-primary"
                      style={{ height }}
                      title={`${bus.name}: ${money(bus.monthExpense)}`}
                    />
                    <span className="max-w-24 truncate text-center text-xs text-muted-foreground">
                      {bus.name}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {canEdit ? (
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Add bus</CardTitle>
            <CardDescription>
              Name, number, and the odometer reading before the next fill.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="space-y-2">
              <Label htmlFor="bus-name">Bus name</Label>
              <Input
                id="bus-name"
                value={busName}
                onChange={(event) => setBusName(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="bus-number">Bus number</Label>
              <Input
                id="bus-number"
                value={busNumber}
                onChange={(event) => setBusNumber(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="bus-odometer">Odometer reading</Label>
              <Input
                id="bus-odometer"
                inputMode="decimal"
                value={busOdometer}
                onChange={(event) => setBusOdometer(event.target.value)}
              />
            </div>
            <Button type="button" disabled={addingBus} onClick={() => void onAddBus()}>
              {addingBus ? "Adding…" : "Add bus"}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Record fuel</CardTitle>
            <CardDescription>
              Enter the latest odometer reading, the litres added, and the price
              paid.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="space-y-2">
              <Label htmlFor="fuel-bus">Bus</Label>
              <Select
                value={busId}
                items={busItems}
                onValueChange={(next) => {
                  if (next) {
                    setBusId(next as Id<"buses">);
                  }
                }}
              >
                <SelectTrigger id="fuel-bus" className="w-full">
                  <SelectValue placeholder="Select a bus" />
                </SelectTrigger>
                <SelectContent>
                  {(overview.buses ?? []).map((bus) => (
                    <SelectItem key={bus.busId} value={bus.busId}>
                      {bus.name} · {bus.number}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="fuel-date">Date</Label>
              <Input
                id="fuel-date"
                type="date"
                value={date}
                max={todayIso()}
                onChange={(event) => {
                  if (event.target.value) {
                    setDate(event.target.value);
                  }
                }}
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-2">
                <Label htmlFor="fuel-odometer">Odometer</Label>
                <Input
                  id="fuel-odometer"
                  inputMode="decimal"
                  value={odometer}
                  onChange={(event) => setOdometer(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fuel-liters">Litres</Label>
                <Input
                  id="fuel-liters"
                  inputMode="decimal"
                  value={liters}
                  onChange={(event) =>
                    setLiters(decimalDraft(event.target.value, 3))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fuel-price">Price (₹)</Label>
                <Input
                  id="fuel-price"
                  inputMode="decimal"
                  value={price}
                  onChange={(event) =>
                    setPrice(decimalDraft(event.target.value, 2))
                  }
                />
              </div>
            </div>
            <Button
              type="button"
              disabled={savingFuel || overview.buses.length === 0}
              onClick={() => void onRecordFuel()}
            >
              {savingFuel ? "Saving…" : "Record fuel"}
            </Button>
          </CardContent>
        </Card>
      </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Read-only. Observers cannot add buses or record fuel.
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Buses</CardTitle>
          <CardDescription>
            Mileage is kilometres per litre since the bus was added.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {overview.buses.length === 0 ? (
            <p className="text-sm text-muted-foreground">No buses yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Bus</TableHead>
                  <TableHead>Number</TableHead>
                  <TableHead>Odometer</TableHead>
                  <TableHead>Mileage</TableHead>
                  <TableHead>This month</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.buses.map((bus) => (
                  <TableRow key={bus.busId}>
                    <TableCell className="font-medium">{bus.name}</TableCell>
                    <TableCell>{bus.number}</TableCell>
                    <TableCell>{bus.odometer.toLocaleString("en-IN")} km</TableCell>
                    <TableCell>
                      {bus.mileage === null ? "—" : `${bus.mileage.toFixed(2)} km/L`}
                    </TableCell>
                    <TableCell>{money(bus.monthExpense)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Fills this month</CardTitle>
        </CardHeader>
        <CardContent>
          {overview.fills.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No fuel recorded for this month.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Bus</TableHead>
                  <TableHead>Odometer</TableHead>
                  <TableHead>Litres</TableHead>
                  <TableHead>Price</TableHead>
                  <TableHead>Mileage</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.fills.map((fill) => (
                  <TableRow key={fill.fillId}>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{formatDay(fill.date)}</span>
                        {fill.edited ? (
                          <Badge variant="secondary">Edited</Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{fill.busName}</div>
                      <div className="text-xs text-muted-foreground">
                        {fill.busNumber}
                      </div>
                    </TableCell>
                    <TableCell>{fill.odometer.toLocaleString("en-IN")} km</TableCell>
                    <TableCell>{fill.liters}</TableCell>
                    <TableCell>{money(fill.price)}</TableCell>
                    <TableCell>{formatMileage(fill.mileage)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-2">
                        {canEdit ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setEditing({
                                fillId: fill.fillId,
                                busId: fill.busId,
                                date: fill.date,
                                odometer: String(fill.odometer),
                                liters: String(fill.liters),
                                price: String(fill.price),
                              })
                            }
                          >
                            Edit
                          </Button>
                        ) : null}
                        {fill.original ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setOriginalFill(fill.original)}
                          >
                            Original
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={editing !== null}
        onOpenChange={(next) => {
          if (!next && !savingEdit) {
            setEditing(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit fuel fill</DialogTitle>
            <DialogDescription>
              Mileage is the kilometres since the previous reading, divided by
              the litres filled.
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <div className="grid gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-fuel-bus">Bus</Label>
                <Select
                  value={editing.busId}
                  items={busItems}
                  onValueChange={(next) => {
                    if (next) {
                      setEditing((current) =>
                        current ? { ...current, busId: next } : current,
                      );
                    }
                  }}
                >
                  <SelectTrigger id="edit-fuel-bus" className="w-full">
                    <SelectValue placeholder="Select a bus" />
                  </SelectTrigger>
                  <SelectContent>
                    {(overview?.buses ?? []).map((bus) => (
                      <SelectItem key={bus.busId} value={bus.busId}>
                        {bus.name} · {bus.number}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-fuel-date">Date</Label>
                <Input
                  id="edit-fuel-date"
                  type="date"
                  value={editing.date}
                  max={todayIso()}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (next) {
                      setEditing((current) =>
                        current ? { ...current, date: next } : current,
                      );
                    }
                  }}
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="edit-fuel-odometer">Odometer</Label>
                  <Input
                    id="edit-fuel-odometer"
                    inputMode="decimal"
                    value={editing.odometer}
                    onChange={(event) => {
                      const next = event.target.value;
                      setEditing((current) =>
                        current ? { ...current, odometer: next } : current,
                      );
                    }}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-fuel-liters">Litres</Label>
                  <Input
                    id="edit-fuel-liters"
                    inputMode="decimal"
                    value={editing.liters}
                    onChange={(event) => {
                      const next = decimalDraft(event.target.value, 3);
                      setEditing((current) =>
                        current ? { ...current, liters: next } : current,
                      );
                    }}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-fuel-price">Price (₹)</Label>
                  <Input
                    id="edit-fuel-price"
                    inputMode="decimal"
                    value={editing.price}
                    onChange={(event) => {
                      const next = decimalDraft(event.target.value, 2);
                      setEditing((current) =>
                        current ? { ...current, price: next } : current,
                      );
                    }}
                  />
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                Mileage: {formatMileage(editMileage)}
              </p>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={savingEdit}
              onClick={() => setEditing(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={savingEdit}
              onClick={() => void onSaveEdit()}
            >
              {savingEdit ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={originalFill !== null}
        onOpenChange={(next) => {
          if (!next) {
            setOriginalFill(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Original entry</DialogTitle>
            <DialogDescription>
              Values from the first time this fill was saved.
            </DialogDescription>
          </DialogHeader>
          {originalFill ? (
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Date</dt>
                <dd>{formatDay(originalFill.date)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Bus</dt>
                <dd>
                  {originalFill.busName}
                  {originalFill.busNumber ? ` · ${originalFill.busNumber}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Odometer</dt>
                <dd>{originalFill.odometer.toLocaleString("en-IN")} km</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Litres</dt>
                <dd>{originalFill.liters}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Price</dt>
                <dd>{money(originalFill.price)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Mileage</dt>
                <dd>{formatMileage(originalFill.mileage)}</dd>
              </div>
            </dl>
          ) : null}
          <DialogFooter showCloseButton />
        </DialogContent>
      </Dialog>
    </div>
  );
}

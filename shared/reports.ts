import { addDays, daysBetween, localDay, today } from "./dates.ts";
import { dec, show, type Dec } from "./decimal.ts";
import { KINDS, LEDGER_LABELS } from "./fields.ts";
import { address, balances, brandList, itemsWithStock, ledger, logList, matches, stockByLot, total, type StockItem } from "./stock.ts";
import type { Database, Values } from "./types.ts";

export type Kind = "text" | "number" | "money" | "date" | "badge";
export type Column = [key: string, label: string, kind: Kind];
export interface Report { title: string; columns: Column[]; rows: Values[]; summary: [string, string | number, Kind][]; note?: string }
export interface Filters { q: string; kind: string; from: string; to: string; ids?: string[] }
export type Builder = (db: Database, filters: Filters) => Report;
export const NO_FILTERS: Filters = { q: "", kind: "", from: "", to: "" };

const ITEM: Column[] = [["item_code", "Code", "text"], ["item_name", "Product", "text"], ["kind", "Kind", "text"]];
const UNIT: Column = ["unit_of_measure", "Unit", "text"];
const inPeriod = (day: string, f: Filters) => (!f.from || day >= f.from) && (!f.to || day <= f.to);

/** The rows of the chosen kind and search, with the kind's name. */
const chosen = <T extends Values>(rows: T[], f: Filters) =>
  rows.filter((r) => (!f.kind || r.item_kind === f.kind)
    && matches(f.q, r.item_name, r.item_code, r.brand, r.lot_code, r.location_name))
    .map((r) => ({ ...r, kind: KINDS[r.item_kind] }));
const inUse = (db: Database, f: Filters, asOf?: string) =>
  chosen(itemsWithStock(db, { asOf, archived: null }), f).filter((i) => i.is_active || i.quantity);
export const stockStatus = (i: StockItem) => (i.quantity <= 0n ? "Out" : i.is_low ? "Low" : "Available");

const stockOnHand: Builder = (db, f) => {
  const rows = inUse(db, f, f.to).map((r) => ({ ...r, status: stockStatus(r) }));
  return {
    title: "Stock on hand",
    columns: [...ITEM, ["brand", "Brand", "text"], ["on_hand", "On hand", "number"], UNIT, ["reorder_level", "Reorder at", "number"],
      ["unit_price", "Price (USD)", "money"], ["value", "Value (USD)", "money"], ["status", "Status", "badge"]],
    rows, summary: [["Products", rows.length, "number"], ["Total value (USD)", total(rows), "money"]],
    note: f.to ? `Stock at the end of ${f.to}, at today's prices.` : "",
  };
};

const lowStock: Builder = (db, f) => {
  const rows = inUse(db, f).filter((i) => i.is_low && i.is_active)
    .map((i) => ({ ...i, short: show(dec(i.reorder_level) - i.quantity) }));
  return {
    title: "Low stock",
    columns: [...ITEM, ["on_hand", "On hand", "number"], ["reorder_level", "Reorder at", "number"], ["short", "Below by", "number"],
      UNIT, ["vendor_name", "Vendor", "text"]],
    rows, summary: [["Products to reorder", rows.length, "number"]], note: "Stock now. Dates do not apply.",
  };
};

const lotsWithExpiry = (db: Database) => stockByLot(db).map((r) => {
  const days = r.expiry_date ? daysBetween(today(), r.expiry_date) : null;
  return { ...r, days_left: days, status: days === null ? "No expiry" : days < 0 ? "Expired" : days <= 60 ? "Expiring" : "Available" };
});
/** Lots in stock that have expired or expire within 60 days. */
export const expiringLots = (db: Database) => lotsWithExpiry(db).filter((r) => r.status === "Expired" || r.status === "Expiring");

const lotsAndExpiry: Builder = (db, f) => {
  const rows = chosen(lotsWithExpiry(db), f).sort((a, b) => (a.expiry_date ?? "9999").localeCompare(b.expiry_date ?? "9999"));
  return {
    title: "Lots and expiry",
    columns: [...ITEM, ["lot_code", "Lot", "text"], ["location_name", "Location", "text"], ["on_hand", "On hand", "number"], UNIT,
      ["expiry_date", "Expiry", "date"], ["days_left", "Days left", "number"], ["status", "Status", "badge"]],
    rows, summary: [["Expired", rows.filter((r) => r.status === "Expired").length, "number"],
      ["Expiring in 60 days", rows.filter((r) => r.status === "Expiring").length, "number"]],
    note: "Stock now. Dates do not apply.",
  };
};

/** Opening + in − out = closing. Transfers only move stock, so they are left out. */
const openingClosing: Builder = (db, f) => {
  const end = f.to || today(), start = f.from || `${end.slice(0, 7)}-01`;
  const opening = new Map<string, Dec>(), moved = new Map<string, [Dec, Dec]>();
  for (const p of balances(db, addDays(start, -1)).values()) opening.set(p.item_id, (opening.get(p.item_id) ?? 0n) + p.quantity);
  for (const m of db.movements) {
    const day = localDay(m.created_at);
    if (day < start || day > end || m.movement_type.startsWith("transfer")) continue;
    const delta = dec(m.quantity_delta), [into, out] = moved.get(m.item_id) ?? [0n, 0n];
    moved.set(m.item_id, delta < 0n ? [into, out - delta] : [into + delta, out]);
  }
  const rows = chosen(itemsWithStock(db, { asOf: end, archived: null }), f).flatMap((i) => {
    const before = opening.get(i.id) ?? 0n, [into, out] = moved.get(i.id) ?? [0n, 0n];
    return i.is_active || before || into || out
      ? [{ ...i, opening: show(before), in: show(into), out: show(out), closing: i.on_hand }] : [];
  });
  return {
    title: "Opening and closing stock",
    columns: [...ITEM, UNIT, ["opening", "Opening", "number"], ["in", "In", "number"], ["out", "Out", "number"], ["closing", "Closing", "number"]],
    rows, summary: [["Products", rows.length, "number"]], note: `${start} to ${end}. Opening + in − out = closing.`,
  };
};

const movementHistory: Builder = (db, f) => {
  const rows = chosen(ledger(db).map((m) => ({ ...m, when: localDay(m.created_at), movement: LEDGER_LABELS[m.movement_type] }))
    .filter((m) => inPeriod(m.when, f)), f);
  return {
    title: "Stock movements",
    columns: [["when", "Date", "date"], ["movement", "Movement", "text"], ...ITEM, ["lot_code", "Lot", "text"],
      ["location_name", "Location", "text"], ["quantity_delta", "Change", "number"], ["quantity_after", "Lot balance", "number"], UNIT,
      ["reason", "Reason", "text"]],
    rows, summary: [["Movements", rows.length, "number"]],
  };
};

export const INVENTORY_REPORTS: Record<string, [string, Builder]> = {
  stock: ["Stock on hand", stockOnHand], low: ["Low stock", lowStock], lots: ["Lots & expiry", lotsAndExpiry],
  period: ["Opening & closing", openingClosing], movements: ["Movements", movementHistory],
};

// ---- cleaning
const logsIn = (db: Database, f: Filters) => logList(db).filter((l) => inPeriod(l.log_date, f) && (!f.ids || f.ids.includes(l.id)));
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

const cleaningLog: Builder = (db, f) => {
  const rows = logsIn(db, f).flatMap((log) => log.activities
    .filter((a) => matches(f.q, log.room, a.activity, a.cleaned_by, a.checked_by, log.reviewed_by))
    .map((a) => ({ ...a, log: log.id, room: log.room, log_date: log.log_date, reviewed_by: log.reviewed_by,
      minutes: a.end_time ? minutes(a.end_time) - minutes(a.start_time) : null,
      signed: log.review_signed ? "Signed" : "Not signed" })));
  const sheets = new Map(rows.map((r) => [r.log, r.signed]));
  return {
    title: "Cleaning log report",
    columns: [["log_date", "Date", "date"], ["room", "Room / area", "text"], ["activity", "Activity", "text"], ["start_time", "Start", "text"],
      ["end_time", "End", "text"], ["minutes", "Minutes", "number"], ["cleaned_by", "Cleaned by", "text"], ["checked_by", "Checked by", "text"],
      ["remarks", "Remarks / corrective action", "text"], ["reviewed_by", "Reviewed by", "text"], ["signed", "Review", "badge"]],
    rows, summary: [["Log sheets", sheets.size, "number"], ["Cleaning activities", rows.length, "number"],
      ["Sheets not signed", [...sheets.values()].filter((s) => s !== "Signed").length, "number"]],
  };
};

function range(values: (string | null)[], unit: string): string {
  const found = values.filter((v) => v !== null).map(dec).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return found.length ? `${show(found[0])} – ${show(found[found.length - 1])} ${unit}` : "—";
}
const environment: Builder = (db, f) => {
  const rows = logsIn(db, f).flatMap((log) => log.readings.filter((r) => matches(f.q, log.room, r.recorded_by, r.verified_by))
    .map((r) => ({ ...r, room: log.room, log_date: log.log_date })));
  return {
    title: "Environmental monitoring report",
    columns: [["log_date", "Date", "date"], ["room", "Room / area", "text"], ["reading_time", "Time", "text"],
      ["temperature_c", "Temperature (°C)", "number"], ["humidity_percent", "Humidity (% RH)", "number"], ["recorded_by", "Recorded by", "text"],
      ["verified_by", "Verified by", "text"], ["remarks", "Remarks / corrective action", "text"]],
    rows, summary: [["Readings", rows.length, "number"], ["Temperature", range(rows.map((r) => r.temperature_c), "°C"), "text"],
      ["Humidity", range(rows.map((r) => r.humidity_percent), "%"), "text"]],
  };
};
export const CLEANING_REPORTS: Record<string, [string, Builder]> = {
  cleaning: ["Cleaning log report", cleaningLog], environment: ["Environmental monitoring", environment],
};

// ---- lists, for their Excel files
export const productReport = (rows: StockItem[]): Report => ({
  title: "Products", rows: rows.map((r) => ({ ...r, kind: KINDS[r.item_kind] })), summary: [],
  columns: [...ITEM, ["brand", "Brand", "text"], ["category", "Category", "text"], ["vendor_name", "Vendor", "text"], UNIT,
    ["unit_price", "Price (USD)", "money"], ["reorder_level", "Reorder at", "number"], ["notes", "Notes", "text"]],
});
export const inventoryReport = (rows: StockItem[]): Report => ({
  title: "Product Inventory", rows: rows.map((r) => ({ ...r, status: stockStatus(r) })), summary: [],
  columns: [["item_code", "Code", "text"], ["item_name", "Product", "text"], ["brand", "Brand", "text"], ["on_hand", "On hand", "number"], UNIT,
    ["reorder_level", "Reorder at", "number"], ["unit_price", "Price (USD)", "money"], ["value", "Value (USD)", "money"], ["status", "Status", "text"]],
});
export const brandReport = (db: Database): Report => ({
  title: "Brands", rows: brandList(db).map((b) => ({ ...b, address: address(b) })), summary: [],
  columns: ([["name", "Brand"], ["short_name", "Short name"], ["contact_name", "Contact person"], ["phone", "Phone"], ["email", "Email"],
    ["website", "Website"], ["address", "Address"], ["notes", "Notes"]] as const).map(([key, label]): Column => [key, label, "text"]),
});

// Everything worked out from the saved data. Nothing here changes it.
import { cost, dec, show, sum, type Dec } from "./decimal.ts";
import { localDay } from "./dates.ts";
import type { Brand, Database, Lot, Movement, Product } from "./types.ts";

export const byText = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });
export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const matches = (query: string, ...texts: (string | null | undefined)[]) =>
  texts.join(" ").toLowerCase().includes(query.trim().toLowerCase());

export interface Place { item_id: string; lot_id: string | null; location_id: string | null; quantity: Dec }
export const placeKey = (item: string, lot: string | null, location: string | null) => `${item}|${lot ?? ""}|${location ?? ""}`;

/** What is where, now or at the end of a day. */
export function balances(db: Database, asOf?: string | null): Map<string, Place> {
  const totals = new Map<string, Place>();
  for (const m of db.movements) {
    if (asOf && localDay(m.created_at) > asOf) continue;
    const key = placeKey(m.item_id, m.lot_id, m.location_id);
    const place = totals.get(key) ?? { item_id: m.item_id, lot_id: m.lot_id, location_id: m.location_id, quantity: 0n };
    place.quantity += dec(m.quantity_delta);
    totals.set(key, place);
  }
  for (const [key, place] of totals) if (!place.quantity) totals.delete(key);
  return totals;
}

export interface StockItem extends Product { brand: string; quantity: Dec; on_hand: string; amount: Dec; value: string; is_low: boolean }

/** Products by name, with their brand and stock. */
export function itemsWithStock(db: Database, { asOf, archived = false }: { asOf?: string | null; archived?: boolean | null } = {}): StockItem[] {
  const onHand = new Map<string, Dec>();
  for (const p of balances(db, asOf).values()) onHand.set(p.item_id, (onHand.get(p.item_id) ?? 0n) + p.quantity);
  const brands = new Map(db.brands.map((b) => [b.id, b.name]));
  return db.items.filter((i) => archived === null || i.is_active !== archived).map((i) => {
    const quantity = onHand.get(i.id) ?? 0n, level = dec(i.reorder_level), amount = cost(quantity, dec(i.unit_price));
    return { ...i, brand: brands.get(i.brand_id) ?? "", quantity, on_hand: show(quantity), amount, value: show(amount),
      is_low: level > 0n && quantity <= level };
  }).sort((a, b) => byText(a.item_name, b.item_name));
}

export const hasHistory = (db: Database, itemId: string) => db.movements.some((m) => m.item_id === itemId);
export const locationNames = (db: Database) => db.locations.map((x) => x.location_name).sort(byText);

const names = (db: Database) => ({
  items: new Map(db.items.map((i) => [i.id, i])),
  lots: new Map<string | null, Lot>(db.lots.map((x) => [x.id, x])),
  places: new Map<string | null, string>(db.locations.map((x) => [x.id, x.location_name])),
});

export interface LedgerRow extends Movement {
  item_name: string; item_code: string; item_kind: string; unit_of_measure: string; lot_code: string; location_name: string;
}
/** Movements, newest first. */
export function ledger(db: Database, itemId?: string): LedgerRow[] {
  const { items, lots, places } = names(db);
  return db.movements.filter((m) => !itemId || m.item_id === itemId).map((m) => {
    const { item_name, item_code, item_kind, unit_of_measure } = items.get(m.item_id)!;
    return { ...m, item_name, item_code, item_kind, unit_of_measure, lot_code: lots.get(m.lot_id)?.lot_code ?? "",
      location_name: places.get(m.location_id) ?? "" };
  }).reverse();
}

export interface LotRow {
  item_id: string; item_name: string; item_code: string; item_kind: string; unit_of_measure: string; lot_code: string;
  expiry_date: string | null; location_name: string; on_hand: string;
}
/** What is on hand, per product, lot and location. */
export function stockByLot(db: Database, itemId?: string): LotRow[] {
  const { items, lots, places } = names(db);
  return [...balances(db).values()].filter((p) => !itemId || p.item_id === itemId).map((p) => {
    const { item_name, item_code, item_kind, unit_of_measure } = items.get(p.item_id)!, lot = lots.get(p.lot_id);
    return { item_id: p.item_id, item_name, item_code, item_kind, unit_of_measure, lot_code: lot?.lot_code ?? "",
      expiry_date: lot?.expiry_date ?? null, location_name: places.get(p.location_id) ?? "", on_hand: show(p.quantity) };
  }).sort((a, b) => byText(a.item_name, b.item_name) || (a.expiry_date ?? "9999").localeCompare(b.expiry_date ?? "9999")
    || a.lot_code.localeCompare(b.lot_code));
}

export const total = (rows: StockItem[]) => show(sum(rows.map((r) => r.amount)));

export const address = (b: Brand) => [b.address_line_1, b.address_line_2, b.city, b.province, b.country].filter(Boolean).join(", ");
/** The company brand first, then by name. */
export const brandList = (db: Database) =>
  [...db.brands].sort((a, b) => Number(b.is_company) - Number(a.is_company) || byText(a.name, b.name));
/** Newest first. */
export const logList = (db: Database) =>
  [...db.cleaning_logs].sort((a, b) => b.log_date.localeCompare(a.log_date) || b.created_at.localeCompare(a.created_at));

// Every change to the data. Each action edits a copy that is saved only if the action does not throw.
import { randomUUID } from "node:crypto";
import { dec, show, sum, type Dec } from "../shared/decimal.ts";
import { ACTIVITY, BRAND, LOG, PRODUCT, READING, STANDARD_ACTIVITIES, STOCK, clean, type Field } from "../shared/fields.ts";
import { balances, hasHistory, itemsWithStock, placeKey, same } from "../shared/stock.ts";
import { emptyDatabase, type Database, type Errors, type Product, type RowErrors, type Values } from "../shared/types.ts";

/** Wrong input. `fields` names the boxes; `rows` the rows of a sheet, or of several sheets by name. */
export class Refused extends Error {
  constructor(message: string, public fields: Errors = {}, public rows: Record<string, RowErrors> = {}) { super(message); }
}
export class NotFound extends Error {}
const NOT_SAVED = "Nothing is saved yet. Correct the red boxes and save again.";
const wrong = (fields: Errors) => new Refused(NOT_SAVED, fields);
const any = (errors: object) => Object.keys(errors).length > 0;

const stamp = () => new Date().toISOString();
const insert = <T extends { id: string }>(rows: T[], data: Values): T => {
  const now = stamp();
  rows.push({ id: randomUUID(), ...data, created_at: now, updated_at: now } as unknown as T);
  return rows[rows.length - 1];
};
function find<T extends { id: string }>(rows: T[], id: unknown): T {
  const row = rows.find((r) => r.id === id);
  if (!row) throw new NotFound("This record no longer exists.");
  return row;
}
const change = (row: Values, data: Values) => Object.assign(row, data, { updated_at: stamp() });
const list = (value: unknown): unknown[] => {
  if (!Array.isArray(value) || value.length > 500) throw new Refused("Send at most 500 rows.");
  return value;
};

/** Run `save` on every row; one wrong row stops them all. */
function eachRow(rows: unknown, fields: Field[], save: (data: Values) => void): number {
  const all = list(rows), errors: RowErrors = {};
  if (!all.length) throw new Refused("Fill in at least one row.");
  all.forEach((row, n) => {
    try {
      const { data, errors: found } = clean(fields, row);
      if (any(found)) throw wrong(found);
      save(data);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      errors[n] = any(error.fields) ? error.fields : { "": error.message };
    }
  });
  if (any(errors)) {
    const other = Object.entries(errors).flatMap(([n, e]) => (e[""] ? [`Row ${Number(n) + 1}: ${e[""]}`] : []));
    throw new Refused([NOT_SAVED, ...other].join(" "), {}, { rows: errors });
  }
  return all.length;
}

// ---- products
function checkProduct(db: Database, data: Values, item?: Product) {
  if (data.brand_id && !db.brands.some((b) => b.id === data.brand_id)) throw wrong({ brand_id: "Choose a brand from the list." });
  if (data.item_code && db.items.some((i) => i.id !== item?.id && same(i.item_code, data.item_code)))
    throw wrong({ item_code: "Another product already uses this code." });
  if (item && item.unit_of_measure !== data.unit_of_measure && hasHistory(db, item.id))
    throw wrong({ unit_of_measure: "The unit cannot change after stock has been recorded." });
}

// ---- stock
function lotId(db: Database, item: Product, code: string, expiry: string | null, create: boolean): string | null {
  if (!code) return null;
  const found = db.lots.find((x) => x.item_id === item.id && same(x.lot_code, code));
  if (found) {
    if (expiry && found.expiry_date && found.expiry_date !== expiry)
      throw wrong({ expiry_date: `Lot ${found.lot_code} already expires on ${found.expiry_date}.` });
    if (expiry && !found.expiry_date) change(found, { expiry_date: expiry });
    return found.id;
  }
  if (!create) throw wrong({ lot_code: `${item.item_name} has no lot ${code}.` });
  return insert(db.lots, { item_id: item.id, lot_code: code, expiry_date: expiry }).id;
}
function locationId(db: Database, name: string, create: boolean): string | null {
  if (!name) return null;
  const found = db.locations.find((x) => same(x.location_name, name));
  if (found) return found.id;
  if (!create) throw wrong({ location: `There is no location named ${name}.` });
  return insert(db.locations, { location_name: name }).id;
}

function recordStock(db: Database, data: Values) {
  const kind: string = data.movement_type, quantity = dec(data.quantity), errors: Errors = {};
  if (quantity === 0n) errors.quantity = "Enter a quantity other than zero.";
  else if (quantity < 0n && kind !== "adjust") errors.quantity = "Enter a quantity above zero.";
  if (kind === "adjust" && !data.reason) errors.reason = "Say why the stock is adjusted.";
  if (kind === "transfer") {
    if (!data.to_location) errors.to_location = "Choose where the stock goes.";
    else if (same(data.to_location, data.location)) errors.to_location = "Choose a different location.";
  } else if (data.to_location) errors.to_location = "Only for a transfer.";
  if (data.expiry_date && !data.lot_code) errors.lot_code = "An expiry date needs a lot.";
  const item = db.items.find((i) => i.id === data.item_id);
  if (!item) errors.item_id = "Choose a product from the list.";
  if (any(errors)) throw wrong(errors);
  if (!item!.is_active) throw wrong({ item_id: "This product is archived. Restore it in Products first." });

  const adding = kind === "receive" || kind === "produce" || (kind === "adjust" && quantity > 0n);
  const lot = lotId(db, item!, data.lot_code, data.expiry_date, adding), place = locationId(db, data.location, adding);
  const now = balances(db);
  const write = (type: string, delta: Dec, lot_id: string | null, location_id: string | null) => {
    const key = placeKey(item!.id, lot_id, location_id), before = now.get(key)?.quantity ?? 0n;
    now.set(key, { item_id: item!.id, lot_id, location_id, quantity: before + delta });
    db.movements.push({ id: randomUUID(), created_at: stamp(), item_id: item!.id, lot_id, location_id, movement_type: type,
      quantity_delta: show(delta), quantity_before: show(before), quantity_after: show(before + delta), reason: data.reason });
  };
  if (adding) return write(kind, quantity, lot, place);

  // Take the earliest expiry first, then the oldest lot; stock without a lot goes last.
  const target = kind === "transfer" ? locationId(db, data.to_location, true) : null;
  const lots = new Map(db.lots.map((x, n) => [x.id, `${x.expiry_date ?? "9999"} ${x.created_at} ${String(n).padStart(9, "0")}`]));
  const order = (lot_id: string | null) => (lot_id ? `0 ${lots.get(lot_id)}` : "1");
  const from = [...now.values()].filter((p) => p.item_id === item!.id && p.quantity > 0n && (!lot || p.lot_id === lot)
    && (!place || p.location_id === place) && (!target || p.location_id !== target))
    .sort((a, b) => (order(a.lot_id) < order(b.lot_id) ? -1 : order(a.lot_id) > order(b.lot_id) ? 1 : 0));
  let wanted = quantity < 0n ? -quantity : quantity;
  const available = sum(from.map((p) => p.quantity));
  if (wanted > available)
    throw wrong({ quantity: `Not enough stock. Available: ${show(available)}, required: ${show(wanted)} ${item!.unit_of_measure}.` });
  for (const { lot_id, location_id, quantity: held } of from) {
    if (!wanted) break;
    const taken = held < wanted ? held : wanted;
    write(kind === "transfer" ? "transfer_out" : kind, -taken, lot_id, location_id);
    if (kind === "transfer") write("transfer_in", taken, lot_id, target);
    wanted -= taken;
  }
}

// ---- cleaning logs
function cleanRows(fields: Field[], rows: unknown, extra?: (data: Values) => Errors): { data: Values[]; errors: RowErrors } {
  const errors: RowErrors = {};
  const data = list(rows ?? []).map((row, n) => {
    const result = clean(fields, row);
    const found = any(result.errors) ? result.errors : (extra?.(result.data) ?? {});
    if (any(found)) errors[n] = found;
    return result.data;
  });
  return { data, errors };
}
function checkLog(payload: Values): Values {
  const { data, errors } = clean(LOG, payload.values);
  const activities = cleanRows(ACTIVITY, payload.activities, (a): Errors =>
    a.end_time && a.end_time < a.start_time ? { end_time: "End time is before the start time." } : {});
  const readings = cleanRows(READING, payload.readings);
  if (any(errors) || any(activities.errors) || any(readings.errors))
    throw new Refused(NOT_SAVED, errors, { activities: activities.errors, readings: readings.errors });
  return { ...data, activities: activities.data, readings: readings.data };
}
/** A printed row left untouched was not done, so it stays off a new log. */
const untouched = (row: any) => STANDARD_ACTIVITIES.includes(row?.activity)
  && Object.entries(row).every(([key, value]) => key === "activity" || !value);

// ---- everything the pages can ask for; each returns the message to show
export const ACTIONS: Record<string, (db: Database, payload: Values) => string> = {
  "products.add"(db, { rows }) {
    const count = eachRow(rows, PRODUCT, (data) => { checkProduct(db, data); insert(db.items, { ...data, is_active: true }); });
    return `${count} product${count > 1 ? "s" : ""} saved.`;
  },
  "product.update"(db, { id, values }) {
    const item = find(db.items, id), { data, errors } = clean(PRODUCT, values);
    if (any(errors)) throw wrong(errors);
    checkProduct(db, data, item);
    change(item, data);
    return `${item.item_name} saved.`;
  },
  /** Delete a product that never had stock; archive one that has history. */
  "product.remove"(db, { id }) {
    const item = find(db.items, id);
    if ([...balances(db).values()].some((p) => p.item_id === id)) {
      const { on_hand } = itemsWithStock(db, { archived: null }).find((i) => i.id === id)!;
      throw new Refused(`${item.item_name} still has ${on_hand} ${item.unit_of_measure} in stock. Bring the stock to zero in Product Inventory first.`);
    }
    if (hasHistory(db, item.id)) { change(item, { is_active: false }); return `${item.item_name} archived.`; }
    db.items = db.items.filter((i) => i !== item);
    return `${item.item_name} deleted.`;
  },
  "product.restore"(db, { id }) {
    const item = find(db.items, id);
    change(item, { is_active: true });
    return `${item.item_name} restored.`;
  },
  "stock.add"(db, { rows }) {
    const count = eachRow(rows, STOCK, (data) => recordStock(db, data));
    return `${count} stock movement${count > 1 ? "s" : ""} recorded.`;
  },
  "log.save"(db, payload) {
    const isNew = !payload.id;
    const activities = isNew ? list(payload.activities ?? []).filter((row) => !untouched(row)) : payload.activities;
    const data = checkLog({ ...payload, activities });
    if (isNew) insert(db.cleaning_logs, data);
    else change(find(db.cleaning_logs, payload.id), data);
    return "Cleaning log saved.";
  },
  "log.delete"(db, { id }) {
    const log = find(db.cleaning_logs, id);
    db.cleaning_logs = db.cleaning_logs.filter((l) => l !== log);
    return "Cleaning log deleted.";
  },
  /** `logo` is the id of a picture the handler has just stored, or "" to have none. */
  "brand.save"(db, { id, values, logo }) {
    const brand = id ? find(db.brands, id) : undefined, { data, errors } = clean(BRAND, values);
    if (any(errors)) throw wrong(errors);
    const others = db.brands.filter((b) => b !== brand);
    if (others.some((b) => same(b.name, data.name))) throw wrong({ name: "Another brand already has this name." });
    if (brand?.is_company && !data.is_company) throw wrong({ is_company: "To change it, open the other brand and tick this there." });
    data.is_company ||= !db.brands.length; // the first brand is the company
    if (data.is_company) others.filter((b) => b.is_company).forEach((b) => change(b, { is_company: false }));
    data.logo = typeof logo === "string" ? logo : (brand?.logo ?? "");
    if (brand) change(brand, data); else insert(db.brands, data);
    return `${data.name} saved.`;
  },
  "brand.delete"(db, { id }) {
    const brand = find(db.brands, id);
    if (brand.is_company) throw new Refused("This is the company brand. Make another brand the company brand first.");
    const used = db.items.filter((i) => i.brand_id === id).length;
    if (used) throw new Refused(`${brand.name} is used by ${used} product${used > 1 ? "s" : ""}. Give them another brand first.`);
    db.brands = db.brands.filter((b) => b !== brand);
    return `${brand.name} deleted.`;
  },
};

/** The database inside a backup file, checked before it replaces the current one. */
export function readBackup(given: any): Database {
  const db = emptyDatabase(), bad = () => new Refused("This is not a backup of Inventory Software, or it is damaged.");
  if (!given || typeof given !== "object") throw bad();
  const ids = { items: new Set<string>(), lots: new Set<string>(), locations: new Set<string>() } as Record<string, Set<string>>;
  for (const name of ["brands", "items", "lots", "locations", "movements", "cleaning_logs"] as const) {
    if (!Array.isArray(given[name])) throw bad();
    const seen = (ids[name] = new Set<string>());
    for (const row of given[name]) {
      if (typeof row?.id !== "string" || seen.has(row.id) || Number.isNaN(Date.parse(row.created_at))) throw bad();
      seen.add(row.id);
      const base = { id: row.id, created_at: row.created_at, updated_at: row.updated_at ?? row.created_at };
      const checked = (fields: Field[]) => {
        const { data, errors } = clean(fields, row);
        if (any(errors)) throw bad();
        return data;
      };
      if (name === "brands") db.brands.push({ ...base, ...checked(BRAND), logo: String(row.logo ?? "") } as any);
      else if (name === "items") {
        const data = checked(PRODUCT);
        if (data.brand_id && !ids.brands.has(data.brand_id)) throw bad();
        db.items.push({ ...base, ...data, is_active: row.is_active !== false } as any);
      } else if (name === "cleaning_logs") db.cleaning_logs.push({ ...base, ...checkLog({ values: row, ...row }) } as any);
      else if (name === "lots") {
        if (!ids.items.has(row.item_id)) throw bad();
        db.lots.push({ ...base, item_id: row.item_id, lot_code: String(row.lot_code), expiry_date: row.expiry_date ?? null });
      } else if (name === "locations") db.locations.push({ ...base, location_name: String(row.location_name) });
      else {
        if (!ids.items.has(row.item_id) || (row.lot_id && !ids.lots.has(row.lot_id)) || (row.location_id && !ids.locations.has(row.location_id))) throw bad();
        const amount = (value: unknown) => { try { return show(dec(value)); } catch { throw bad(); } };
        db.movements.push({ id: row.id, created_at: row.created_at, item_id: row.item_id, lot_id: row.lot_id ?? null,
          location_id: row.location_id ?? null, movement_type: String(row.movement_type), quantity_delta: amount(row.quantity_delta),
          quantity_before: amount(row.quantity_before), quantity_after: amount(row.quantity_after), reason: String(row.reason ?? "") });
      }
    }
  }
  return db;
}

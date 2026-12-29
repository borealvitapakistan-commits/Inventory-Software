// Every form's fields. The pages draw from these and the server checks with them, so a rule is written once.
import { parseDec, show } from "./decimal.ts";
import { isDay } from "./dates.ts";
import type { Errors, Values } from "./types.ts";

export interface Field {
  name: string;
  label: string;
  type?: "text" | "number" | "date" | "time" | "select" | "textarea" | "checkbox" | "color" | "email" | "url";
  required?: boolean;
  max?: number; // letters
  least?: string; // numbers
  most?: string;
  places?: number;
  choices?: [string, string][];
  start?: any; // the value when left empty
  help?: string;
  list?: string; // id of a <datalist>
}

export const KINDS: Record<string, string> = {
  finished_good: "Finished good", raw_material: "Raw material", label: "Label", packaging: "Packaging",
  mixed_powder: "Mixed powder", capsule_bulk: "Capsule bulk",
};
export const MOVEMENTS: Record<string, string> = {
  receive: "Receive", produce: "Produce", consume: "Use / issue", adjust: "Adjust (±)", transfer: "Transfer",
};
// A transfer is written as two rows.
export const LEDGER_LABELS: Record<string, string> = {
  ...MOVEMENTS, adjust: "Adjust", transfer_in: "Transfer in", transfer_out: "Transfer out",
};
// The rows printed on the paper form.
export const STANDARD_ACTIVITIES = ["Floor Cleaning", "Wall Cleaning", "Door & Handle Cleaning",
  "Table / Work Surface Cleaning", "Waste Bin Cleaning"];

export const PRODUCT: Field[] = [
  { name: "item_name", label: "Product name", required: true, max: 255 },
  { name: "item_kind", label: "Kind", type: "select", choices: Object.entries(KINDS), start: "finished_good" },
  { name: "item_code", label: "Product code / SKU", max: 100 },
  { name: "unit_of_measure", label: "Unit", required: true, max: 20, help: "For example bottles, kg, pcs" },
  { name: "reorder_level", label: "Reorder level", type: "number", least: "0", start: "0", help: "Shown as low stock at or below this" },
  { name: "unit_price", label: "Price per unit (USD)", type: "number", least: "0", start: "0" },
  { name: "brand_id", label: "Brand", type: "select" },
  { name: "category", label: "Category" },
  { name: "vendor_name", label: "Vendor" },
  { name: "notes", label: "Notes", type: "textarea", max: 2000 },
];
export const STOCK: Field[] = [
  { name: "item_id", label: "Product", type: "select", required: true },
  { name: "movement_type", label: "Movement", type: "select", choices: Object.entries(MOVEMENTS), required: true, start: "receive" },
  { name: "quantity", label: "Quantity", type: "number", required: true, help: "Only for Adjust: a negative number takes stock out" },
  { name: "lot_code", label: "Lot / batch", max: 100, help: "Leave empty when taking stock out to use the lot that expires first" },
  { name: "expiry_date", label: "Lot expiry date", type: "date" },
  { name: "location", label: "Location", list: "locations", help: "A new name is added to the locations" },
  { name: "to_location", label: "Transfer to", list: "locations" },
  { name: "reason", label: "Reason", max: 255 },
];
export const ACTIVITY: Field[] = [
  { name: "activity", label: "Room cleaning activity", required: true },
  { name: "start_time", label: "Start time", type: "time", required: true },
  { name: "end_time", label: "End time", type: "time" },
  { name: "cleaned_by", label: "Cleaned by / signature" },
  { name: "checked_by", label: "Checked by / signature" },
  { name: "remarks", label: "Remarks / corrective action", max: 500 },
];
export const READING: Field[] = [
  { name: "reading_time", label: "Reading time", type: "time", required: true },
  { name: "temperature_c", label: "Temperature (°C)", type: "number", places: 2, least: "-999", most: "999" },
  { name: "humidity_percent", label: "Humidity (% RH)", type: "number", places: 2, least: "0", most: "100" },
  { name: "recorded_by", label: "Recorded by / signature" },
  { name: "verified_by", label: "Verified by / signature" },
  { name: "remarks", label: "Remarks / corrective action", max: 500 },
];
export const LOG: Field[] = [
  { name: "room", label: "Room / area", required: true },
  { name: "log_date", label: "Date", type: "date", required: true },
  { name: "reviewed_by", label: "Reviewed by" },
  { name: "reviewed_on", label: "Reviewed on", type: "date" },
  { name: "review_signed", label: "Signed by the reviewer", type: "checkbox" },
];
export const BRAND: Field[] = [
  { name: "name", label: "Brand name", required: true },
  { name: "short_name", label: "Short name", max: 100 },
  { name: "contact_name", label: "Contact person" },
  { name: "phone", label: "Phone", max: 50 },
  { name: "email", label: "Email", type: "email" },
  { name: "website", label: "Website", type: "url", help: "For example https://www.example.com" },
  { name: "address_line_1", label: "Address line 1", max: 255 },
  { name: "address_line_2", label: "Address line 2", max: 255 },
  { name: "city", label: "City", max: 100 },
  { name: "province", label: "Province", max: 100 },
  { name: "country", label: "Country", max: 100 },
  { name: "brand_color", label: "Brand colour", type: "color", start: "#0a57d0", help: "The line under the heading of sheets and reports" },
  { name: "notes", label: "Notes", type: "textarea", max: 2000 },
  { name: "is_company", label: "Company brand", type: "checkbox", help: "Its logo and details appear at the top of every page and on printed reports" },
];

/** What a new, empty form holds. */
export const blank = (fields: Field[]): Values =>
  Object.fromEntries(fields.map((f) => [f.name, f.type === "checkbox" ? false : f.type === "number" ? "" : (f.start ?? "")]));

function problem(f: Field, text: string): string {
  switch (f.type) {
    case "number": {
      const value = parseDec(text);
      if (value === null) return "Enter a number, with at most 6 decimals.";
      if (f.places !== undefined && (show(value).split(".")[1] ?? "").length > f.places) return `Use at most ${f.places} decimals.`;
      if (f.least !== undefined && value < parseDec(f.least)!) return `Enter ${f.least} or more.`;
      if (f.most !== undefined && value > parseDec(f.most)!) return `Enter ${f.most} or less.`;
      return "";
    }
    case "date": return isDay(text) ? "" : "Enter a date.";
    case "time": return /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(text) ? "" : "Enter a time.";
    case "select": return !f.choices || f.choices.some(([value]) => value === text) ? "" : "Choose from the list.";
    case "color": return /^#[0-9a-f]{6}$/i.test(text) ? "" : "Enter a colour code like #0a57d0.";
    case "email": return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? "" : "Enter an email address.";
    case "url": return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(text) ? "" : "Enter an address that starts with https://";
    default: return "";
  }
}

/** The values ready to store, and what is wrong with them. Unknown names are left out. */
export function clean(fields: Field[], values: unknown): { data: Values; errors: Errors } {
  const given = (values && typeof values === "object" ? values : {}) as Values;
  const data: Values = {}, errors: Errors = {};
  for (const f of fields) {
    if (f.type === "checkbox") { data[f.name] = given[f.name] === true; continue; }
    const text = String(given[f.name] ?? "").trim();
    if (!text) {
      const canBeNull = f.type === "number" || f.type === "date" || f.type === "time";
      data[f.name] = f.start ?? (canBeNull ? null : "");
      if (f.required) errors[f.name] = "Fill this in.";
      continue;
    }
    const wrong = text.length > (f.max ?? 200) ? `Use at most ${f.max ?? 200} letters.` : problem(f, text);
    if (wrong) errors[f.name] = wrong;
    data[f.name] = wrong ? text : f.type === "number" ? show(parseDec(text)!) : f.type === "time" ? text.slice(0, 5) : text;
  }
  return { data, errors };
}

import { gzipSync, strFromU8, strToU8, unzipSync } from "fflate";
import write from "write-excel-file/node";
import { expect, test } from "vitest";
import { STANDARD_ACTIVITIES } from "../shared/fields.ts";
import { CLEANING_REPORTS, NO_FILTERS } from "../shared/reports.ts";
import { sheetsOf } from "../src/excel.ts";
import { Client, PNG } from "./helper.ts";

const LOG = {
  values: { room: "Mixing room", log_date: "2026-12-28", reviewed_by: "Sara", review_signed: true },
  activities: [{ activity: "Floor Cleaning", start_time: "09:00", end_time: "09:30", cleaned_by: "Ali" }, { activity: STANDARD_ACTIVITIES[1], start_time: "" }],
  readings: [{ reading_time: "10:15", temperature_c: "21.5", humidity_percent: "45" }],
};

test("cleaning logs: save, edit, report, delete", async () => {
  const c = new Client(), { db } = await c.act("log.save", LOG), [log] = db.cleaning_logs;
  expect(log.activities.map((a: any) => a.activity)).toEqual(["Floor Cleaning"]); // the untouched printed row is left out
  const report = (name: string, more = {}) => CLEANING_REPORTS[name][1](db, { ...NO_FILTERS, ...more });
  expect(report("cleaning").rows[0]).toMatchObject({ minutes: 30, signed: "Signed" });
  expect(report("environment").summary[1][1]).toBe("21.5 – 21.5 °C");
  expect([report("cleaning", { from: "2026-12-29" }).rows, report("cleaning", { ids: [] }).rows]).toEqual([[], []]);
  const edited = await c.act("log.save", { ...LOG, id: log.id, activities: LOG.activities.slice(0, 1), values: { ...LOG.values, review_signed: false } });
  expect(edited.db.cleaning_logs).toMatchObject([{ id: log.id, review_signed: false }]);
  expect((await c.act("log.delete", { id: log.id })).db.cleaning_logs).toEqual([]);
});

test("cleaning log errors name the row", async () => {
  const c = new Client(), answer = await c.act("log.save", { values: { room: "", log_date: "2026-02-30" },
    activities: [LOG.activities[0], { activity: "Wall", start_time: "11:00", end_time: "10:00" }], readings: [{ reading_time: "25:00", humidity_percent: "120" }] });
  expect(Object.keys(answer.fields)).toEqual(["room", "log_date"]);
  expect(answer.rows.activities).toEqual({ 1: { end_time: "End time is before the start time." } });
  expect(Object.keys(answer.rows.readings[0])).toEqual(["reading_time", "humidity_percent"]);
  expect((await c.db()).cleaning_logs).toEqual([]);
});

const keys = async (c: Client, id: string) => (await c.send(`logo/${id}`)).status;
test("brands and logos", async () => {
  const c = new Client(), save = (values: object, more = {}) => c.act("brand.save", { values, ...more });
  const first = (await save({ name: "Acme" }, { logo_data: PNG })).db.brands[0];
  expect([first.is_company, await keys(c, first.logo)]).toEqual([true, 200]);
  for (const bad of [{ name: "" }, { name: "acme" }, { name: "X", email: "no" }, { name: "X", website: "javascript:alert(1)" }, { name: "X", brand_color: "red;" }])
    expect((await save(bad, { logo_data: PNG })).status).toBe(400);
  expect((await save({ name: "X" }, { logo_data: btoa("<script>") })).fields).toHaveProperty("logo");
  expect((await save({ name: "Acme" }, { id: first.id })).fields).toHaveProperty("is_company");
  const same = { name: "Acme", is_company: true };
  expect((await save(same, { id: first.id })).db.brands[0].logo).toBe(first.logo);
  const second = (await save(same, { id: first.id, logo_data: PNG })).db.brands[0].logo;
  expect([await keys(c, first.logo), await keys(c, second)]).toEqual([404, 200]);
  expect((await save(same, { id: first.id, remove_logo: true })).db.brands[0].logo).toBe("");
  expect(await keys(c, second)).toBe(404);
  const { db } = await save({ name: "Herbal", is_company: true });
  expect(db.brands.map((b: any) => b.is_company)).toEqual([false, true]);
  await c.product({ brand_id: first.id });
  expect((await c.act("brand.delete", { id: first.id })).message).toContain("used by 1 product");
  expect((await c.act("brand.delete", { id: db.brands[1].id })).message).toContain("company brand");
  expect((await c.act("products.add", { rows: [{ item_name: "a", unit_of_measure: "kg", brand_id: "?" }] })).status).toBe(400);
});

test("a backup brings everything back, a wrong file changes nothing", async () => {
  const a = new Client(), b = new Client(), id = await a.product({ item_name: "Tea" });
  await a.move(id, "receive", 3, { lot_code: "L", location: "Store" });
  await a.act("log.save", LOG);
  await a.act("brand.save", { values: { name: "Acme" }, logo_data: PNG });
  await b.product({ item_name: "Old" });
  const file = await (await a.send("backup")).json() as any, restore = (data: any) => b.send("backup", gzipSync(strToU8(JSON.stringify(data))));
  expect((await restore(file)).status).toBe(200);
  const [x, y] = [await a.db(), await b.db()];
  for (const name of ["items", "lots", "locations", "movements", "cleaning_logs"] as const) expect(y[name]).toEqual(x[name]);
  expect([y.brands[0].name, await keys(b, y.brands[0].logo), await b.onHand(id)]).toEqual(["Acme", 200, "3"]);
  const broken = structuredClone(file); broken.db.movements[0].item_id = "gone";
  for (const bad of [{}, { ...file, app: "x" }, { ...file, db: { ...file.db, items: 5 } }, broken]) expect((await restore(bad)).status).toBe(400);
  expect((await b.send("backup", strToU8("hello"))).status).toBe(400);
  expect(await b.db()).toEqual(y);
});

test("Excel files: numbers are numbers, dates are dates, text is never a formula", async () => {
  const report = { title: "Environmental monitoring report", summary: [], rows: [{ a: "=1+1", b: "12.5", c: "2026-12-17" }],
    columns: [["a", "Text", "text"], ["b", "Amount", "number"], ["c", "Date", "date"]] } as any;
  const files = unzipSync(new Uint8Array(await write(sheetsOf("Evergreen", [report, { ...report, title: "Two" }])).toBuffer()));
  const text = Object.entries(files).filter(([name]) => name.endsWith(".xml")).map(([, data]) => strFromU8(data)).join("");
  const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
  expect(text).toContain("=1+1");
  expect(sheet).not.toContain("<f>");
  expect(sheet).toMatch(/<v>12\.5<\/v>/);
  expect(sheet).toMatch(/<v>46373<\/v>/); // 17 December 2026
  expect(Object.keys(files)).toContain("xl/worksheets/sheet2.xml");
});

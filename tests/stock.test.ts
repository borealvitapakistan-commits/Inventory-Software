import { expect, test } from "vitest";
import { addDays, isDay, localDay, today } from "../shared/dates.ts";
import { cost, dec, parseDec, show } from "../shared/decimal.ts";
import { INVENTORY_REPORTS, NO_FILTERS, inventoryReport, productReport } from "../shared/reports.ts";
import { itemsWithStock } from "../shared/stock.ts";
import { Client } from "./helper.ts";

test("quantities are exact", () => {
  expect(show(dec("0.1") + dec("0.2"))).toBe("0.3");
  expect(show(cost(dec("3"), dec("0.335")))).toBe("1.01");
  expect(show(dec("-12.500000"))).toBe("-12.5");
  for (const wrong of ["", ".", "NaN", "1e5", "1,000", "0.1234567", "1234567890123"]) expect(parseDec(wrong)).toBeNull();
  expect([isDay("2026-02-29"), isDay("2028-02-29"), isDay("2026-1-1")]).toEqual([false, true, false]);
  expect(localDay("2026-12-29T20:00:00Z")).toBe("2026-12-30"); // Pakistan is five hours ahead
});

test("receive, use and adjust", async () => {
  const c = new Client(), id = await c.product({ unit_price: "2.50", reorder_level: 100 });
  await c.move(id, "receive", "100.5"); await c.move(id, "consume", "0.5"); await c.move(id, "adjust", "-10", { reason: "Broken" });
  expect(itemsWithStock(await c.db())[0]).toMatchObject({ on_hand: "90", value: "225", is_low: true });
});

test("stock never goes below zero and a refusal writes nothing", async () => {
  const c = new Client(), id = await c.product();
  await c.move(id, "receive", 5);
  for (const more of [["consume", {}], ["transfer", { to_location: "New place" }]] as const) {
    const answer = await c.move(id, more[0], 6, more[1]);
    expect([answer.status, answer.rows.rows[0].quantity]).toEqual([400, "Not enough stock. Available: 5, required: 6 bottles."]);
  }
  const db = await c.db();
  expect([db.movements.length, db.locations.length]).toEqual([1, 0]);
});

test("the earliest expiry is used first, stock without a lot last", async () => {
  const c = new Client(), id = await c.product();
  await c.move(id, "receive", 10, { lot_code: "LATE", expiry_date: "2030-01-01" });
  await c.move(id, "receive", 10, { lot_code: "SOON", expiry_date: "2028-01-01" });
  await c.move(id, "receive", 10);
  await c.move(id, "consume", 15);
  expect((await c.lots(id)).sort()).toEqual([["", "", "10"], ["LATE", "", "5"]]);
});

test("a transfer keeps the total", async () => {
  const c = new Client(), id = await c.product();
  await c.move(id, "receive", 10, { lot_code: "A", location: "Store" });
  await c.move(id, "transfer", 4, { location: "store", to_location: "Shop" });
  expect((await c.lots(id)).sort()).toEqual([["A", "Shop", "4"], ["A", "Store", "6"]]);
  expect(await c.onHand(id)).toBe("10");
});

test("a double click counts once, a changed form again", async () => {
  const c = new Client(), id = await c.product();
  for (const quantity of [5, 5, 7]) expect((await c.move(id, "receive", quantity, {}, "form-1")).status).toBe(200);
  expect(await c.onHand(id)).toBe("12");
});

test("wrong stock input is refused", async () => {
  const c = new Client(), id = await c.product(), field = async (...args: [string, string | number, object?]) =>
    Object.keys((await c.move(id, ...args)).rows?.rows?.[0] ?? {});
  expect(await field("receive", 0)).toEqual(["quantity"]);
  expect(await field("receive", -1)).toEqual(["quantity"]);
  expect(await field("receive", "NaN")).toEqual(["quantity"]);
  expect(await field("receive", "")).toEqual(["quantity"]);
  expect(await field("steal", 1)).toEqual(["movement_type"]);
  expect(await field("adjust", 1)).toEqual(["reason"]);
  expect(await field("consume", 1, { lot_code: "nope" })).toEqual(["lot_code"]);
  expect(await field("receive", 1, { expiry_date: "2030-01-01" })).toEqual(["lot_code"]);
  expect(await field("receive", 1, { to_location: "x" })).toEqual(["to_location"]);
  expect(await field("transfer", 1)).toEqual(["to_location"]);
  expect(await field("receive", 1, { lot_code: "A", expiry_date: "2030-01-01" })).toEqual([]);
  expect(await field("receive", 1, { lot_code: "a", expiry_date: "2031-01-01" })).toEqual(["expiry_date"]);
  expect(await field("receive", 1, { item_id: "x" })).toEqual(["item_id"]);
});

test("product rules", async () => {
  const c = new Client(), id = await c.product({ item_code: "D3" }), other = await c.product({ item_name: "Tea" });
  expect((await c.act("products.add", { rows: [{ item_name: "x", unit_of_measure: "kg", item_code: "d3" }] })).rows.rows[0]).toHaveProperty("item_code");
  await c.move(id, "receive", 5);
  expect((await c.act("product.update", { id, values: { item_name: "D3", unit_of_measure: "kg" } })).fields).toHaveProperty("unit_of_measure");
  expect((await c.act("product.remove", { id })).message).toContain("still has 5 bottles");
  await c.move(id, "consume", 5);
  expect((await c.act("product.remove", { id })).message).toBe("Vitamin D3 archived.");
  expect((await c.move(id, "receive", 5)).rows.rows[0].item_id).toContain("archived");
  expect((await c.act("product.restore", { id })).message).toBe("Vitamin D3 restored.");
  expect((await c.act("product.remove", { id: other })).message).toBe("Tea deleted.");
  expect((await c.act("product.remove", { id: other })).status).toBe(410);
});

test("a sheet saves every row or none", async () => {
  const c = new Client(), rows = [{ item_name: "A", unit_of_measure: "kg", item_code: "1" }, { item_name: "", unit_of_measure: "kg", item_code: "1" }];
  expect((await c.act("products.add", { rows })).rows.rows).toEqual({ 1: { item_name: "Fill this in." } });
  rows[1].item_name = "B";
  expect((await c.act("products.add", { rows })).rows.rows).toEqual({ 1: { item_code: "Another product already uses this code." } });
  expect((await c.db()).items).toEqual([]);
  expect((await c.act("products.add", { rows: [] })).message).toContain("at least one row");
  rows[1].item_code = "2";
  expect((await c.act("products.add", { rows })).message).toBe("2 products saved.");
  const [a, b] = (await c.db()).items.map((i) => i.id);
  const stock = [{ item_id: a, movement_type: "receive", quantity: "10" }, { item_id: b, movement_type: "consume", quantity: "1" }];
  expect((await c.act("stock.add", { rows: stock })).status).toBe(400);
  expect((await c.db()).movements).toEqual([]);
});

test("report figures", async () => {
  const c = new Client(), id = await c.product({ item_code: "=D3", unit_price: 2, reorder_level: 50 });
  await c.move(id, "receive", 100, { lot_code: "A", location: "Store", expiry_date: addDays(today(), 10) });
  await c.move(id, "consume", 60);
  await c.move(id, "transfer", 10, { to_location: "Shop" });
  const db = await c.db(), yesterday = addDays(today(), -1);
  db.movements[0].created_at = new Date(Date.now() - 86_400_000).toISOString();
  const rows = (name: string, more = {}) => INVENTORY_REPORTS[name][1](db, { ...NO_FILTERS, ...more }).rows;
  expect(rows("stock")[0]).toMatchObject({ on_hand: "40", value: "80", status: "Low" });
  expect(rows("stock", { to: yesterday })[0].on_hand).toBe("100");
  expect(rows("low")[0].short).toBe("10");
  expect(rows("lots").map((r) => [r.days_left, r.status])).toEqual([[10, "Expiring"], [10, "Expiring"]]);
  expect(rows("period", { from: today(), to: today() })[0]).toMatchObject({ opening: "100", in: "0", out: "60", closing: "40" });
  expect(rows("movements", { from: today() })).toHaveLength(3);
  expect(rows("stock", { kind: "label" })).toEqual([]);
  const items = itemsWithStock(db);
  for (const report of [productReport(items), inventoryReport(items)]) expect(report.columns.filter(([key]) => !(key in report.rows[0]))).toEqual([]);
});

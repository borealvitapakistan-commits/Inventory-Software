import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { KINDS, PRODUCT, STOCK, blank, type Field } from "../shared/fields";
import { inventoryReport, productReport, stockStatus } from "../shared/reports";
import { brandList, hasHistory, itemsWithStock, ledger, locationNames, matches, stockByLot } from "../shared/stock";
import type { Database, Values } from "../shared/types";
import { moment } from "../shared/dates";
import { useApp, useSend, useUnsaved } from "./context";
import { ActionButton, Badge, Details, DownloadButton, EntrySheet, Fields, FormButtons, Icon, Locations, Missing, Page, Problem, Search, Table, Tabs,
  TypingHelp, day, isEmpty, money, padded, qty, usePages, useQuery } from "./ui";

const withChoices = (fields: Field[], name: string, choices: [string, string][]) => fields.map((f) => (f.name === name ? { ...f, choices } : f));
const productFields = (db: Database) => withChoices(PRODUCT, "brand_id", [["", "No brand"], ...brandList(db).map((b): [string, string] => [b.id, b.name])]);
const Code = ({ code }: { code: string }) => (code ? <code>{code}</code> : <>—</>);
const SHEET_ROWS = 10;

/** A page to add many rows at once. */
function AddSheet({ title, legend, back, fields, action, note }: { title: string; legend: string; back: [string, string]; fields: Field[]; action: string; note: string }) {
  const { db } = useApp(), go = useNavigate(), { busy, problem, send } = useSend(), empty = blank(fields);
  const [rows, setRows] = useState(() => padded([], empty, SHEET_ROWS)), filled = rows.filter((r) => !isEmpty(r.values, empty));
  useUnsaved(filled.length > 0);
  const submit = () => {
    // Empty rows go to the end, so that the errors land on the rows that were sent.
    setRows([...filled, ...rows.filter((r) => !filled.includes(r))]);
    send(action, { rows: filled.map((r) => r.values) }, () => go(back[0]));
  };
  return <Page title={title} back={back} actions={<FormButtons busy={busy} cancel={back[0]} />}>
    <TypingHelp>{note}</TypingHelp>
    <Problem message={problem.message} />
    <form className="sheet" id="sheetForm" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <EntrySheet name="rows" legend={legend} fields={fields} rows={rows} empty={empty} errors={problem.rows.rows} wide onChange={setRows} />
      <Locations names={locationNames(db)} />
    </form>
  </Page>;
}

// ---- Products: the details
export function ProductList() {
  const { db } = useApp(), [get, set] = useQuery(), show = get("show");
  const rows = itemsWithStock(db, { archived: show === "archived" }).filter((i) => (!get("kind") || i.item_kind === get("kind"))
    && matches(get("q"), i.item_name, i.item_code, i.brand, i.category, i.vendor_name));
  const [page, pager] = usePages(rows);
  return <Page title="Products" hideTitle text="Product details: names, codes, units, prices and brands." actions={<>
    <DownloadButton name="products" reports={() => [productReport(rows)]} /><Link className="button button-primary" to="/products/new"><Icon name="plus" />Add products</Link></>}>
    <Tabs tabs={[["", "In use"], ["archived", "Archived"]]} value={show} onChange={(key) => set({ show: key })} />
    <Search placeholder="Search name, code, brand, category or vendor…" kinds={KINDS} />
    <Table heads={["Code", "Product", "Kind", "Brand", "Category", "Vendor", "Unit", ["Price (USD)", "num"], ""]} empty="No products found.">{page.map((i) => <tr key={i.id}>
      <td><Code code={i.item_code} /></td><td><Link to={`/products/${i.id}`}>{i.item_name}</Link></td><td>{KINDS[i.item_kind]}</td><td>{i.brand || "—"}</td>
      <td>{i.category || "—"}</td><td>{i.vendor_name || "—"}</td><td>{i.unit_of_measure}</td><td className="num">{money(i.unit_price)}</td>
      <td className="actions-col">{i.is_active && <Link className="button button-ghost button-small" to={`/products/${i.id}/edit`}>Edit</Link>}</td></tr>)}</Table>
    {pager}
  </Page>;
}
export function ProductSheet() {
  return <AddSheet title="Add products" legend="New products" back={["/products", "Products"]} action="products.add" note="Empty rows are not saved."
    fields={productFields(useApp().db).filter((f) => f.name !== "notes")} />;
}
export function ProductDetail() {
  const { db } = useApp(), { id } = useParams(), go = useNavigate(), item = itemsWithStock(db, { archived: null }).find((i) => i.id === id);
  if (!item) return <Missing to="/products" label="Products" />;
  const verb = hasHistory(db, item.id) ? "Archive" : "Delete";
  return <Page title={item.item_name} back={["/products", "Products"]} actions={<>
    <Link className="button button-secondary" to={`/inventory/${id}`}>See stock</Link>
    {item.is_active ? <><Link className="button button-primary" to={`/products/${id}/edit`}>Edit</Link>
      <ActionButton type="product.remove" id={item.id} danger ask={`${verb} ${item.item_name}?`} done={() => go("/products")}>{verb}</ActionButton></>
      : <ActionButton type="product.restore" id={item.id}>Restore</ActionButton>}</>}>
    {!item.is_active && <p className="alert alert-warning">This product is archived.</p>}
    <div className="panel form-card"><h2>Product details</h2><Details rows={[["Code", item.item_code], ["Unit", item.unit_of_measure], ["Kind", KINDS[item.item_kind]],
      ["Brand", item.brand], ["Category", item.category], ["Vendor", item.vendor_name], ["Price per unit (USD)", money(item.unit_price)],
      ["Reorder at", qty(item.reorder_level)], ["Notes", item.notes]]} /></div>
  </Page>;
}
export function ProductEdit() {
  const { db } = useApp(), { id } = useParams(), item = db.items.find((i) => i.id === id);
  return item ? <ProductForm item={item} /> : <Missing to="/products" label="Products" />;
}
function ProductForm({ item }: { item: Values }) {
  const { db } = useApp(), go = useNavigate(), { busy, problem, send } = useSend(), back = `/products/${item.id}`;
  const [values, setValues] = useState(() => Object.fromEntries(PRODUCT.map((f) => [f.name, item[f.name]]))), [changed, setChanged] = useState(false);
  useUnsaved(changed);
  return <Page title={`Edit ${item.item_name}`} back={[back, "Back"]} actions={<FormButtons busy={busy} cancel={back} />}>
    <Problem message={problem.message} />
    <form className="panel form-card" id="sheetForm" noValidate onSubmit={(e) => { e.preventDefault(); send("product.update", { id: item.id, values }, () => go(back)); }}>
      <h2>Product details</h2>
      <Fields fields={productFields(db)} values={values} errors={problem.fields} onChange={(name, value) => { setValues({ ...values, [name]: value }); setChanged(true); }} />
    </form>
  </Page>;
}

// ---- Product Inventory: the stock
const STATUS: Record<string, string> = { Out: "out", Low: "low", Available: "available" };
export function StockList() {
  const { db } = useApp(), [get, set] = useQuery(), show = get("show");
  const rows = itemsWithStock(db).filter((i) => (!get("kind") || i.item_kind === get("kind")) && matches(get("q"), i.item_name, i.item_code, i.brand, i.category)
    && (show !== "low" || i.is_low) && (show !== "in" || i.quantity > 0n));
  const [page, pager] = usePages(rows);
  return <Page title="Product Inventory" hideTitle text="How much of each product is in stock." actions={<>
    <DownloadButton name="product-inventory" reports={() => [inventoryReport(rows)]} /><Link className="button button-primary" to="/inventory/stock-sheet"><Icon name="plus" />Stock in / out</Link></>}>
    <Tabs tabs={[["", "All products"], ["in", "In stock"], ["low", "Low stock"]]} value={show} onChange={(key) => set({ show: key })} />
    <Search placeholder="Search name, code, brand or category…" kinds={KINDS} />
    <Table heads={["Code", "Product", ["On hand", "num"], "Unit", ["Reorder at", "num"], ["Value (USD)", "num"], "Status", ""]}
      empty={<>No stock to show.{!db.items.length && <> First add your products in <Link to="/products/new">Products</Link>.</>}</>}>{page.map((i) => <tr key={i.id}>
        <td><Code code={i.item_code} /></td><td><Link to={`/inventory/${i.id}`}>{i.item_name}</Link></td><td className="num">{qty(i.on_hand)}</td><td>{i.unit_of_measure}</td>
        <td className="num">{qty(i.reorder_level)}</td><td className="num">{money(i.value)}</td><td><Badge value={STATUS[stockStatus(i)]} label={stockStatus(i)} /></td>
        <td className="actions-col"><Link className="button button-ghost button-small" to={`/inventory/${i.id}/stock`}>Stock in / out</Link></td></tr>)}</Table>
    {pager}
  </Page>;
}
export function StockSheet() {
  const { db } = useApp();
  const items = itemsWithStock(db).map((i): [string, string] => [i.id, `${i.item_name} (${i.on_hand} ${i.unit_of_measure})`]);
  return <AddSheet title="Stock in / out" legend="Stock movements" back={["/inventory", "Product Inventory"]} action="stock.add"
    note="Empty rows are not saved." fields={withChoices(STOCK, "item_id", [["", "Choose…"], ...items])} />;
}
const Lots = ({ id }: { id: string }) => <><h2>Stock by lot and location</h2>
  <Table heads={["Lot", "Location", "Expiry", ["On hand", "num"]]} empty="Nothing in stock.">{stockByLot(useApp().db, id).map((r, n) => <tr key={n}>
    <td>{r.lot_code || "—"}</td><td>{r.location_name || "—"}</td><td>{day(r.expiry_date)}</td><td className="num">{qty(r.on_hand)} {r.unit_of_measure}</td></tr>)}</Table></>;
export function StockRecord() {
  const { db } = useApp(), { id } = useParams(), item = itemsWithStock(db, { archived: null }).find((i) => i.id === id);
  if (!item) return <Missing to="/inventory" label="Product Inventory" />;
  const history = ledger(db, item.id);
  return <Page title={item.item_name} back={["/inventory", "Product Inventory"]} actions={<><Link className="button button-secondary" to={`/products/${id}`}>Product details</Link>
    {item.is_active && <Link className="button button-primary" to={`/inventory/${id}/stock`}>Stock in / out</Link>}</>}>
    {!item.is_active && <p className="alert alert-warning">This product is archived.</p>}
    <div className="panel form-card"><h2>Stock</h2>
      <Details rows={[["Code", item.item_code], ["Brand", item.brand], ["Price per unit (USD)", money(item.unit_price)],
        ["On hand", <>{qty(item.on_hand)} {item.unit_of_measure} {item.is_low && <Badge value="low" label="Low stock" />}</>],
        ["Reorder at", qty(item.reorder_level)], ["Value (USD)", money(item.value)]]} />
      <Lots id={item.id} />
      <h2>Movement history</h2>
      <Table heads={["When", "Movement", "Lot", "Location", ["Change", "num"], ["Before", "num"], ["After", "num"], "Reason"]} empty="No movements yet.">{history.slice(0, 100).map((m) => <tr key={m.id}>
        <td className="nowrap">{moment(m.created_at)}</td><td><Badge value={m.movement_type} /></td><td>{m.lot_code || "—"}</td><td>{m.location_name || "—"}</td>
        <td className="num">{qty(m.quantity_delta)}</td><td className="num">{qty(m.quantity_before)}</td><td className="num">{qty(m.quantity_after)}</td><td>{m.reason || "—"}</td></tr>)}</Table>
      {history.length > 100 && <p className="muted">The newest 100 are shown. The Movements report has them all.</p>}
    </div>
  </Page>;
}
const ONE_STOCK = STOCK.filter((f) => f.name !== "item_id");
export function StockForm() {
  const { db } = useApp(), { id } = useParams(), go = useNavigate(), { busy, problem, send } = useSend(), back = `/inventory/${id}`;
  const [values, setValues] = useState<Values>(() => blank(ONE_STOCK)), [changed, setChanged] = useState(false);
  useUnsaved(changed);
  const item = itemsWithStock(db, { archived: null }).find((i) => i.id === id);
  if (!item) return <Missing to="/inventory" label="Product Inventory" />;
  const errors = problem.rows.rows?.[0] ?? {};
  return <Page title={`Stock in / out: ${item.item_name}`} back={[back, item.item_name]} actions={<FormButtons busy={busy} cancel={back} />}>
    <Problem message={errors.item_id ?? problem.message} />
    <div className="panel form-card">
      <p className="on-hand">On hand: <strong>{qty(item.on_hand)} {item.unit_of_measure}</strong></p>
      <h2>New movement</h2>
      <form id="sheetForm" noValidate onSubmit={(e) => { e.preventDefault(); send("stock.add", { rows: [{ ...values, item_id: id }] }, () => go(back)); }}>
        <Fields fields={ONE_STOCK} values={values} errors={errors} onChange={(name, value) => { setValues({ ...values, [name]: value }); setChanged(true); }} />
        <Locations names={locationNames(db)} />
      </form>
      <Lots id={item.id} />
    </div>
  </Page>;
}

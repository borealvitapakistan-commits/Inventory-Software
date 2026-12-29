import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { moment } from "../shared/dates";
import type { Field } from "../shared/fields";
import type { Kind, Report } from "../shared/reports";
import type { Errors, RowErrors, Values } from "../shared/types";
import { ApiError } from "./api";
import { useApp, useCompany } from "./context";
import { downloadExcel } from "./excel";

// ---- how values look
const grouped = (value: any, least: number, most: number) =>
  value === null || value === undefined || value === "" ? "—"
    : Number(value).toLocaleString("en-US", { minimumFractionDigits: least, maximumFractionDigits: most });
export const qty = (value: any) => grouped(value, 0, 4);
export const money = (value: any) => grouped(value, 2, 2);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const day = (value?: string | null) =>
  value ? `${Number(value.slice(8, 10))} ${MONTHS[Number(value.slice(5, 7)) - 1]} ${value.slice(0, 4)}` : "—";
export function clock(value?: string | null) {
  if (!value) return "";
  const hour = Number(value.slice(0, 2));
  return `${hour % 12 || 12}:${value.slice(3, 5)} ${hour < 12 ? "AM" : "PM"}`;
}

export const Badge = ({ value, label }: { value: string; label?: string }) =>
  <span className={`badge badge-${value.toLowerCase().replaceAll(" ", "_")}`}>{label ?? value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ")}</span>;

const ICONS: Record<string, ReactNode> = {
  box: <><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z" /><path d="m3 8 9 5 9-5" /><path d="M12 13v8" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  leaf: <><path d="M20 4C8 2 2 9 6 16s16 3 14-12Z" /><path d="M4 21 15 10" /></>,
  tag: <><path d="M3 4v7l9 9 8-8-9-9H4a1 1 0 0 0-1 1Z" /><path d="M7.5 7.5h.01" /></>,
  file: <><path d="M6 3h8l5 5v13H6z" /><path d="M14 3v5h5M9 13h7M9 17h5" /></>,
  download: <path d="M12 4v12m-5-5 5 5 5-5M4 16v4h16v-4" />,
};
export const Icon = ({ name }: { name: string }) =>
  <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>;

// ---- page parts
export function Page({ title, hideTitle, text, back, actions, children }: {
  title: string; hideTitle?: boolean; text?: string; back?: [to: string, label: string]; actions?: ReactNode; children: ReactNode;
}) {
  return <>
    <title>{`${title} · Inventory Software · ${useCompany().name}`}</title>
    <header className="page-header">
      <div>{back && <Link className="back-link" to={back[0]}>← {back[1]}</Link>}
        <h1 className={hideTitle ? "sr-only" : ""}>{title}</h1>{text && <p>{text}</p>}</div>
      <div className="page-actions">{actions}</div>
    </header>
    {children}
  </>;
}
export const Missing = ({ to, label }: { to: string; label: string }) =>
  <Page title="Not found" back={[to, label]}><p className="alert alert-warning">This record no longer exists.</p></Page>;

export function DownloadButton({ name, reports, label = "Download Excel", what }: { name: string; reports: () => Report[]; label?: string; what?: string }) {
  const company = useCompany(), { notify } = useApp(), [busy, setBusy] = useState(false);
  const click = async () => {
    setBusy(true);
    try { await downloadExcel(name, company.name, ...reports()); }
    catch (error) { console.error(error); notify("The Excel file could not be made. Reload the page and try again.", false); }
    setBusy(false);
  };
  return <button type="button" className="button button-secondary" disabled={busy} onClick={click} aria-label={what && `${label}: ${what}`}><Icon name="download" />{label}</button>;
}
export const PrintButton = () => <button className="button button-secondary" type="button" onClick={() => window.print()}>Print / PDF</button>;

/** A button that changes something at once. */
export function ActionButton({ type, id, ask, danger, small, children, done }: {
  type: string; id: string; ask?: string; danger?: boolean; small?: boolean; children: ReactNode; done?: () => void;
}) {
  const { run, notify } = useApp(), [busy, setBusy] = useState(false);
  const click = async () => {
    if (ask && !window.confirm(ask)) return;
    setBusy(true);
    try { await run(type, { id }); done?.(); }
    catch (error) { if (!(error instanceof ApiError)) throw error; notify(error.message, false); }
    setBusy(false);
  };
  return <button type="button" disabled={busy} onClick={click}
    className={`button ${danger ? "button-ghost danger" : "button-primary"}${small ? " button-small" : ""}`}>{children}</button>;
}

/** Search, tab and page kept in the address, so Back and reload keep them. */
export function useQuery(): [(name: string) => string, (changes: Record<string, string>) => void] {
  const [params, setParams] = useSearchParams();
  return [(name) => params.get(name) ?? "", (changes) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (!("page" in changes)) next.delete("page");
    for (const [key, value] of Object.entries(changes)) value ? next.set(key, value) : next.delete(key);
    return next;
  }, { replace: true })];
}
export function Tabs({ tabs, value, onChange }: { tabs: [string, string][]; value: string; onChange: (key: string) => void }) {
  return <nav className="list-tabs">{tabs.map(([key, label]) =>
    <a key={key} href="#" className={key === value ? "active" : ""} aria-current={key === value ? "page" : undefined}
      onClick={(e) => { e.preventDefault(); onChange(key); }}>{label}</a>)}</nav>;
}
export function Search({ placeholder, kinds, dates }: { placeholder: string; kinds?: Record<string, string>; dates?: boolean }) {
  const [get, set] = useQuery(), used = ["q", "kind", "from", "to"].some((name) => get(name));
  return <form className="toolbar" onSubmit={(e) => e.preventDefault()}>
    <input type="search" value={get("q")} placeholder={placeholder} aria-label="Search" onChange={(e) => set({ q: e.target.value })} />
    {kinds && <select aria-label="Kind" value={get("kind")} onChange={(e) => set({ kind: e.target.value })}>
      <option value="">All kinds</option>{Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}
    {dates && <><label>From <input type="date" value={get("from")} onChange={(e) => set({ from: e.target.value })} /></label>
      <label>To <input type="date" value={get("to")} onChange={(e) => set({ to: e.target.value })} /></label></>}
    {used && <button type="button" className="button button-ghost" onClick={() => set({ q: "", kind: "", from: "", to: "" })}>Clear</button>}
  </form>;
}
const PAGE = 50;
/** The rows of this page, and the links to the others. */
export function usePages<T>(rows: T[]): [T[], ReactNode] {
  const [get, set] = useQuery(), pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(get("page"))) || 1));
  const go = (n: number, label: string) => <button type="button" className="button button-ghost button-small" onClick={() => set({ page: String(n) })}>{label}</button>;
  return [rows.slice((page - 1) * PAGE, page * PAGE), pages > 1 && <nav className="pagination no-print" aria-label="Pages">
    {page > 1 && go(page - 1, "← Previous")}<span className="muted">Page {page} of {pages}</span>{page < pages && go(page + 1, "Next →")}</nav>];
}

export function Table({ heads, empty, children }: { heads: (string | [string, "num"])[]; empty: ReactNode; children: ReactNode[] }) {
  return <div className="table-wrap"><table className="table">
    <thead><tr>{heads.map((h, n) => <th key={n} className={Array.isArray(h) ? "num" : ""}>{(Array.isArray(h) ? h[0] : h) || <span className="sr-only">Actions</span>}</th>)}</tr></thead>
    <tbody>{children.length ? children : <tr><td colSpan={heads.length} className="empty">{empty}</td></tr>}</tbody>
  </table></div>;
}
export const Details = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="detail-grid">{rows.map(([label, value]) =>
  <div key={label} className={label === "Notes" ? "field-wide" : ""}><dt>{label}</dt><dd style={{ whiteSpace: "pre-line" }}>{value || "—"}</dd></div>)}</dl>;

export function SheetHead({ heading }: { heading: string }) {
  const c = useCompany();
  return <div className="sheet-head" style={{ borderColor: c.color }}>
    <div className="sheet-brand">{c.logo && <img src={c.logo} alt="" />}<div><strong>{c.name}</strong>{c.address && <span>{c.address}</span>}{c.contact && <span>{c.contact}</span>}</div></div>
    <h2>{heading}</h2>
  </div>;
}

function shown(value: any, kind: Kind): ReactNode {
  if (kind === "number") return qty(value);
  if (kind === "money") return money(value);
  if (kind === "date") return day(value);
  if (kind === "badge") return <Badge value={value} />;
  return value || "—";
}
/** A report as a sheet, on the screen and on paper. All its rows are printed. */
export function ReportSheet({ report, period }: { report: Report; period: string }) {
  const num = (kind: Kind) => (kind === "number" || kind === "money" ? "num" : "");
  return <div className="sheet">
    <SheetHead heading={report.title} />
    <p className="muted">{[report.title, period, `generated ${moment(new Date())}`, report.note].filter(Boolean).join(" · ")}</p>
    <h3 className="sheet-bar">01 Summary</h3>
    <div className="sheet-scroll"><table className="sheet-grid sheet-stats">
      <thead><tr>{report.summary.map(([label]) => <th key={label}>{label}</th>)}</tr></thead>
      <tbody><tr>{report.summary.map(([label, value, kind]) => <td key={label}>{shown(value, kind)}</td>)}</tr></tbody></table></div>
    <h3 className="sheet-bar">02 {report.title}</h3>
    <div className="table-wrap"><table className="table">
      <thead><tr>{report.columns.map(([key, label, kind]) => <th key={key} className={num(kind)}>{label}</th>)}</tr></thead>
      <tbody>{report.rows.length ? report.rows.map((row, n) => <tr key={n}>{report.columns.map(([key, , kind]) => <td key={key} className={num(kind)}>{shown(row[key], kind)}</td>)}</tr>)
        : <tr><td colSpan={report.columns.length} className="empty">No records found.</td></tr>}</tbody>
    </table></div>
  </div>;
}

// ---- forms
export const Problem = ({ message }: { message: string }) => (message ? <div className="form-errors" role="alert"><p>{message}</p></div> : null);
export function FormButtons({ busy, form = "sheetForm", cancel }: { busy: boolean; form?: string; cancel: string }) {
  return <><button className="button button-primary" type="submit" form={form} disabled={busy}>{busy ? "Saving…" : "Save"}</button><Link className="button button-ghost" to={cancel}>Cancel</Link></>;
}

export function Input({ f, id, value, onChange }: { f: Field; id: string; value: any; onChange: (value: any) => void }) {
  const common = { id, "aria-label": f.label, value: value ?? "", onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  if (f.type === "checkbox") return <input type="checkbox" id={id} checked={value === true} onChange={(e) => onChange(e.target.checked)} />;
  if (f.type === "select") return <select {...common}>{f.choices?.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>;
  if (f.type === "textarea") return <textarea {...common} rows={3} maxLength={f.max} />;
  if (f.type === "time") common.value = common.value.slice(0, 5);
  const plain = !f.type || f.type === "email" || f.type === "url";
  return <input {...common} type={f.type ?? "text"} step={f.type === "number" ? "any" : undefined} maxLength={plain ? (f.max ?? 200) : undefined} list={f.list} />;
}

/** Labels over boxes. */
export function Fields({ fields, values, errors, onChange }: { fields: Field[]; values: Values; errors: Errors; onChange: (name: string, value: any) => void }) {
  return <div className="form-grid">{fields.map((f) => {
    const id = `id_${f.name}`, input = <Input f={f} id={id} value={values[f.name]} onChange={(value) => onChange(f.name, value)} />;
    return <div key={f.name} className={`field${f.type === "textarea" || f.type === "checkbox" ? " field-wide" : ""}${errors[f.name] ? " has-error" : ""}`}>
      {f.type === "checkbox" ? <label className="check">{input} {f.label}</label> : <><label htmlFor={id}>{f.label}{f.required && " *"}</label>{input}</>}
      {f.help && <small className="help">{f.help}</small>}
      {errors[f.name] && <small className="error">{errors[f.name]}</small>}
    </div>;
  })}</div>;
}

export interface SheetRow { key: number; values: Values }
let nextKey = 0;
export const sheetRow = (values: Values): SheetRow => ({ key: nextKey++, values });
/** The rows, with empty ones to write in, like a paper form. */
export const padded = (rows: Values[], empty: Values, count: number) =>
  [...rows, ...Array.from({ length: Math.max(0, count - rows.length) }, () => ({ ...empty }))].map(sheetRow);
export const isEmpty = (values: Values, empty: Values) => Object.keys(values).every((k) => (values[k] || "") === (empty[k] || ""));

/** A grid to type in like Excel: Enter goes down, Ctrl + D copies the cell above. */
export function EntrySheet({ legend, name, fields, rows, empty, errors = {}, wide, onChange }: {
  legend: string; name: string; fields: Field[]; rows: SheetRow[]; empty: Values; errors?: RowErrors; wide?: boolean; onChange: (rows: SheetRow[]) => void;
}) {
  const set = (n: number, field: string, value: any) => onChange(rows.map((r, i) => (i === n ? { ...r, values: { ...r.values, [field]: value } } : r)));
  const cellId = (n: number, field: string) => `${name}-${n}-${field}`;
  const keys = (event: KeyboardEvent, n: number, field: string) => {
    if (event.key === "Enter") {
      event.preventDefault(); // Enter must not send the half-filled form
      document.getElementById(cellId(event.shiftKey ? n - 1 : n + 1, field))?.focus();
    } else if (event.ctrlKey && event.key.toLowerCase() === "d") {
      event.preventDefault();
      if (n) set(n, field, rows[n - 1].values[field]);
    }
  };
  return <section>
    <h3 className="sheet-bar">{legend}</h3>
    <div className="sheet-scroll"><table className={`sheet-grid ${wide ? "wide" : "log-grid"}`}>
      <thead><tr>{fields.map((f) => <th key={f.name} title={f.help}>{f.label}{f.required && " *"}</th>)}<th className="row-tools"><span className="sr-only">Remove</span></th></tr></thead>
      <tbody>{rows.map((row, n) => <tr key={row.key}>
        {fields.map((f) => { const error = errors[n]?.[f.name]; return <td key={f.name} className={error ? "has-error" : ""} onKeyDown={(e) => keys(e, n, f.name)}>
          <Input f={f} id={cellId(n, f.name)} value={row.values[f.name]} onChange={(value) => set(n, f.name, value)} />{error && <small className="error">{error}</small>}</td>; })}
        <td className="row-tools"><button type="button" aria-label="Remove row" title="Remove row" onClick={() => onChange(rows.filter((r) => r !== row))}>×</button></td>
      </tr>)}</tbody>
    </table></div>
    <button type="button" className="button button-ghost button-small" onClick={() => onChange([...rows, sheetRow({ ...empty })])}>+ Add row</button>
  </section>;
}
export const TypingHelp = ({ children }: { children: ReactNode }) =>
  <p className="muted">Type in the cells like in Excel: <strong>Tab</strong> goes right, <strong>Enter</strong> goes down, <strong>Ctrl + D</strong> copies the cell above. {children}</p>;
export const Locations = ({ names }: { names: string[] }) => <datalist id="locations">{names.map((n) => <option key={n} value={n} />)}</datalist>;

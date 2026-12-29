import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { today } from "../shared/dates";
import { ACTIVITY, KINDS, LOG, READING, STANDARD_ACTIVITIES, blank, type Field } from "../shared/fields";
import { CLEANING_REPORTS, INVENTORY_REPORTS, NO_FILTERS, type Builder } from "../shared/reports";
import { logList, matches } from "../shared/stock";
import type { CleaningLog, Database, Values } from "../shared/types";
import { useApp, useSend, useUnsaved } from "./context";
import { ActionButton, Badge, DownloadButton, EntrySheet, FormButtons, Icon, Input, Missing, Page, PrintButton, Problem, ReportSheet, Search, SheetHead, Table, Tabs,
  TypingHelp, clock, day, isEmpty, padded, qty, usePages, useQuery } from "./ui";

export const allReports = (db: Database, reports: Record<string, [string, Builder]>, ids?: string[]) =>
  Object.values(reports).map(([, build]) => build(db, { ...NO_FILTERS, ids }));

function ReportPage({ title, text, reports, kinds, extra, cleaning }: {
  title: string; text: string; reports: Record<string, [string, Builder]>; kinds?: Record<string, string>; extra?: React.ReactNode; cleaning?: boolean;
}) {
  const { db } = useApp(), go = useNavigate(), [get, set] = useQuery(), tab = Object.hasOwn(reports, get("tab")) ? get("tab") : Object.keys(reports)[0];
  const filters = { q: get("q"), kind: get("kind"), from: get("from"), to: get("to") }, wrong = !!filters.from && !!filters.to && filters.from > filters.to;
  const report = reports[tab][1](db, wrong ? { ...filters, from: "", to: "" } : filters);
  const tabs = Object.entries(reports).map(([key, [label]]): [string, string] => [key, label]);
  const period = wrong ? "" : [filters.from && `from ${day(filters.from)}`, filters.to && `to ${day(filters.to)}`, filters.q && `“${filters.q}”`].filter(Boolean).join(" · ");
  return <Page title={title} hideTitle text={text} actions={<>{extra}<PrintButton /><DownloadButton name={`${tab}-report`} reports={() => [report]} /></>}>
    <Tabs tabs={cleaning ? [...tabs, ["logs", "Log sheets"]] : tabs} value={tab} onChange={(key) => (key === "logs" ? go("/cleaning/logs") : set({ tab: key }))} />
    {wrong && <Problem message="The from date is after the to date. Showing all dates." />}
    <Search placeholder="Search…" kinds={kinds} dates />
    <ReportSheet report={report} period={period} />
  </Page>;
}
export const InventoryReports = () => <ReportPage title="Inventory Reports" text="View, print, save as PDF or download for Excel." reports={INVENTORY_REPORTS} kinds={KINDS} />;
const AddLog = () => <Link className="button button-primary" to="/cleaning/logs/new"><Icon name="plus" />Add cleaning log</Link>;
export const CleaningReports = () => <ReportPage title="Cleaning Reports" text="Room cleaning, temperature and humidity records." reports={CLEANING_REPORTS} cleaning extra={<AddLog />} />;

export function LogList() {
  const { db } = useApp(), go = useNavigate(), [get] = useQuery();
  const rows = logList(db).filter((l) => matches(get("q"), l.room, l.reviewed_by, l.log_date)), [page, pager] = usePages(rows);
  return <Page title="Cleaning Reports" hideTitle text="Daily room cleaning, temperature and humidity records." actions={<>
    <DownloadButton name="cleaning-logs" reports={() => allReports(db, CLEANING_REPORTS, rows.map((l) => l.id))} /><AddLog /></>}>
    <Tabs tabs={[["cleaning", "Cleaning log report"], ["environment", "Environmental monitoring"], ["logs", "Log sheets"]]} value="logs" onChange={(key) => key !== "logs" && go(`/cleaning?tab=${key}`)} />
    <Search placeholder="Search room, reviewer or date…" />
    <Table heads={["Date", "Room / area", ["Activities", "num"], ["Readings", "num"], "Reviewed by", "Review", ""]} empty="No cleaning logs found.">{page.map((l) => <tr key={l.id}>
      <td>{day(l.log_date)}</td><td><Link to={`/cleaning/logs/${l.id}`}>{l.room}</Link></td><td className="num">{l.activities.length}</td><td className="num">{l.readings.length}</td>
      <td>{l.reviewed_by || "—"}</td><td><Badge value={l.review_signed ? "signed" : "not_signed"} /></td>
      <td className="actions-col"><Link className="button button-ghost button-small" to={`/cleaning/logs/${l.id}/edit`}>Edit</Link>
        <ActionButton type="log.delete" id={l.id} danger small ask={`Delete the log of ${l.room}, ${l.log_date}?`}>Delete</ActionButton></td></tr>)}</Table>
    {pager}
  </Page>;
}

const READING_ROWS = 5; // printed on the paper form
const fill = <T,>(rows: T[], count: number): Partial<T>[] => [...rows, ...Array.from({ length: Math.max(0, count - rows.length) }, () => ({}))];
/** The filled-in paper form: printed rows that were not done stay blank. */
export function LogDetail() {
  const { db } = useApp(), { id } = useParams(), log = db.cleaning_logs.find((l) => l.id === id);
  if (!log) return <Missing to="/cleaning/logs" label="Log sheets" />;
  const done = log.activities.map((a) => a.activity);
  const activities = [...log.activities, ...STANDARD_ACTIVITIES.filter((name) => !done.includes(name)).map((activity) => ({ activity }))] as Partial<CleaningLog["activities"][0]>[];
  const heads = (labels: string[]) => <thead><tr>{labels.map((label) => <th key={label}>{label}</th>)}</tr></thead>;
  return <Page title={`${log.room}, ${day(log.log_date)}`} back={["/cleaning/logs", "Log sheets"]} actions={<>
    <DownloadButton name={`cleaning-log-${log.log_date}`} reports={() => allReports(db, CLEANING_REPORTS, [log.id])} /><PrintButton /><Link className="button button-primary" to={`/cleaning/logs/${id}/edit`}>Edit</Link></>}>
    <div className="sheet"><SheetHead heading="Cleaning & Environmental Log" />
      <div className="sheet-line"><b>Room / Area:</b><div className="sheet-value">{log.room}</div><b>Date:</b><div className="sheet-value">{day(log.log_date)}</div></div>
      <h3 className="sheet-bar">01 Room cleaning &amp; sanitation</h3>
      <div className="sheet-scroll"><table className="sheet-grid log-grid">{heads(["Room Cleaning Activity", "Start Time", "End Time", "Cleaned By / Signature", "Checked By / Signature", "Remarks / Corrective Action"])}
        <tbody>{activities.map((a, n) => <tr key={n}><td>{a.activity}</td><td>{clock(a.start_time)}</td><td>{clock(a.end_time)}</td><td>{a.cleaned_by}</td><td>{a.checked_by}</td><td>{a.remarks}</td></tr>)}</tbody></table></div>
      <h3 className="sheet-bar">02 Environmental monitoring</h3>
      <div className="sheet-scroll"><table className="sheet-grid log-grid">{heads(["Reading Time", "Temperature (°C)", "Humidity (% RH)", "Recorded By / Signature", "Verified By / Signature", "Remarks / Corrective Action"])}
        <tbody>{fill(log.readings, READING_ROWS).map((r, n) => <tr key={n}><td>{clock(r.reading_time)}</td><td>{r.temperature_c && qty(r.temperature_c)}</td><td>{r.humidity_percent && `${qty(r.humidity_percent)}%`}</td><td>{r.recorded_by}</td><td>{r.verified_by}</td><td>{r.remarks}</td></tr>)}</tbody></table></div>
      <div className="sheet-line"><b>Reviewed By:</b><div className="sheet-value">{log.reviewed_by}</div><b>Signature:</b><div className="sheet-value">{log.review_signed && "Signed"}</div><b>Date:</b><div className="sheet-value">{log.reviewed_on && day(log.reviewed_on)}</div></div>
    </div>
  </Page>;
}

export const LogNew = () => <LogForm />;
export function LogEdit() {
  const { db } = useApp(), { id } = useParams(), log = db.cleaning_logs.find((l) => l.id === id);
  return log ? <LogForm log={log} /> : <Missing to="/cleaning/logs" label="Log sheets" />;
}
const field = (name: string): Field => LOG.find((f) => f.name === name)!;
function LogForm({ log }: { log?: CleaningLog }) {
  const go = useNavigate(), { busy, problem, send } = useSend(), noActivity = blank(ACTIVITY), noReading = blank(READING), back = log ? `/cleaning/logs/${log.id}` : "/cleaning/logs";
  const [values, setValues] = useState<Values>(() => (log ? Object.fromEntries(LOG.map((f) => [f.name, log[f.name as keyof CleaningLog]])) : { ...blank(LOG), log_date: today() }));
  const [activities, setActivities] = useState(() => padded(log?.activities ?? STANDARD_ACTIVITIES.map((activity) => ({ ...noActivity, activity })), noActivity, 0));
  const [readings, setReadings] = useState(() => padded(log?.readings ?? [], noReading, READING_ROWS)), [changed, setChanged] = useState(false);
  useUnsaved(changed);
  const edit = <T,>(set: (value: T) => void) => (value: T) => { set(value); setChanged(true); };
  // Rows that are not sent are left out here too, so that the errors land on the right rows.
  const submit = () => {
    const printed = (r: Values) => !log && STANDARD_ACTIVITIES.includes(r.activity) && isEmpty({ ...r, activity: "" }, noActivity);
    const doneRows = activities.filter((r) => !printed(r.values) && !isEmpty(r.values, noActivity)), read = readings.filter((r) => !isEmpty(r.values, noReading));
    setActivities([...doneRows, ...activities.filter((r) => !doneRows.includes(r))]);
    setReadings([...read, ...readings.filter((r) => !read.includes(r))]);
    send("log.save", { id: log?.id, values, activities: doneRows.map((r) => r.values), readings: read.map((r) => r.values) }, () => go(back));
  };
  const cell = (name: string) => { const f = field(name); return <div className={`sheet-value${problem.fields[name] ? " has-error" : ""}`}>
    <Input f={f} id={`id_${name}`} value={values[name]} onChange={(value) => edit(setValues)({ ...values, [name]: value })} />{problem.fields[name] && <small className="error">{problem.fields[name]}</small>}</div>; };
  return <Page title={log ? "Edit cleaning log" : "Add cleaning log"} back={[back, log ? "Back" : "Log sheets"]} actions={<FormButtons busy={busy} cancel={back} />}>
    <TypingHelp>Leave a row empty if it was not done.</TypingHelp>
    <Problem message={problem.message} />
    <form className="sheet" id="sheetForm" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <SheetHead heading="Cleaning & Environmental Log" />
      <div className="sheet-line"><label htmlFor="id_room">Room / Area: *</label>{cell("room")}<label htmlFor="id_log_date">Date: *</label>{cell("log_date")}</div>
      <EntrySheet name="activities" legend="01 Room cleaning & sanitation" fields={ACTIVITY} rows={activities} empty={noActivity} errors={problem.rows.activities} onChange={edit(setActivities)} />
      <EntrySheet name="readings" legend="02 Environmental monitoring" fields={READING} rows={readings} empty={noReading} errors={problem.rows.readings} onChange={edit(setReadings)} />
      <div className="sheet-line"><label htmlFor="id_reviewed_by">Reviewed By:</label>{cell("reviewed_by")}
        <label htmlFor="id_review_signed">Signature:</label><div className="sheet-value sheet-check"><Input f={field("review_signed")} id="id_review_signed" value={values.review_signed} onChange={(value) => edit(setValues)({ ...values, review_signed: value })} /> Signed</div>
        <label htmlFor="id_reviewed_on">Date:</label>{cell("reviewed_on")}</div>
    </form>
  </Page>;
}

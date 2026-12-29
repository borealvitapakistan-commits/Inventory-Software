import { moment } from "../shared/dates";
import type { Kind, Report } from "../shared/reports";
import { download } from "./api";

const EDGE = { borderColor: "#A9B0B8", borderStyle: "thin" } as const;

function cell(value: any, kind: Kind): any {
  if (value === null || value === undefined || value === "") return { ...EDGE };
  if (kind === "number") return { ...EDGE, type: Number, value: Number(value), format: "#,##0.####" };
  if (kind === "money") return { ...EDGE, type: Number, value: Number(value), format: "#,##0.00" };
  if (kind === "date") return { ...EDGE, type: Date, value: new Date(`${value}T00:00:00Z`), format: "d mmm yyyy" };
  return { ...EDGE, type: String, value: String(value), wrap: true, alignVertical: "top" };
}

/** Each report as a sheet: title, when, an empty row, headings, rows. */
export const sheetsOf = (company: string, reports: Report[], now = moment(new Date())) => reports.map((report) => ({
  sheet: report.title.slice(0, 31), // Excel allows 31 letters
  orientation: "landscape" as const,
  stickyRowsCount: 4,
  columns: report.columns.map(([key, label, kind]) => ({
    width: Math.min(45, Math.max(label.length, kind === "date" ? 11 : 0, ...report.rows.slice(0, 2000).map((r) => String(r[key] ?? "").length))) + 4,
  })),
  data: [
    [{ type: String, value: `${company} - ${report.title}`, fontWeight: "bold", fontSize: 14 }],
    [{ type: String, value: `Downloaded ${now}. ${report.note ?? ""}`.trim() }],
    [],
    report.columns.map(([, label]) => ({ ...EDGE, type: String, value: label, fontWeight: "bold", textColor: "#FFFFFF", backgroundColor: "#3D4045" })),
    ...report.rows.map((row) => report.columns.map(([key, , kind]) => cell(row[key], kind))),
  ] as any[],
}));

export async function downloadExcel(name: string, company: string, ...reports: Report[]) {
  const { default: write } = await import("write-excel-file/browser");
  const file = await write(sheetsOf(company, reports)).toBlob();
  download(file, `${name}-${moment(new Date()).replace(/[-:]/g, "").replace(" ", "-")}.xlsx`);
}

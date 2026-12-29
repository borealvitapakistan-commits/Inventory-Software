import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { moment } from "../shared/dates";
import { BRAND, blank } from "../shared/fields";
import { brandReport } from "../shared/reports";
import { address, brandList } from "../shared/stock";
import type { Brand, Values } from "../shared/types";
import { ApiError, call, download } from "./api";
import { useApp, useSend, useUnsaved } from "./context";
import { ActionButton, Badge, DownloadButton, Fields, FormButtons, Icon, Missing, Page, Problem, Table } from "./ui";

export function BrandList() {
  const { db } = useApp();
  return <Page title="Brands" hideTitle text="Brand details and logos." actions={<><DownloadButton name="brands" reports={() => [brandReport(db)]} />
    <Link className="button button-primary" to="/brands/new"><Icon name="plus" />Add brand</Link></>}>
    <Table heads={["Logo", "Brand", "Contact", "Address", "Colour", ""]} empty="No brands yet.">{brandList(db).map((b) => <tr key={b.id}>
      <td>{b.logo ? <img className="brand-logo" src={`/api/logo/${b.logo}`} alt={`${b.name} logo`} /> : "—"}</td>
      <td><Link to={`/brands/${b.id}/edit`}>{b.name}</Link> {b.is_company && <Badge value="active" label="Company brand" />}{b.short_name && <><br /><span className="muted">{b.short_name}</span></>}</td>
      <td>{[b.contact_name, b.phone].filter(Boolean).map((text) => <div key={text}>{text}</div>)}{b.email && <div><a href={`mailto:${b.email}`}>{b.email}</a></div>}
        {b.website && <div><a href={b.website} target="_blank" rel="noopener noreferrer">{b.website}</a></div>}{!b.contact_name && !b.phone && !b.email && !b.website && "—"}</td>
      <td>{address(b) || "—"}</td><td><span className="swatch" style={{ background: b.brand_color }} /> {b.brand_color}</td>
      <td className="actions-col"><Link className="button button-ghost button-small" to={`/brands/${b.id}/edit`}>Edit</Link>
        {!b.is_company && <ActionButton type="brand.delete" id={b.id} danger small ask={`Delete ${b.name}?`}>Delete</ActionButton>}</td></tr>)}</Table>
  </Page>;
}

/** The picture as a PNG of at most 600 × 600. */
async function smallPng(file: File): Promise<string> {
  const image = await createImageBitmap(file), size = Math.min(1, 600 / Math.max(image.width, image.height)), canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * size));
  canvas.height = Math.max(1, Math.round(image.height * size));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png").split(",")[1];
}

export const BrandNew = () => <BrandForm />;
export function BrandEdit() {
  const { db } = useApp(), { id } = useParams(), brand = db.brands.find((b) => b.id === id);
  return brand ? <BrandForm brand={brand} /> : <Missing to="/brands" label="Brands" />;
}
function BrandForm({ brand }: { brand?: Brand }) {
  const go = useNavigate(), { busy, problem, send } = useSend(), [changed, setChanged] = useState(false), [remove, setRemove] = useState(false);
  const [values, setValues] = useState<Values>(() => (brand ? Object.fromEntries(BRAND.map((f) => [f.name, brand[f.name as keyof Brand]])) : blank(BRAND)));
  const [logo, setLogo] = useState(""), [logoError, setLogoError] = useState("");
  useUnsaved(changed);
  const choose = async (file?: File) => {
    setLogo(""); setLogoError(""); setChanged(true);
    if (!file) return;
    try { setLogo(await smallPng(file)); setRemove(false); } catch { setLogoError("Choose a picture: PNG, JPG or WebP."); }
  };
  const shown = logo ? `data:image/png;base64,${logo}` : brand?.logo && !remove ? `/api/logo/${brand.logo}` : "", error = logoError || problem.fields.logo;
  return <Page title={brand ? `Edit ${brand.name}` : "New brand"} back={["/brands", "Brands"]} actions={<FormButtons busy={busy} cancel="/brands" />}>
    <Problem message={problem.message} />
    <form className="panel form-card" id="sheetForm" noValidate onSubmit={(e) => { e.preventDefault(); if (!logoError) send("brand.save", { id: brand?.id, values, logo_data: logo || undefined, remove_logo: remove }, () => go("/brands")); }}>
      <h2>Logo</h2>
      <div className={`logo-field${error ? " has-error" : ""}`}>{shown && <img src={shown} alt="Logo" />}
        <div className="field"><label htmlFor="id_logo">Logo</label><input type="file" id="id_logo" accept="image/png,image/jpeg,image/webp" onChange={(e) => choose(e.target.files?.[0])} />
          <small className="help">PNG, JPG or WebP. A PNG with a transparent background looks best.</small>{error && <small className="error">{error}</small>}
          {brand?.logo && !logo && <label className="check"><input type="checkbox" checked={remove} onChange={(e) => { setRemove(e.target.checked); setChanged(true); }} /> Remove the logo</label>}</div></div>
      <h2>Brand details</h2>
      <Fields fields={BRAND} values={values} errors={problem.fields} onChange={(name, value) => { setValues({ ...values, [name]: value }); setChanged(true); }} />
    </form>
  </Page>;
}

async function saveBackup() {
  const file = new Blob([JSON.stringify(await call("backup"))], { type: "application/json" });
  download(file, `inventory-backup-${moment(new Date()).replace(/[-:]/g, "").replace(" ", "-")}.json`);
}
export function BackupPage() {
  const { replace, notify } = useApp(), [busy, setBusy] = useState(false), [file, setFile] = useState<File>();
  const work = async (job: () => Promise<void>) => {
    setBusy(true);
    try { await job(); } catch (error) { if (!(error instanceof ApiError)) throw error; notify(error.message, false); }
    setBusy(false);
  };
  const restore = async () => {
    if (!file || !window.confirm(`Replace ALL data with the backup “${file.name}”? Your present data is downloaded first.`)) return;
    await saveBackup();
    const packed = await new Response(file.stream().pipeThrough(new CompressionStream("gzip"))).blob();
    const { message, db } = await call("backup", packed);
    replace(db);
    notify(message);
  };
  return <Page title="Backup" back={["/", "Home"]} text="Keep your own copy of all data: products, stock, cleaning logs, brands and logos.">
    <div className="panel form-card"><h2>Download a backup</h2><p className="muted">Do this every week and keep the file somewhere safe.</p>
      <button type="button" className="button button-primary" disabled={busy} onClick={() => work(saveBackup)}><Icon name="download" />Download backup</button></div>
    <div className="panel form-card"><h2>Restore a backup</h2><p className="muted">This replaces everything in the software with what is in the file.</p>
      <div className="toolbar"><input type="file" aria-label="Backup file" accept=".json,application/json" onChange={(e) => setFile(e.target.files?.[0])} />
        <button type="button" className="button button-secondary" disabled={busy || !file} onClick={() => work(restore)}>Restore</button></div></div>
  </Page>;
}

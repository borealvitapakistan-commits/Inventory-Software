import { Component, StrictMode, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { today } from "../shared/dates";
import { CLEANING_REPORTS, INVENTORY_REPORTS, brandReport, expiringLots, inventoryReport, productReport, type Report } from "../shared/reports";
import { itemsWithStock, total } from "../shared/stock";
import type { Database } from "../shared/types";
import { ApiError, act, call } from "./api";
import { BackupPage, BrandEdit, BrandList, BrandNew } from "./brands";
import { AppContext, useApp, useCompany, type App, type Notice } from "./context";
import { ProductDetail, ProductEdit, ProductList, ProductSheet, StockForm, StockList, StockRecord, StockSheet } from "./products";
import { CleaningReports, InventoryReports, LogDetail, LogEdit, LogList, LogNew, allReports } from "./reports";
import { DownloadButton, Icon, money } from "./ui";
import "./theme.css";
import "./app.css";

const MODULES: { path: string; title: string; text: string; icon: string; add?: string; figures: (db: Database) => [string, string | number][]; reports: (db: Database) => Report[] }[] = [
  { path: "/products", title: "Products", text: "Names, codes, units, prices and brands", icon: "tag", add: "/products/new",
    figures: (db) => [["Products", itemsWithStock(db).length]], reports: (db) => [productReport(itemsWithStock(db))] },
  { path: "/inventory", title: "Product Inventory", text: "Stock of each product: receive, use, adjust and transfer", icon: "box", add: "/inventory/stock-sheet",
    figures: (db) => { const rows = itemsWithStock(db); return [["In stock", rows.filter((i) => i.quantity > 0n).length], ["Value (USD)", money(total(rows))]]; },
    reports: (db) => [inventoryReport(itemsWithStock(db))] },
  { path: "/reports", title: "Inventory Reports", text: "Stock on hand, low stock, expiry, opening and closing, movements", icon: "chart",
    figures: (db) => [["Low stock", itemsWithStock(db).filter((i) => i.is_low).length], ["Expiring in 60 days", expiringLots(db).length]],
    reports: (db) => allReports(db, INVENTORY_REPORTS) },
  { path: "/cleaning", title: "Cleaning Reports", text: "Cleaning logs, temperature and humidity", icon: "file", add: "/cleaning/logs/new",
    figures: (db) => { const logs = db.cleaning_logs.filter((l) => l.log_date.startsWith(today().slice(0, 7))); return [["Logs this month", logs.length], ["Not signed", logs.filter((l) => !l.review_signed).length]]; },
    reports: (db) => allReports(db, CLEANING_REPORTS) },
  { path: "/brands", title: "Brands", text: "Brand details and logos", icon: "leaf", add: "/brands/new", figures: (db) => [["Brands", db.brands.length]], reports: (db) => [brandReport(db)] },
];

function Home() {
  const { db } = useApp();
  return <><title>{`Inventory Software · ${useCompany().name}`}</title><h1 className="sr-only">Home</h1><div className="modules">{MODULES.map((m) => <section className="module" key={m.path}>
    <div className="module-head"><span className="module-icon"><Icon name={m.icon} /></span><div><h2><Link to={m.path}>{m.title}</Link></h2><p>{m.text}</p></div></div>
    <div className="module-figures">{m.figures(db).map(([label, value]) => <span key={label}><b>{value}</b>{label}</span>)}</div>
    <div className="module-actions">{m.add && <Link className="button button-primary" to={m.add} aria-label={`Add data: ${m.title}`}><Icon name="plus" />Add data</Link>}
      <Link className="button button-secondary" to={m.path} aria-label={`See data: ${m.title}`}><Icon name="search" />See data</Link>
      <DownloadButton name={m.title.toLowerCase().replaceAll(" ", "-")} reports={() => m.reports(db)} label="Download" what={m.title} /></div>
  </section>)}</div></>;
}

function Shell({ notice, close, signOut }: { notice: Notice | null; close: () => void; signOut?: () => void }) {
  const company = useCompany(), { pathname } = useLocation(), module = MODULES.find((m) => pathname.startsWith(m.path)), home = pathname === "/";
  useEffect(() => { window.scrollTo({ top: 0 }); }, [pathname]);
  return <div className="app-shell">
    <div className="app-header"><header className="topbar">
      <Link className="topbar-title brand" to="/">{company.logo && <img src={company.logo} alt="" />}<span><span className="eyebrow">{company.name}{module && " · Inventory Software"}</span><span className="app-title">{module?.title ?? "Inventory Software"}</span></span></Link>
      <div className="topbar-actions">{home ? <><Link className="button button-secondary" to="/backup">Backup</Link>{signOut && <button type="button" className="button button-ghost" onClick={signOut}>Sign out</button>}</>
        : <Link className="button button-secondary" to="/">Home</Link>}</div>
    </header></div>
    <main className="main-content" id="mainContent">
      {notice && <div className="messages"><div className={`alert alert-${notice.good ? "success" : "error"}`} role="status"><span>{notice.text}</span><button type="button" className="alert-close" aria-label="Dismiss" onClick={close}><Icon name="close" /></button></div></div>}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/products" element={<ProductList />} /><Route path="/products/new" element={<ProductSheet />} />
        <Route path="/products/:id" element={<ProductDetail />} /><Route path="/products/:id/edit" element={<ProductEdit />} />
        <Route path="/inventory" element={<StockList />} /><Route path="/inventory/stock-sheet" element={<StockSheet />} />
        <Route path="/inventory/:id" element={<StockRecord />} /><Route path="/inventory/:id/stock" element={<StockForm />} />
        <Route path="/reports" element={<InventoryReports />} />
        <Route path="/cleaning" element={<CleaningReports />} /><Route path="/cleaning/logs" element={<LogList />} /><Route path="/cleaning/logs/new" element={<LogNew />} />
        <Route path="/cleaning/logs/:id" element={<LogDetail />} /><Route path="/cleaning/logs/:id/edit" element={<LogEdit />} />
        <Route path="/brands" element={<BrandList />} /><Route path="/brands/new" element={<BrandNew />} /><Route path="/brands/:id/edit" element={<BrandEdit />} />
        <Route path="/backup" element={<BackupPage />} /><Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </main>
  </div>;
}

function Login({ done }: { done: () => Promise<void> }) {
  const [password, setPassword] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError("");
    try { await call("login", { password }); await done(); } catch (problem) { setError((problem as Error).message); }
    setBusy(false);
  };
  return <main className="main-content"><div className="panel login"><img src="/evergreen-logo.png" alt="" /><h1>Inventory Software</h1><p className="muted">Evergreen Logics</p>
    <form onSubmit={submit}><div className={`field${error ? " has-error" : ""}`}><label htmlFor="password">Password</label>
      <input id="password" type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />{error && <small className="error" role="alert">{error}</small>}</div>
      <button className="button button-primary button-block" disabled={busy}>{busy ? "Opening…" : "Open"}</button></form></div></main>;
}

function Root() {
  const [db, setDb] = useState<Database>(), [locked, setLocked] = useState(false), [failed, setFailed] = useState(""), [canSignOut, setCanSignOut] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null), guard = useRef(false), { pathname } = useLocation(), shownAt = useRef(0);
  // An answer that was overtaken by a newer one is ignored.
  const replace = useCallback((next: Database) => setDb((old) => (old && old.version > next.version ? old : next)), []);
  const load = useCallback(async () => {
    try { const answer = await call("data"); replace(answer.db); setCanSignOut(answer.can_sign_out); setLocked(false); setFailed(""); }
    catch (error) { if ((error as ApiError).status === 401) setLocked(true); else setFailed((error as Error).message); }
  }, []);
  useEffect(() => {
    load();
    const look = () => { if (document.visibilityState === "visible") load(); }; // see what others have saved
    const leave = (event: BeforeUnloadEvent) => { if (guard.current) event.preventDefault(); };
    document.addEventListener("visibilitychange", look);
    window.addEventListener("beforeunload", leave);
    return () => { document.removeEventListener("visibilitychange", look); window.removeEventListener("beforeunload", leave); };
  }, []);
  // A message stays for the page opened right after it, and goes with the next one.
  const notify = useCallback((text: string, good = true) => { shownAt.current = Date.now(); setNotice({ text, good }); }, []);
  useEffect(() => { if (Date.now() - shownAt.current > 1000) setNotice(null); }, [pathname]);
  const app: App | undefined = db && {
    db, replace, notify, setGuard: (on) => { guard.current = on; },
    async run(type, payload, key = crypto.randomUUID()) {
      try { const answer = await act(type, payload, key); replace(answer.db); notify(answer.message); }
      catch (error) { if ((error as ApiError).status === 401) setLocked(true); throw error; }
    },
  };
  const signOut = async () => { await call("logout", {}); location.assign("/"); };
  return <>
    {locked && <Login done={load} />}
    {/* Kept while signing in again, so that nothing typed is lost. */}
    {app && <div hidden={locked}><AppContext value={app}><Shell notice={notice} close={() => setNotice(null)} signOut={canSignOut ? signOut : undefined} /></AppContext></div>}
    {!db && !locked && <main className="main-content"><p className={failed ? "alert alert-error" : "muted"}>{failed || "Loading…"}</p>{failed && <button type="button" className="button button-secondary" onClick={load}>Try again</button>}</main>}
  </>;
}
/** Instead of an empty page when something unexpected breaks. */
class Safety extends Component<{ children: ReactNode }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() {
    return this.state.broken ? <main className="main-content"><p className="alert alert-error">Something went wrong on this page. Your saved data is safe.</p>
      <button type="button" className="button button-secondary" onClick={() => location.assign("/")}>Go to Home</button></main> : this.props.children;
  }
}
createRoot(document.getElementById("root")!).render(<StrictMode><Safety><BrowserRouter><Root /></BrowserRouter></Safety></StrictMode>);

// The API, the same online and in development.
//   POST /api/login {password}, POST /api/logout
//   GET  /api/data            everything the pages show
//   POST /api/action {type, payload, key}
//   GET  /api/logo/<id>
//   GET  /api/backup, POST /api/backup (gzip)
import { createHash, createHmac, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { emptyDatabase, type Database, type Values } from "../shared/types.ts";
import { ACTIONS, NotFound, Refused, readBackup } from "./actions.ts";
import type { Storage } from "./storage.ts";

export interface Settings {
  storage: Storage;
  password: string | null; // null: no sign-in, only for this computer
  ip: string;
}
const DATABASE = "database.json", DAY = 86_400, SESSION_DAYS = 30;
const TRIES = 10, TRY_MINUTES = 15;
const LOGO_BYTES = 2_000_000, BACKUP_BYTES = 200_000_000;
const encode = (value: unknown) => new Uint8Array(Buffer.from(JSON.stringify(value)));
const decode = (data: Uint8Array) => JSON.parse(Buffer.from(data).toString("utf8"));

function reply(request: Request, body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  const base = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers };
  const bytes = encode(body);
  if (bytes.length < 2000 || !request.headers.get("accept-encoding")?.includes("gzip")) return new Response(bytes, { status, headers: base });
  return new Response(new Uint8Array(gzipSync(bytes)), { status, headers: { ...base, "Content-Encoding": "gzip", Vary: "Accept-Encoding" } });
}

// ---- sign-in: one shared password; changing it signs everyone out
let known: { password: string; key: Buffer } | undefined;
const secret = (password: string) =>
  (known?.password === password ? known : (known = { password, key: scryptSync(password, "inventory-software", 32) })).key;
const sign = (password: string, text: string) => createHmac("sha256", secret(password)).update(text).digest("hex");
const equal = (a: string, b: string) => {
  const [x, y] = [a, b].map((text) => createHash("sha256").update(text).digest());
  return timingSafeEqual(x, y);
};
function signedIn(request: Request, password: string): boolean {
  const [, until, mark] = /(?:^|;\s*)session=(\d+)\.([0-9a-f]{64})(?:;|$)/.exec(request.headers.get("cookie") ?? "") ?? [];
  return !!until && Number(until) > Date.now() / 1000 && equal(mark, sign(password, until));
}
function cookie(request: Request, value: string, age: number): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`;
}

async function login(request: Request, { storage, password, ip }: Settings): Promise<Response> {
  const key = `attempts/${createHash("sha256").update(ip).digest("hex")}`;
  for (let turn = 0; turn < 20; turn++) {
    const found = await storage.get(key), now = Date.now();
    const past = found && decode(found.data);
    const tries = past && now - past.since < TRY_MINUTES * 60_000 ? past : { since: now, count: 0 };
    if (tries.count >= TRIES) return reply(request, { message: `Too many wrong passwords. Wait ${TRY_MINUTES} minutes and try again.` }, 429);
    // Counted before the password is checked, so that trying many at once does not help.
    if (!(await storage.set(key, encode({ ...tries, count: tries.count + 1 }), found?.etag ?? null))) continue;
    const { password: given } = await request.json() as Values;
    if (!equal(String(given), password!)) return reply(request, { message: "Wrong password." }, 400); // Netlify tries another address after 403 and 404
    await storage.delete(key);
    const until = String(Math.floor(now / 1000) + SESSION_DAYS * DAY);
    return reply(request, { ok: true }, 200, { "Set-Cookie": cookie(request, `${until}.${sign(password!, until)}`, SESSION_DAYS * DAY) });
  }
  return reply(request, { message: "Try again in a moment." }, 429);
}

// ---- data
async function load(storage: Storage): Promise<{ db: Database; etag: string | null }> {
  const found = await storage.get(DATABASE);
  return found ? { db: decode(found.data), etag: found.etag } : { db: emptyDatabase(), etag: null };
}
/** Read, change and save; starts again if someone else saved in between. */
async function save(storage: Storage, edit: (db: Database) => Database): Promise<{ db: Database; old: Database }> {
  for (let turn = 0; turn < 12; turn++) {
    const { db: old, etag } = await load(storage);
    const db = edit(structuredClone(old));
    if (db.version === old.version) return { db, old }; // already done
    if (await storage.set(DATABASE, encode(db), etag)) return { db, old };
    await new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 60 * (turn + 1)));
  }
  throw new Refused("Someone else is saving at the same moment. Please try again.");
}
const visible = ({ done, ...db }: Database) => db;

const logoKey = (id: string) => `logos/${id}.png`;
const isId = (text: unknown): text is string => typeof text === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text);
function picture(base64: unknown): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(Buffer.from(String(base64), "base64"));
  const isPng = Buffer.from(data.subarray(0, 8)).toString("hex") === "89504e470d0a1a0a";
  if (!isPng || data.length > LOGO_BYTES) throw new Refused("Choose a picture: PNG, JPG or WebP.", { logo: "Choose a picture: PNG, JPG or WebP." });
  return data;
}
const logosOf = (db: Database) => db.brands.map((b) => b.logo).filter(Boolean);
async function dropUnused(storage: Storage, before: string[], db: Database) {
  const used = logosOf(db);
  await Promise.all(before.filter((id) => !used.includes(id)).map((id) => storage.delete(logoKey(id))));
}

async function act(request: Request, storage: Storage): Promise<Response> {
  const { type, payload = {}, key } = await request.json() as Values;
  if (!Object.hasOwn(ACTIONS, type) || !payload || typeof payload !== "object") throw new Refused("Unknown action.");
  const given: Values = { ...payload };
  delete given.logo;
  let stored = "";
  if (type === "brand.save") {
    if (payload.logo_data) {
      const data = picture(payload.logo_data);
      given.logo = stored = randomUUID();
      await storage.set(logoKey(stored), data);
    } else if (payload.remove_logo === true) given.logo = "";
  }
  // The same form sent twice, unchanged, counts once.
  const mark = key ? createHash("sha256").update(JSON.stringify([key, type, payload])).digest("hex").slice(0, 32) : "";
  let message = "Saved.";
  try {
    const { db, old } = await save(storage, (copy) => {
      if (mark && copy.done.includes(mark)) return copy;
      message = ACTIONS[type](copy, given);
      copy.version += 1;
      if (mark) copy.done = [...copy.done, mark].slice(-300);
      return copy;
    });
    await dropUnused(storage, [...logosOf(old), stored].filter(Boolean), db);
    return reply(request, { message, db: visible(db) });
  } catch (error) {
    // After any other failure the save may have gone through, so the picture stays.
    if (stored && (error instanceof Refused || error instanceof NotFound)) await storage.delete(logoKey(stored));
    throw error;
  }
}

async function backup(request: Request, storage: Storage): Promise<Response> {
  const { db } = await load(storage), logos: Record<string, string> = {};
  for (const id of logosOf(db)) {
    const found = await storage.get(logoKey(id));
    if (found) logos[id] = Buffer.from(found.data).toString("base64");
  }
  return reply(request, { app: "inventory-software", saved_at: new Date().toISOString(), db: visible(db), logos });
}
async function restore(request: Request, storage: Storage): Promise<Response> {
  let given: any;
  try {
    given = JSON.parse(gunzipSync(Buffer.from(await request.arrayBuffer()), { maxOutputLength: BACKUP_BYTES }).toString("utf8"));
  } catch { throw new Refused("This is not a backup of Inventory Software, or it is damaged."); }
  const next = readBackup(given?.app === "inventory-software" ? given.db : null);
  const pictures = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const brand of next.brands) {
    const data = isId(brand.logo) && given.logos?.[brand.logo];
    brand.logo = data ? randomUUID() : "";
    if (data) pictures.set(brand.logo, picture(data));
  }
  await Promise.all([...pictures].map(([id, data]) => storage.set(logoKey(id), data)));
  const { db, old } = await save(storage, (copy) => ({ ...next, version: copy.version + 1, done: copy.done }));
  await dropUnused(storage, logosOf(old), db);
  return reply(request, { message: "Backup restored.", db: visible(db) });
}

export async function handle(request: Request, settings: Settings): Promise<Response> {
  const { storage, password } = settings, { pathname } = new URL(request.url), route = `${request.method} ${pathname}`;
  try {
    if (password !== null && password.length < 8)
      return reply(request, { message: "Set APP_PASSWORD (8 letters or more) in the Netlify settings, then deploy again." }, 503);
    // A page of another website cannot add this header.
    if (request.method !== "GET" && request.headers.get("x-app") !== "inventory-software") return reply(request, { message: "Not allowed." }, 403);
    if (route === "POST /api/login" && password !== null) return await login(request, settings);
    if (route === "POST /api/logout") return reply(request, { ok: true }, 200, { "Set-Cookie": cookie(request, "", 0) });
    if (password !== null && !signedIn(request, password)) return reply(request, { message: "Enter the password." }, 401);

    if (route === "GET /api/data") return reply(request, { db: visible((await load(storage)).db), can_sign_out: password !== null });
    if (route === "POST /api/action") return await act(request, storage);
    if (route === "GET /api/backup") return await backup(request, storage);
    if (route === "POST /api/backup") return await restore(request, storage);
    const logo = pathname.slice("/api/logo/".length);
    if (request.method === "GET" && pathname.startsWith("/api/logo/") && isId(logo)) {
      const found = await storage.get(logoKey(logo));
      // A new logo gets a new address, so browsers may keep this one.
      if (found) return new Response(found.data, { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=31536000", "X-Content-Type-Options": "nosniff" } });
    }
    return reply(request, { message: "Not found." }, 404);
  } catch (error) {
    if (error instanceof Refused) return reply(request, { message: error.message, fields: error.fields, rows: error.rows }, 400);
    if (error instanceof NotFound) return reply(request, { message: error.message }, 410);
    if (error instanceof SyntaxError) return reply(request, { message: "The request could not be read." }, 400);
    console.error(error);
    return reply(request, { message: "Something went wrong. Nothing may have been saved; check before trying again." }, 500);
  }
}

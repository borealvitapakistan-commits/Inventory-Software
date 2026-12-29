// Where the data is kept: Netlify Database (Postgres) online, a folder on this computer in development.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface Storage {
  get(key: string): Promise<{ data: Uint8Array<ArrayBuffer>; etag: string } | null>;
  /** With `match`, saves only if the entry is still that version (null: does not exist yet). False if it is not. */
  set(key: string, data: Uint8Array<ArrayBuffer>, match?: string | null): Promise<boolean>;
  delete(key: string): Promise<void>;
}

/** The part of a Postgres client that is needed here. */
export interface Postgres { query(text: string, values: unknown[]): Promise<{ rows: any[] }> }

/** The table is made by netlify/database/migrations. */
export function databaseStorage(postgres: Postgres): Storage {
  return {
    async get(key) {
      const { rows: [row] } = await postgres.query("SELECT data, version FROM files WHERE name = $1", [key]);
      return row ? { data: new Uint8Array(row.data), etag: row.version } : null;
    },
    // Each is one statement, so Postgres lets only one of two simultaneous saves through.
    async set(key, data, match) {
      const bytes = Buffer.from(data), change = "data = $2, version = gen_random_uuid(), saved_at = now()";
      const { rows } = match === undefined
        ? await postgres.query(`INSERT INTO files (name, data) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET ${change} RETURNING name`, [key, bytes])
        : match === null
          ? await postgres.query("INSERT INTO files (name, data) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING RETURNING name", [key, bytes])
          : await postgres.query(`UPDATE files SET ${change} WHERE name = $1 AND version = $3 RETURNING name`, [key, bytes, match]);
      return rows.length === 1;
    },
    async delete(key) { await postgres.query("DELETE FROM files WHERE name = $1", [key]); },
  };
}

export function folderStorage(folder: string): Storage {
  const path = (key: string) => join(folder, key);
  const read = (key: string) => {
    try {
      const data = new Uint8Array(readFileSync(path(key)));
      return { data, etag: createHash("sha256").update(data).digest("hex") };
    } catch (error: any) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  };
  return {
    get: async (key) => read(key),
    // Nothing else runs between the check and the write: neither waits.
    async set(key, data, match) {
      if (match !== undefined && (read(key)?.etag ?? null) !== match) return false;
      mkdirSync(dirname(path(key)), { recursive: true });
      writeFileSync(`${path(key)}.new`, data);
      renameSync(`${path(key)}.new`, path(key));
      return true;
    },
    delete: async (key) => rmSync(path(key), { force: true }),
  };
}

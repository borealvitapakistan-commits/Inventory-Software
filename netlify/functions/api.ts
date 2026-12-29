import { getDatabase } from "@netlify/database";
import type { Config, Context } from "@netlify/functions";
import { handle } from "../../server/handler.ts";
import { databaseStorage, type Storage } from "../../server/storage.ts";

let storage: Storage | undefined; // kept while this function stays awake

export default (request: Request, context: Context) => {
  // Netlify gives every deploy preview its own copy of the data.
  storage ??= databaseStorage(getDatabase().pool);
  return handle(request, { storage, password: process.env.APP_PASSWORD ?? "", ip: context.ip });
};
export const config: Config = { path: "/api/*" };

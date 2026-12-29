import { createContext, useContext, useEffect, useRef, useState } from "react";
import { address, brandList } from "../shared/stock";
import type { Database, Errors, RowErrors, Values } from "../shared/types";
import { ApiError } from "./api";

export interface Notice { text: string; good: boolean }
export interface App {
  db: Database;
  /** Saves on the server and shows its message. Throws an ApiError when it refuses. */
  run(type: string, payload: Values, key?: string): Promise<void>;
  replace(db: Database): void;
  notify(text: string, good?: boolean): void;
  setGuard(on: boolean): void;
}
export const AppContext = createContext<App>(null!);
export const useApp = () => useContext(AppContext);

export function useCompany() {
  const found = brandList(useApp().db).find((b) => b.is_company);
  return {
    name: found?.name ?? "Evergreen Logics", color: found?.brand_color ?? "#0a57d0",
    logo: found ? (found.logo && `/api/logo/${found.logo}`) : "/evergreen-logo.png",
    address: found ? address(found) : "", contact: found ? [found.phone, found.email, found.website].filter(Boolean).join(" · ") : "",
  };
}

/** Sending a form: busy while it runs, and what the server found wrong. */
export function useSend() {
  const { run } = useApp();
  const key = useRef(crypto.randomUUID()); // the same form sent twice counts once
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ message: string; fields: Errors; rows: Record<string, RowErrors> }>({ message: "", fields: {}, rows: {} });
  const send = async (type: string, payload: Values, done: () => void) => {
    if (busy) return;
    setBusy(true);
    try {
      await run(type, payload, key.current);
      done();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setProblem({ message: error.message, fields: error.fields ?? {}, rows: error.rows ?? {} });
      setBusy(false);
      window.scrollTo({ top: 0 });
    }
  };
  return { busy, problem, send };
}

/** Warns before the browser tab with typed data is closed. */
export function useUnsaved(changed: boolean) {
  const { setGuard } = useApp();
  useEffect(() => { setGuard(changed); return () => setGuard(false); }, [changed]);
}

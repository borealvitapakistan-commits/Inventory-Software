import type { Database, Errors, RowErrors, Values } from "../shared/types";

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields: Errors = {}, public rows: Record<string, RowErrors> = {}) { super(message); }
}

export async function call(path: string, body?: unknown): Promise<any> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, body === undefined ? {} : {
      method: "POST", headers: { "X-App": "inventory-software" }, body: body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch { throw new ApiError(0, "No connection. Check the internet and try again."); }
  const answer = await response.json().catch(() => ({ message: "The server did not answer properly. Try again." }));
  if (!response.ok) throw new ApiError(response.status, answer.message, answer.fields, answer.rows);
  return answer;
}
export const act = (type: string, payload: Values, key: string): Promise<{ message: string; db: Database }> => call("action", { type, payload, key });

export function download(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

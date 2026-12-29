import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";
import { handle } from "../server/handler.ts";
import { folderStorage, type Storage } from "../server/storage.ts";
import { STOCK, blank } from "../shared/fields.ts";
import { itemsWithStock, stockByLot } from "../shared/stock.ts";
import type { Database, Values } from "../shared/types.ts";

export function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "inventory-"));
  onTestFinished(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
export const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** The app, used through its API as the pages do. */
export class Client {
  cookie = "";
  constructor(public storage: Storage = folderStorage(folder()), public password: string | null = null, public ip = "1.1.1.1") {}
  send(path: string, body?: unknown, headers: Record<string, string> = { "X-App": "inventory-software" }) {
    const raw = body instanceof Uint8Array ? new Uint8Array(body) : JSON.stringify(body);
    return handle(new Request(`https://site.test/api/${path}`, {
      headers: { ...headers, cookie: this.cookie }, ...(body === undefined ? {} : { method: "POST", body: raw }),
    }), { storage: this.storage, password: this.password, ip: this.ip });
  }
  async act(type: string, payload: Values, key?: string): Promise<any> {
    const response = await this.send("action", { type, payload, key });
    return { status: response.status, ...(await response.json() as any) };
  }
  async db(): Promise<Database> { return (await (await this.send("data")).json() as any).db; }
  async product(values: Values = {}): Promise<string> {
    const name = values.item_name ?? "Vitamin D3", answer = await this.act("products.add", { rows: [{ item_name: name, unit_of_measure: "bottles", ...values }] });
    if (answer.status !== 200) throw new Error(JSON.stringify(answer));
    return answer.db.items.at(-1).id;
  }
  move(item_id: string, movement_type: string, quantity: string | number, more: Values = {}, key?: string) {
    return this.act("stock.add", { rows: [{ ...blank(STOCK), item_id, movement_type, quantity, ...more }] }, key);
  }
  async onHand(id: string) { return itemsWithStock(await this.db(), { archived: null }).find((i) => i.id === id)!.on_hand; }
  async lots(id: string) { return stockByLot(await this.db(), id).map((r) => [r.lot_code, r.location_name, r.on_hand]); }
}

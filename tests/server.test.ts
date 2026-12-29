import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, onTestFinished, test } from "vitest";
import { databaseStorage, folderStorage, type Storage } from "../server/storage.ts";
import { Client, PNG, folder } from "./helper.ts";

const PASSWORD = "green-stock-2026";
async function signIn(c: Client, password = PASSWORD) {
  const answer = await c.send("login", { password });
  c.cookie = answer.headers.get("set-cookie")?.split(";")[0] ?? c.cookie;
  return answer;
}

test("nothing opens without the password", async () => {
  const c = new Client(undefined, PASSWORD);
  for (const path of ["data", "backup", "logo/x"]) expect((await c.send(path)).status).toBe(401);
  for (const path of ["action", "backup"]) expect((await c.send(path, {})).status).toBe(401);
  expect((await signIn(c, "wrong")).status).toBe(400);
  const answer = await signIn(c);
  expect(answer.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/);
  expect((await c.send("data")).status).toBe(200);
  const good = c.cookie;
  c.cookie = good.replace(/=(\d+)/, (_, n) => `=${Number(n) + 1}`); // a longer time needs a new signature
  expect((await c.send("data")).status).toBe(401);
  c.cookie = good; c.password = "another-password"; // a new password signs everyone out
  expect((await c.send("data")).status).toBe(401);
  for (const password of ["", "short"]) { c.password = password; expect((await c.send("data")).status).toBe(503); }
});

test("guessing is stopped, also when many are tried at once", async () => {
  const c = new Client(undefined, PASSWORD);
  const answers = await Promise.all(Array.from({ length: 15 }, () => c.send("login", { password: "guess" })));
  expect(answers.filter((a) => a.status === 400)).toHaveLength(10);
  expect((await signIn(c)).status).toBe(429);
  expect((await signIn(new Client(c.storage, PASSWORD, "2.2.2.2"))).status).toBe(200);
});

test("another website cannot send changes", async () => {
  const c = new Client();
  expect((await c.send("action", { type: "log.delete" }, {})).status).toBe(403);
  for (const type of ["nothing", "constructor", "__proto__"]) expect((await c.act(type, {})).status).toBe(400);
  expect((await c.send("nothing")).status).toBe(404);
});

async function postgres(): Promise<Storage> {
  const database = new PGlite(); // a real Postgres, in memory
  onTestFinished(() => database.close());
  await database.exec(readFileSync("netlify/database/migrations/0001_create_files.sql", "utf8"));
  return databaseStorage(database);
}
for (const [name, make] of [["folder", async () => folderStorage(folder())], ["Postgres", postgres]] as const) {
  test(`${name}: people saving at the same moment all keep their work`, async () => {
    const c = new Client(await make()), id = await c.product();
    const answers = await Promise.all(Array.from({ length: 6 }, (_, n) => c.move(id, "receive", n + 1)));
    expect(answers.map((a) => a.status)).toEqual(Array(6).fill(200));
    expect(await c.onHand(id)).toBe("21");
    const { db } = await c.act("brand.save", { values: { name: "Acme" }, logo_data: PNG });
    const picture = await c.send(`logo/${db.brands[0].logo}`);
    expect(Buffer.from(await picture.arrayBuffer()).toString("base64")).toBe(PNG);
  });
}

test("Postgres refuses a save that is based on older data", async () => {
  const store = await postgres(), bytes = (text: string) => new Uint8Array(Buffer.from(text));
  expect([await store.get("a"), await store.set("a", bytes("1"), null), await store.set("a", bytes("2"), null)]).toEqual([null, true, false]);
  const first = (await store.get("a"))!.etag;
  expect([await store.set("a", bytes("2"), first), await store.set("a", bytes("3"), first)]).toEqual([true, false]);
  expect(Buffer.from((await store.get("a"))!.data).toString()).toBe("2");
  expect(await store.set("a", bytes("4"))).toBe(true);
  await store.delete("a");
  expect([await store.get("a"), await store.set("a", bytes("5"), first)]).toEqual([null, false]);
});

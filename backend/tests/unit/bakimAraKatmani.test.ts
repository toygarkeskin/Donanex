"use strict";

/** Bakım ara katmanı: yayında kayıt yoksa (data: null) site bakımda sayılmaz (veritabanısız). */
import test from "node:test";
import assert from "node:assert/strict";

import { maintenance } from "../../src/presentation/http/middleware/maintenance";

type Yanit = { kod?: number; govde?: unknown; baslik: Record<string, string> };

async function calistir(ayar: unknown, yontem = "POST", yol = "/api/cart/items", hata = false) {
  const queries = { ask: async () => { if (hata) throw new Error("okunamadı"); return ayar; } };
  const y: Yanit = { baslik: {} };
  const res = {
    set: (k: string, v: string) => { y.baslik[k] = v; return res; },
    status: (k: number) => { y.kod = k; return res; },
    json: (g: unknown) => { y.govde = g; return res; }
  };
  let gecti = false;
  await maintenance(queries as never)({ method: yontem, originalUrl: yol } as never, res as never, () => { gecti = true; });
  return { gecti, y };
}

test("Bakım: yayında kayıt yoksa (data null) yazma isteği geçer", async () => {
  const { gecti, y } = await calistir({ key: "maintenance", data: null, updatedAt: null });
  assert.equal(gecti, true);
  assert.equal(y.kod, undefined);
});

test("Bakım: yayındaki ayar varsa yazma isteği 503 ile durur, mesaj iletilir", async () => {
  const { gecti, y } = await calistir({ key: "maintenance", data: { message: "Kısa bakım." }, updatedAt: "x" });
  assert.equal(gecti, false);
  assert.equal(y.kod, 503);
  assert.deepEqual(y.govde, { error: "maintenance", message: "Kısa bakım." });
});

test("Bakım: okuma istekleri, yönetim yolu ve okunamayan ayar siteyi durdurmaz", async () => {
  const acik = { key: "maintenance", data: { message: "m" }, updatedAt: "x" };
  assert.equal((await calistir(acik, "GET")).gecti, true);
  assert.equal((await calistir(acik, "PUT", "/api/admin/site-settings/maintenance")).gecti, true);
  assert.equal((await calistir(acik, "POST", "/api/cart/items", true)).gecti, true);
});

"use strict";

/** Vitrin site ayarı: yayında kayıt yoksa 404 değil `data: null` (veritabanısız). */
import test from "node:test";
import assert from "node:assert/strict";

import { GetPublishedSiteSettingHandler, GetPublishedSiteSettingQuery } from "../../src/application/content/queries/SiteSettings";
import { ValidationError } from "../../src/domain/shared/errors";
import type { Cache, ContentReadModel } from "../../src/application/shared/contracts";

function kur(kayit: Record<string, unknown> | null) {
  const depo = new Map<string, unknown>();
  const cache = {
    get: async (k: string) => depo.get(k) ?? null,
    set: async (k: string, v: unknown) => void depo.set(k, v)
  } as unknown as Cache;
  const okuma = { getSetting: async () => kayit } as unknown as ContentReadModel;
  return new GetPublishedSiteSettingHandler({ contentReadModel: okuma, cache });
}
const sor = (h: GetPublishedSiteSettingHandler, key: unknown) => h.handle(new GetPublishedSiteSettingQuery({ key }));

test("Vitrin ayarı: kayıt yoksa data null döner (404 fırlatmaz)", async () => {
  assert.deepEqual(await sor(kur(null), "footer"), { key: "footer", data: null, updatedAt: null });
});

test("Vitrin ayarı: taslak kayıt vitrinde yok sayılır", async () => {
  const h = kur({ key: "header", status: "draft", data: { links: [] }, updatedAt: "2026-12-01T10:00:00Z", version: 2 });
  assert.deepEqual(await sor(h, "header"), { key: "header", data: null, updatedAt: null });
});

test("Vitrin ayarı: yayındaki ayar döner, sürüm gibi yönetim alanları sızmaz", async () => {
  const h = kur({ key: "footer", status: "published", data: { tagline: "x" }, updatedAt: "2026-12-01T10:00:00Z", version: 3 });
  assert.deepEqual(await sor(h, "footer"), { key: "footer", data: { tagline: "x" }, updatedAt: "2026-12-01T10:00:00Z" });
});

test("Vitrin ayarı: bilinmeyen anahtar yine doğrulama hatasıdır", async () => {
  await assert.rejects(() => sor(kur(null), "bilinmeyen"), ValidationError);
});

test("Vitrin ayarı: yılbaşı görünümü bitiş gününden sonra, önbellekteyken bile kapanır", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-07T20:59:00Z") });
  const data = { message: "Mutlu yıllar", snow: true, endsOn: "2027-01-07" };
  const h = kur({ key: "newyear", status: "published", data, updatedAt: "2026-12-29T10:00:00Z", version: 1 });
  assert.deepEqual((await sor(h, "newyear")).data, data);
  t.mock.timers.setTime(new Date("2027-01-07T21:00:00Z").getTime());
  assert.deepEqual(await sor(h, "newyear"), { key: "newyear", data: null, updatedAt: null });
});

"use strict";

import { test } from "node:test";
import assert from "node:assert/strict";

import { ForbiddenError, ValidationError } from "../../src/domain/shared/errors";
import { SYSTEM_ROLES } from "../../src/domain/identity/Role";
import { SetBannerStatusCommand, SetBannerStatusHandler, UpdateBannerCommand, UpdateBannerHandler } from "../../src/application/content/commands/Banners";

const ID = "11111111-1111-4111-8111-111111111111";
const GECERLI = { title: "Yaz", targetPath: "/urunler", imageUrl: "/yuklenen/0123456789abcdef0123456789abcdef.png", imageAlt: "Görsel", imageRights: "Kendi tasarım" };

function kur(durum: string, hakEksik: string[] = []) {
  const repos = {
    banners: {
      findForUpdate: async () => ({ id: ID, status: durum, version: 1, imageUrl: "/yuklenen/fedcba9876543210fedcba9876543210.png" }),
      setStatus: async () => ({ id: ID, status: "published", version: 2 }),
      update: async () => ({ id: ID, status: durum, version: 2 })
    },
    media: { findUnpublishable: async () => hakEksik },
    audit: { record: async () => undefined }
  };
  const uow = { run: async (is: (r: unknown) => Promise<unknown>) => is(repos) };
  const cache = { deleteByPrefix: async () => undefined } as never;
  return { durum: new SetBannerStatusHandler({ unitOfWork: uow as never, cache }), guncelle: new UpdateBannerHandler({ unitOfWork: uow as never, cache }) };
}
const baglam = (...izinler: string[]) => ({ policy: { can: (p: string) => izinler.includes(p) } as never, actorId: "a" });

test("banner: yayına alma content:publish ister; yalnız content:manage olan taslakta kalır", async () => {
  const { durum } = kur("draft");
  const komut = new SetBannerStatusCommand({ bannerId: ID, version: 1, status: "published" });
  await assert.rejects(durum.handle(komut, baglam("content:manage")), ForbiddenError);
  assert.equal((await durum.handle(komut, baglam("content:manage", "content:publish"))).status, "published");
});

test("banner: yayındaki banner'ı değiştirmek content:publish ister, taslağı değiştirmek istemez", async () => {
  const komut = new UpdateBannerCommand({ bannerId: ID, version: 1, data: GECERLI });
  await assert.rejects(kur("published").guncelle.handle(komut, baglam("content:manage")), ForbiddenError);
  await kur("published").guncelle.handle(komut, baglam("content:manage", "content:publish"));
  await kur("draft").guncelle.handle(komut, baglam("content:manage"));
});

test("banner: kütüphanede hakkı eksik görsel yayına alınamaz, yayındaki banner'a da konamaz", async () => {
  const yetkili = baglam("content:manage", "content:publish");
  await assert.rejects(
    kur("draft", ["logo.png"]).durum.handle(new SetBannerStatusCommand({ bannerId: ID, version: 1, status: "published" }), yetkili),
    ValidationError
  );
  const komut = new UpdateBannerCommand({ bannerId: ID, version: 1, data: GECERLI });
  await assert.rejects(kur("published", ["logo.png"]).guncelle.handle(komut, yetkili), ValidationError);
  await kur("draft", ["logo.png"]).guncelle.handle(komut, yetkili);
});

test("banner: İçerik Editörü rolü hazırlar ama yayınlayamaz; yönetici ikisini de yapar", () => {
  const rol = (k: string) => SYSTEM_ROLES.find((r) => r.code === k)!;
  assert.ok(rol("CONTENT_EDITOR").permissions.includes("content:manage"));
  assert.ok(!rol("CONTENT_EDITOR").permissions.includes("content:publish"));
  assert.ok(rol("SYSTEM_ADMIN").permissions.includes("content:publish"));
  for (const r of SYSTEM_ROLES.filter((r) => r.code !== "SYSTEM_ADMIN")) assert.ok(!r.permissions.includes("content:publish"), r.code);
});

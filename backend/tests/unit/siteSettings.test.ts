"use strict";

import { test } from "node:test";
import assert from "node:assert/strict";

import { ConflictError, ForbiddenError, ValidationError } from "../../src/domain/shared/errors";
import { requireSafeLink, requireSiteSettingKey, validateFooter, isNewYearOver, validateHeader, validateMaintenance, validateNewYear, validateSiteSetting } from "../../src/domain/content/SiteSettings";
import { SaveSiteSettingCommand, SaveSiteSettingHandler } from "../../src/application/content/commands/SiteSettings";

const GECERLI = {
  tagline: "Çok satıcılı teknoloji mağazası.",
  contact: { phone: "0850 000 00 00", email: "destek@donanex.test", hours: "Hafta içi 09:00 – 18:00" },
  trust: [{ icon: "sepet", title: "Tek sepet", text: "Bir kez öde." }],
  groups: [{ title: "Destek", links: [{ label: "SSS", href: "/sss" }, { label: "Blog", href: "https://www.youtube.com/@donanex" }] }],
  social: [{ label: "Instagram", url: "https://www.instagram.com/donanex" }]
};

test("site ayarı: geçerli footer kabul edilir, boş belge boş listelerle gelir", () => {
  const f = validateFooter(GECERLI);
  assert.equal(f.groups[0]?.links.length, 2);
  const bos = validateFooter({});
  assert.deepEqual(bos.groups, []);
  assert.equal(bos.contact.email, "");
});

test("site ayarı: tehlikeli ya da izinsiz bağlantılar reddedilir", () => {
  for (const kotu of [
    "javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html;base64,AAAA", "http://www.instagram.com/x",
    "https://kotu.example.com/", "https://instagram.com.kotu.com/", "https://user:pw@instagram.com/x", "//kotu.com", "/\\kotu.com",
    "urunler", "ftp://instagram.com/x", "https://instagram.com/a b"
  ]) {
    assert.throws(() => requireSafeLink(kotu, "Bağlantı"), ValidationError, kotu);
  }
  assert.equal(requireSafeLink("/urunler?kategori=ram", "Bağlantı"), "/urunler?kategori=ram");
  assert.ok(requireSafeLink("https://m.facebook.com/donanex", "Bağlantı").startsWith("https://m.facebook.com/"));
});

test("site ayarı: sosyal medya yalnız https, boş grup, fazla kayıt, kötü e-posta ve simge reddedilir", () => {
  assert.throws(() => validateFooter({ social: [{ label: "x", url: "/ic-yol" }] }), ValidationError);
  assert.throws(() => validateFooter({ social: [{ label: "x", url: "javascript:alert(1)" }] }), ValidationError);
  assert.throws(() => validateFooter({ groups: [{ title: "Boş", links: [] }] }), ValidationError);
  assert.throws(() => validateFooter({ groups: Array.from({ length: 7 }, () => ({ title: "G", links: [{ label: "a", href: "/a" }] })) }), ValidationError);
  assert.throws(() => validateFooter({ contact: { email: "yanlis" } }), ValidationError);
  assert.throws(() => validateFooter({ trust: [{ icon: "<script>", title: "T" }] }), ValidationError);
  assert.throws(() => validateFooter({ groups: "metin" }), ValidationError);
  assert.throws(() => validateFooter([]), ValidationError);
  assert.throws(() => validateSiteSetting("footer", { data: GECERLI, status: "archived" }), ValidationError);
  assert.throws(() => requireSiteSettingKey("baska"), ValidationError);
});

test("site ayarı: kaydetme content:manage ister; yetkisiz, mağaza ve oturumsuz bağlam reddedilir", async () => {
  let yazildi = false;
  const uow = { run: async () => { yazildi = true; return {}; } };
  const handler = new SaveSiteSettingHandler({ unitOfWork: uow as never, cache: { deleteByPrefix: async () => undefined } as never });
  const komut = new SaveSiteSettingCommand({ key: "footer", data: GECERLI, status: "published" });
  const policy = (izin: boolean) => ({ can: () => izin });
  await assert.rejects(handler.handle(komut, {}), ForbiddenError);
  await assert.rejects(handler.handle(komut, { policy: policy(false) as never, actorId: "x" }), ForbiddenError);
  assert.equal(yazildi, false);
});

test("site ayarı: sürüm çakışması 409 olur ve önbellek temizlenmez", async () => {
  let temizlendi = false;
  const repos = {
    siteSettings: { findForUpdate: async () => ({ version: 3 }), save: async () => null },
    audit: { record: async () => undefined }
  };
  const uow = { run: async (is: (r: unknown) => Promise<unknown>) => is(repos) };
  const handler = new SaveSiteSettingHandler({ unitOfWork: uow as never, cache: { deleteByPrefix: async () => { temizlendi = true; } } as never });
  const context = { policy: { can: () => true } as never, actorId: "a" };
  await assert.rejects(handler.handle(new SaveSiteSettingCommand({ key: "footer", version: 2, data: GECERLI }), context), ConflictError);
  assert.equal(temizlendi, false);
});

test("üst menü: yalnız site içi yol, 1–8 bağlantı, bilinen simge", () => {
  const m = validateHeader({ links: [{ label: "Ürünler", href: "/urunler", icon: "urunler" }, { label: "Ara", href: "/urunler?ara=ram" }] });
  assert.equal(m.links[1]?.icon, "urunler");
  for (const kotu of ["https://www.instagram.com/x", "javascript:alert(1)", "//kotu.com", "urunler"]) {
    assert.throws(() => validateHeader({ links: [{ label: "X", href: kotu }] }), ValidationError, kotu);
  }
  assert.throws(() => validateHeader({ links: [] }), ValidationError);
  assert.throws(() => validateHeader({}), ValidationError);
  assert.throws(() => validateHeader({ links: Array.from({ length: 9 }, () => ({ label: "x", href: "/x" })) }), ValidationError);
  assert.throws(() => validateHeader({ links: [{ label: "X", href: "/x", icon: "<img>" }] }), ValidationError);
  assert.equal(validateSiteSetting("header", { data: { links: [{ label: "A", href: "/a" }] }, status: "published" }).status, "published");
});

test("site ayarı: bakım mesajı varsayılana düşer, uzun mesaj ve geçersiz belge reddedilir", () => {
  assert.ok(validateMaintenance({}).message.length > 10);
  assert.equal(validateMaintenance({ message: "  Kısa bakım.  " }).message, "Kısa bakım.");
  assert.throws(() => validateMaintenance({ message: "x".repeat(201) }), ValidationError);
  assert.throws(() => validateMaintenance([]), ValidationError);
  assert.equal(requireSiteSettingKey("maintenance"), "maintenance");
  assert.equal(validateSiteSetting("maintenance", { status: "published" }).status, "published");
});

test("yılbaşı görünümü: varsayılanlar, geçersiz alanlar ve uydurma tarih", () => {
  assert.equal(requireSiteSettingKey("newyear"), "newyear");
  const v = validateNewYear({});
  assert.ok(v.message.length > 5);
  assert.equal(v.snow, true);
  assert.equal(v.endsOn, null);
  assert.deepEqual({ ...validateNewYear({ message: " İyi seneler ", snow: false, endsOn: "2027-01-07" }) }, { message: "İyi seneler", snow: false, endsOn: "2027-01-07" });
  assert.equal(validateNewYear({ endsOn: "" }).endsOn, null);
  for (const kotu of [{ message: "x".repeat(121) }, { snow: "evet" }, { endsOn: "2027-02-30" }, { endsOn: "07.01.2027" }, { endsOn: "2027-13-01" }, []]) {
    assert.throws(() => validateNewYear(kotu), ValidationError, JSON.stringify(kotu));
  }
});

test("yılbaşı görünümü: son gün dahil açık, ertesi gün Türkiye saatiyle kapalı; tarih yoksa hiç kapanmaz", () => {
  const a = { endsOn: "2027-01-07" };
  assert.equal(isNewYearOver(a, new Date("2027-01-07T20:59:59Z")), false); // TR 23:59
  assert.equal(isNewYearOver(a, new Date("2027-01-07T21:00:00Z")), true); // TR 8 Ocak 00:00
  assert.equal(isNewYearOver({ endsOn: null }, new Date("2099-01-01T00:00:00Z")), false);
  assert.equal(isNewYearOver(null), false);
});

test("yılbaşı görünümü: geçmiş tarihle açılamaz ama kapatılabilir", () => {
  const simdi = new Date("2027-01-10T10:00:00Z");
  const data = { endsOn: "2027-01-07" };
  assert.throws(() => validateSiteSetting("newyear", { data, status: "published" }, simdi), ValidationError);
  assert.equal(validateSiteSetting("newyear", { data, status: "draft" }, simdi).status, "draft");
});

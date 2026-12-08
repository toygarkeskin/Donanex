"use strict";

import { test } from "node:test";
import assert from "node:assert/strict";

import { ValidationError } from "../../src/domain/shared/errors";
import {
  createBanner,
  assertBannerTransition,
  isBannerLive,
  requireInternalPath
} from "../../src/domain/content/Banner";
import { validateBrandDetails } from "../../src/domain/catalog/Brand";

const GORSEL = "/yuklenen/0123456789abcdef0123456789abcdef.png";
const GECERLI = {
  title: "Yaz kampanyası",
  targetPath: "/urunler?kategori=mouse",
  imageUrl: GORSEL,
  imageAlt: "Kablosuz mouse",
  imageRights: "Üretici basın kiti, yayın izni yazılı"
};

test("banner: geçerli girdi kabul edilir, boş alanlar varsayılan alır", () => {
  const b = createBanner(GECERLI);
  assert.equal(b.placement, "home_hero");
  assert.equal(b.priority, 0);
  assert.equal(b.imageMobileUrl, null);
  assert.equal(b.startsAt, null);
});

test("banner: hak notu, alt metin ve başlık zorunlu", () => {
  for (const eksik of ["title", "imageAlt", "imageRights", "imageUrl", "targetPath"] as const) {
    assert.throws(() => createBanner({ ...GECERLI, [eksik]: "" }), ValidationError, eksik);
  }
});

test("banner: yalnızca panelden yüklenmiş görsel adresi (dış adres ve yol çıkışı reddedilir)", () => {
  for (const kotu of [
    "https://ornek.com/a.png",
    "/yuklenen/../../etc/passwd",
    "/yuklenen/kisa.png",
    "/yuklenen/0123456789abcdef0123456789abcdef.svg",
    "data:image/png;base64,AAAA"
  ]) {
    assert.throws(() => createBanner({ ...GECERLI, imageUrl: kotu }), ValidationError, kotu);
    assert.throws(() => createBanner({ ...GECERLI, imageMobileUrl: kotu }), ValidationError, kotu);
  }
});

test("banner: bağlantı yalnızca site içi yol (açık yönlendirme engeli)", () => {
  assert.equal(requireInternalPath("/urunler?kategori=ram", "Bağlantı"), "/urunler?kategori=ram");
  for (const kotu of ["https://kotu.com", "//kotu.com", "/\\kotu.com", "javascript:alert(1)", "urunler", "/a b", "/a\nb"]) {
    assert.throws(() => requireInternalPath(kotu, "Bağlantı"), ValidationError, kotu);
  }
});

test("banner: bitiş başlangıçtan sonra olmalı, tarih ve sayılar doğrulanır", () => {
  assert.throws(
    () => createBanner({ ...GECERLI, startsAt: "2030-01-02T00:00:00Z", endsAt: "2030-01-01T00:00:00Z" }),
    ValidationError
  );
  assert.throws(() => createBanner({ ...GECERLI, startsAt: "yarın" }), ValidationError);
  assert.throws(() => createBanner({ ...GECERLI, priority: 101 }), ValidationError);
  assert.throws(() => createBanner({ ...GECERLI, sortOrder: 1.5 }), ValidationError);
});

test("banner: durum geçişleri tek noktadan doğrulanır", () => {
  assertBannerTransition("draft", "published");
  assertBannerTransition("published", "paused");
  assertBannerTransition("paused", "published");
  assertBannerTransition("published", "archived");
  assertBannerTransition("archived", "draft");
  assert.throws(() => assertBannerTransition("draft", "paused"), ValidationError);
  assert.throws(() => assertBannerTransition("archived", "published"), ValidationError);
  assert.throws(() => assertBannerTransition("published", "draft"), ValidationError);
});

test("banner: zaman penceresi (zamanlanmış, yayında, süresi dolmuş) okuma anında hesaplanır", () => {
  const simdi = new Date("2030-06-15T12:00:00Z");
  const yayin = (startsAt: string | null, endsAt: string | null, status = "published") => ({ status, startsAt, endsAt });
  assert.equal(isBannerLive(yayin(null, null), simdi), true);
  assert.equal(isBannerLive(yayin("2030-06-16T00:00:00Z", null), simdi), false, "henüz başlamadı");
  assert.equal(isBannerLive(yayin("2030-06-01T00:00:00Z", "2030-06-30T00:00:00Z"), simdi), true);
  assert.equal(isBannerLive(yayin(null, "2030-06-15T12:00:00Z"), simdi), false, "bitiş anı dahil değil");
  assert.equal(isBannerLive(yayin(null, "2030-06-10T00:00:00Z"), simdi), false, "süresi doldu");
  for (const durum of ["draft", "paused", "archived"]) {
    assert.equal(isBannerLive(yayin(null, null, durum), simdi), false, durum);
  }
});

test("marka: ayrıntı doğrulaması (logo yalnızca yüklenmiş görsel, durum ve onay)", () => {
  const m = validateBrandDetails({ name: " Logitech ", logoUrl: GORSEL, verified: true, status: "hidden" });
  assert.equal(m.name, "Logitech");
  assert.equal(m.logoUrl, GORSEL);
  assert.equal(m.verified, true);
  assert.equal(m.status, "hidden");
  const bos = validateBrandDetails({ name: "Yeni" });
  assert.deepEqual([bos.logoUrl, bos.verified, bos.status, bos.description], [null, false, "active", ""]);
  assert.throws(() => validateBrandDetails({ name: "" }), ValidationError);
  assert.throws(() => validateBrandDetails({ name: "X", logoUrl: "https://ornek.com/logo.png" }), ValidationError);
  // Uygulamayla gelen logo kabul edilir; klasör dışına çıkan yol edilmez.
  assert.equal(validateBrandDetails({ name: "X", logoUrl: "/images/markalar/asus.svg" }).logoUrl, "/images/markalar/asus.svg");
  assert.throws(() => validateBrandDetails({ name: "X", logoUrl: "/images/markalar/../x.svg" }), ValidationError);
  assert.throws(() => validateBrandDetails({ name: "X", status: "silinmis" }), ValidationError);
  assert.throws(() => validateBrandDetails({ name: "X", verified: "evet" }), ValidationError);
});

import { validateCategoryDetails } from "../../src/domain/catalog/Category";

test("kategori: ayrıntı doğrulaması (görsel, sıra, durum, SEO sınırları, üst kategori)", () => {
  const k = validateCategoryDetails({
    name: " Ağ Ürünleri ",
    description: "Modem ve yönlendirici",
    imageUrl: GORSEL,
    position: "3",
    status: "hidden",
    seoTitle: "Ağ ürünleri",
    seoDescription: "Modem, yönlendirici ve ağ donanımı"
  });
  assert.equal(k.name, "Ağ Ürünleri");
  assert.equal(k.position, 3);
  assert.equal(k.status, "hidden");
  assert.equal(k.parentId, null);
  const bos = validateCategoryDetails({ name: "Yeni" });
  assert.deepEqual([bos.imageUrl, bos.position, bos.status, bos.seoTitle, bos.description], [null, 0, "active", "", ""]);
  assert.throws(() => validateCategoryDetails({ name: "" }), ValidationError);
  assert.throws(() => validateCategoryDetails({ name: "X", imageUrl: "https://ornek.com/a.png" }), ValidationError);
  assert.throws(() => validateCategoryDetails({ name: "X", status: "silindi" }), ValidationError);
  assert.throws(() => validateCategoryDetails({ name: "X", position: -1 }), ValidationError);
  assert.throws(() => validateCategoryDetails({ name: "X", position: 1.5 }), ValidationError);
  assert.throws(() => validateCategoryDetails({ name: "X", seoTitle: "a".repeat(71) }), ValidationError);
  assert.throws(() => validateCategoryDetails({ name: "X", seoDescription: "a".repeat(161) }), ValidationError);
  assert.throws(() => validateCategoryDetails({ name: "X", parentId: "uuid-degil" }), ValidationError);
});

import { validateSitePage, requireSitePageSlug, isCustomSitePageSlug, sitePagePath } from "../../src/domain/content/SitePage";

test("sayfa: sabit adres ya da kurala uyan ek sayfa adresi; metin ve durum doğrulanır", () => {
  assert.equal(requireSitePageSlug("kvkk"), "kvkk");
  assert.equal(requireSitePageSlug("kargo-bilgisi"), "kargo-bilgisi", "ek sayfa adresi (karar 95)");
  for (const kotu of [undefined, "", "ab", "Buyuk", "çerez", "a--b", "-bas", "son-", "a b", "../x", "x/y", "a".repeat(41), 5]) {
    assert.throws(() => requireSitePageSlug(kotu), ValidationError, String(kotu));
  }
  assert.equal(isCustomSitePageSlug("kvkk"), false, "sabit adres ek sayfa sayılmaz");
  assert.equal(isCustomSitePageSlug("kargo-bilgisi"), true);
  assert.equal(sitePagePath("kvkk"), "/kvkk");
  assert.equal(sitePagePath("kargo-bilgisi"), "/sayfa/kargo-bilgisi");

  const d = validateSitePage({ title: " Başlık ", body: "a\r\n\r\nb", status: "published" });
  assert.equal(d.title, "Başlık");
  assert.equal(d.body, "a\n\nb");
  assert.equal(validateSitePage({ title: "T", body: "x" }).status, "draft");
  assert.throws(() => validateSitePage({ title: "T", body: "" }), ValidationError);
  assert.throws(() => validateSitePage({ title: "", body: "x" }), ValidationError);
  assert.throws(() => validateSitePage({ title: "T", body: "x", status: "archived" }), ValidationError);
  assert.throws(() => validateSitePage({ title: "T", body: "a".repeat(30001) }), ValidationError);
});

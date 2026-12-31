"use strict";

/**
 * Medya kütüphanesi: yükleme güvenliği, kapsam yetkisi, çift yükleme,
 * arşivleme ve kullanım yerleri. Gerçek PostgreSQL ve HTTP üzerinden.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { enabled, skip, startHarness, Client, ADMIN_EMAIL, ADMIN_PASSWORD, DEMO_PASSWORD } from "./helpers";
import { pngOf } from "../unit/mediaFixtures";

const opts = { skip };
type Harness = Awaited<ReturnType<typeof startHarness>>;

let app: Harness;
let admin: Client;
let owner: Client;
let other: Client;
let ownerStore: string;
let otherStore: string;

const hdr = (extra: Record<string, string> = {}) => ({
  "X-Dosya-Adi": encodeURIComponent("Logo Ğüşi.png"),
  ...extra
});

test.before(async () => {
  if (!enabled) return;
  app = await startHarness();
  admin = new Client(app.base);
  assert.ok((await admin.signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).ok);
  owner = new Client(app.base);
  assert.ok((await owner.signIn("teknoloji@donanex.test", DEMO_PASSWORD)).ok);
  ownerStore = (await owner.get("/api/me")).data.stores[0].id;
  other = new Client(app.base);
  assert.ok((await other.signIn("oyuncu@donanex.test", DEMO_PASSWORD)).ok);
  otherStore = (await other.get("/api/me")).data.stores[0].id;
  assert.notEqual(ownerStore, otherStore);
});

test.after(async () => {
  if (app) await app.stop();
});

test("mağaza kendi medyasını yükler; kayıt gerçek tür, ölçü ve güvenli ad taşır", opts, async () => {
  const res = await owner.upload(`/api/stores/${ownerStore}/media`, pngOf(640, 480, 1), "image/png", hdr({
    "X-Alt-Metin": encodeURIComponent("Mağaza logosu"),
    "X-Etiketler": encodeURIComponent("Logo, marka"),
    "X-Kaynak": encodeURIComponent("Kendi tasarımımız"),
    "X-Hak-Durumu": "owned"
  }));
  assert.equal(res.status, 201);
  const media = res.data.media;
  assert.match(media.url, /^\/yuklenen\/[0-9a-f]{32}\.png$/, "diske yazılan ad sunucuda üretilir");
  assert.equal(media.mimeType, "image/png");
  assert.equal(media.width, 640);
  assert.equal(media.height, 480);
  assert.equal(media.originalName, "Logo Ğüşi.png");
  assert.deepEqual(media.tags, ["logo", "marka"]);
  assert.equal(media.publishable, true);
  assert.equal(media.storeId, ownerStore);

  const liste = await owner.get(`/api/stores/${ownerStore}/media`);
  assert.equal(liste.status, 200);
  assert.ok(liste.data.items.some((m: { id: string }) => m.id === media.id));
});

test("kaynağı/hakkı bilinmeyen görsel yayınlanabilir sayılmaz", opts, async () => {
  const res = await owner.upload(`/api/stores/${ownerStore}/media`, pngOf(300, 300, 2), "image/png", hdr());
  assert.equal(res.status, 201);
  assert.equal(res.data.media.rightsStatus, "unknown");
  assert.equal(res.data.media.publishable, false);

  const yayinlanabilir = await owner.get(`/api/stores/${ownerStore}/media?yayinlanabilir=1`);
  assert.ok(!yayinlanabilir.data.items.some((m: { id: string }) => m.id === res.data.media.id));

  // Hak bilgisi kaynak olmadan yetmez; ikisi birlikte yayınlanabilir yapar.
  const eksik = await owner.patch(`/api/stores/${ownerStore}/media/${res.data.media.id}`, { rightsStatus: "licensed" });
  assert.equal(eksik.data.media.publishable, false);
  const tam = await owner.patch(`/api/stores/${ownerStore}/media/${res.data.media.id}`, {
    rightsStatus: "licensed",
    source: "Stok fotoğraf sağlayıcısı",
    altText: "Klavye",
    tags: ["klavye"]
  });
  assert.equal(tam.status, 200);
  assert.equal(tam.data.media.publishable, true);
  assert.equal(tam.data.media.altText, "Klavye");
});

test("sahte, yanlış türde ve aşırı büyük dosya reddedilir; hiçbir kayıt açılmaz", opts, async () => {
  const once = (await owner.get(`/api/stores/${ownerStore}/media`)).data.total;

  const html = await owner.upload(`/api/stores/${ownerStore}/media`, Buffer.from("<script>1</script>"), "image/png", hdr());
  assert.equal(html.status, 400, "imza tutmuyor");

  const svg = await owner.upload(`/api/stores/${ownerStore}/media`, Buffer.from("<svg/>"), "image/svg+xml", hdr());
  assert.equal(svg.status, 415, "SVG kapıda durur");

  const buyuk = await owner.upload(`/api/stores/${ownerStore}/media`, pngOf(500, 500, 5 * 1024 * 1024), "image/png", hdr());
  assert.equal(buyuk.status, 400);

  const olcu = await owner.upload(`/api/stores/${ownerStore}/media`, pngOf(9000, 9000), "image/png", hdr());
  assert.equal(olcu.status, 400);

  assert.equal((await owner.get(`/api/stores/${ownerStore}/media`)).data.total, once);
});

test("mağaza başka mağazanın medyasını göremez, değiştiremez, arşivleyemez", opts, async () => {
  const mine = await owner.upload(`/api/stores/${ownerStore}/media`, pngOf(200, 200, 3), "image/png", hdr());
  const id = mine.data.media.id;

  // Yabancı mağaza numarasıyla uç kapıda 403.
  assert.equal((await other.get(`/api/stores/${ownerStore}/media`)).status, 403);
  assert.equal((await other.upload(`/api/stores/${ownerStore}/media`, pngOf(200, 200, 9), "image/png", hdr())).status, 403);

  // Kendi mağaza numarasıyla ama başkasının kayıt numarasıyla: kayıt varlığını sızdırmaz (404).
  assert.equal((await other.patch(`/api/stores/${otherStore}/media/${id}`, { altText: "ele geçirildi" })).status, 404);
  assert.equal((await other.post(`/api/stores/${otherStore}/media/${id}/archive`, {})).status, 404);
  assert.equal((await other.get(`/api/stores/${otherStore}/media/${id}/usage`)).status, 404);

  // Platform kapsamı mağaza kullanıcısına kapalı.
  assert.equal((await owner.get("/api/admin/media")).status, 403);
  assert.equal((await owner.upload("/api/admin/media", pngOf(200, 200, 10), "image/png", hdr())).status, 403);

  // Müşteri ve anonim hiçbir uca giremez.
  const musteri = new Client(app.base);
  assert.ok((await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD)).ok);
  assert.equal((await musteri.get(`/api/stores/${ownerStore}/media`)).status, 403);
  assert.equal((await new Client(app.base).get("/api/admin/media")).status, 401);
});

test("platform medyasını yalnızca platform yöneticisi yönetir ve mağaza listesine karışmaz", opts, async () => {
  const res = await admin.upload("/api/admin/media", pngOf(1200, 400, 4), "image/png", hdr({ "X-Hak-Durumu": "owned", "X-Kaynak": encodeURIComponent("Donanex") }));
  assert.equal(res.status, 201);
  assert.equal(res.data.media.storeId, null);

  const admListe = await admin.get("/api/admin/media");
  assert.ok(admListe.data.items.some((m: { id: string }) => m.id === res.data.media.id));
  const magListe = await owner.get(`/api/stores/${ownerStore}/media`);
  assert.ok(!magListe.data.items.some((m: { id: string }) => m.id === res.data.media.id));

  // Mağaza yolundan platform kaydına ulaşılamaz.
  assert.equal((await owner.patch(`/api/stores/${ownerStore}/media/${res.data.media.id}`, { altText: "x" })).status, 404);
});

test("çift yükleme yeni kayıt açmaz ve fazladan dosya bırakmaz", opts, async () => {
  const icerik = pngOf(333, 222, 11);
  const ilk = await owner.upload(`/api/stores/${ownerStore}/media`, icerik, "image/png", hdr());
  assert.equal(ilk.status, 201);
  const ikinci = await owner.upload(`/api/stores/${ownerStore}/media`, icerik, "image/png", hdr());
  assert.equal(ikinci.status, 200);
  assert.equal(ikinci.data.duplicate, true);
  assert.equal(ikinci.data.media.id, ilk.data.media.id);

  const { rows } = await app.pool.query("SELECT COUNT(*)::int AS n FROM media_assets WHERE sha256 = $1 AND store_id = $2", [
    require("node:crypto").createHash("sha256").update(icerik).digest("hex"),
    ownerStore
  ]);
  assert.equal(rows[0].n, 1);

  // Başka mağaza aynı içeriği kendi kapsamında yükleyebilir.
  const baska = await other.upload(`/api/stores/${otherStore}/media`, icerik, "image/png", hdr());
  assert.equal(baska.status, 201);
  assert.notEqual(baska.data.media.id, ilk.data.media.id);
});

const hakli = hdr({ "X-Hak-Durumu": "owned", "X-Kaynak": encodeURIComponent("Kendi çekimimiz") });

test("hakkı belirsiz kütüphane görseli yayına çıkamaz; taslakta durur, yayındaki kayıt bozulmaz", opts, async () => {
  const yukle = async (uc: string, kim: Client, tohum: number) => (await kim.upload(uc, pngOf(310, 310, tohum), "image/png", hdr())).data.media;
  const uc = `/api/stores/${ownerStore}/products`;
  const media = await yukle(`/api/stores/${ownerStore}/media`, owner, 41);
  const urun = { name: "Hak Denetimi Ürünü", description: "Görsel hakkı denetlenir.", price: "50.00", stock: 1, imageUrl: media.url };

  const engel = await owner.post(uc, { ...urun, status: "active" });
  assert.equal(engel.status, 400);
  assert.match(engel.data.message, /kullanım hakkı/);
  const taslak = await owner.post(uc, { ...urun, status: "draft" });
  assert.equal(taslak.status, 201, JSON.stringify(taslak.data));
  const adres = `${uc}/${taslak.data.id ?? taslak.data.product.id}`;
  assert.equal((await owner.put(adres, { ...urun, status: "active" })).status, 400, "düzenleyerek de yayına çıkmaz");
  assert.equal((await owner.patch(`${adres}/status`, { status: "active" })).status, 400, "durum değiştirerek de çıkmaz");

  // Kural gelmeden önce yayına çıkmış kayıt düzenlenebilir; yeni hakkı belirsiz görsel eklenemez.
  await app.pool.query("UPDATE products SET status = 'active' WHERE id = $1", [adres.split("/").pop()]);
  assert.equal((await owner.put(adres, { ...urun, price: "60.00", status: "active" })).status, 200);
  const ikinci = await yukle(`/api/stores/${ownerStore}/media`, owner, 42);
  assert.equal((await owner.put(adres, { ...urun, galleryUrls: [ikinci.url], status: "active" })).status, 400);

  // Hak bilgisi girilince yayına çıkar.
  await owner.patch(`/api/stores/${ownerStore}/media/${ikinci.id}`, { source: "Kendi çekimimiz", rightsStatus: "owned" });
  assert.equal((await owner.put(adres, { ...urun, galleryUrls: [ikinci.url], status: "active" })).status, 200);

  const platform = await yukle("/api/admin/media", admin, 43);
  const kategori = { name: "Hak Denetimi Kategorisi", imageUrl: platform.url };
  assert.equal((await admin.post("/api/admin/categories", { ...kategori, status: "active" })).status, 400);
  assert.equal((await admin.post("/api/admin/categories", { ...kategori, status: "hidden" })).status, 201);
  const marka = { name: "Hak Denetimi Markası", logoUrl: platform.url };
  assert.equal((await admin.post("/api/admin/brands", { ...marka, status: "active" })).status, 400);
  assert.equal((await admin.post("/api/admin/brands", { ...marka, status: "hidden" })).status, 201);
});

test("kullanım yerleri gösterilir; kullanımdaki medya arşivlenemez, boştaki arşivlenir", opts, async () => {
  const yukleme = await owner.upload(`/api/stores/${ownerStore}/media`, pngOf(256, 256, 12), "image/png", hakli);
  assert.equal(yukleme.status, 201, JSON.stringify(yukleme.data));
  const media = yukleme.data.media;

  const urun = await owner.post(`/api/stores/${ownerStore}/products`, {
    name: "Medya Kullanım Ürünü",
    description: "Medya kütüphanesinden görsel kullanır.",
    price: "99.90",
    stock: 1,
    imageUrl: media.url
  });
  assert.equal(urun.status, 201);

  const kullanim = await owner.get(`/api/stores/${ownerStore}/media/${media.id}/usage`);
  assert.equal(kullanim.status, 200);
  assert.ok(kullanim.data.usage.some((u: { kind: string; name: string }) => u.kind === "product" && u.name === "Medya Kullanım Ürünü"));

  const engel = await owner.post(`/api/stores/${ownerStore}/media/${media.id}/archive`, {});
  assert.equal(engel.status, 409, "kullanımdaki görsel körlemesine arşivlenmez");

  const bosta = await owner.upload(`/api/stores/${ownerStore}/media`, pngOf(256, 257, 13), "image/png", hdr());
  const arsiv = await owner.post(`/api/stores/${ownerStore}/media/${bosta.data.media.id}/archive`, {});
  assert.equal(arsiv.status, 200);
  assert.ok(arsiv.data.media.archivedAt);
  const arsivle = () => owner.post(`/api/stores/${ownerStore}/media/${bosta.data.media.id}/archive`, {});
  assert.equal((await arsivle()).status, 200, "yeniden arşivleme sessizce başarılı");
  const denetim = await app.pool.query("SELECT 1 FROM audit_log WHERE action = 'media.archived' AND resource_id = $1", [bosta.data.media.id]);
  assert.equal(denetim.rows.length, 1, "arşivleme bir kez kaydedilir");

  // Arşivli kayıt varsayılan listeden çıkar, arşiv listesinde görünür ve düzenlenemez.
  const aktif = await owner.get(`/api/stores/${ownerStore}/media`);
  assert.ok(!aktif.data.items.some((m: { id: string }) => m.id === bosta.data.media.id));
  const arsivListe = await owner.get(`/api/stores/${ownerStore}/media?arsiv=1`);
  assert.ok(arsivListe.data.items.some((m: { id: string }) => m.id === bosta.data.media.id));
  assert.equal((await owner.patch(`/api/stores/${ownerStore}/media/${bosta.data.media.id}`, { altText: "x" })).status, 409);

  // Dosya silinmedi: yayındaki adres hâlâ açılır.
  assert.equal((await fetch(`${app.base}${bosta.data.media.url}`)).status, 200);
});

test("medya izinleri tohumlandı: sahip tam, çalışan yalnız okur ve yükler", opts, async () => {
  const { rows } = await app.pool.query(
    "SELECT role_code, permission_code FROM role_permissions WHERE permission_code LIKE 'media:%' ORDER BY 1, 2"
  );
  const by = (role: string) => rows.filter((r) => r.role_code === role).map((r) => r.permission_code);
  assert.deepEqual(by("STORE_OWNER"), ["media:archive", "media:read", "media:update", "media:upload"]);
  assert.deepEqual(by("STORE_STAFF"), ["media:read", "media:upload"]);
  assert.equal(by("SYSTEM_ADMIN").length, 4);
  assert.equal(by("CUSTOMER").length, 0);
});

test("kategori görseli ve banner kullanımı da sayılır; kullanımdaki medya arşivlenemez", opts, async () => {
  const kat = await admin.upload("/api/admin/media", pngOf(400, 300, 21), "image/png", hdr());
  assert.equal(kat.status, 201, JSON.stringify(kat.data));
  const ban = await admin.upload("/api/admin/media", pngOf(1200, 500, 22), "image/png", hdr());
  assert.equal(ban.status, 201, JSON.stringify(ban.data));

  await app.pool.query("INSERT INTO categories (id, slug, name, image_url) VALUES (gen_random_uuid(), 'medya-test-kat', 'Medya Test Kategorisi', $1)", [kat.data.media.url]);
  await app.pool.query(
    `INSERT INTO banners (placement, title, target_path, image_url, image_alt, image_rights)
     VALUES ('home-hero', 'Medya Test Banner', '/urunler', $1, 'alt', 'Donanex')`,
    [ban.data.media.url]
  );

  const k = await admin.get(`/api/admin/media/${kat.data.media.id}/usage`);
  assert.ok(k.data.usage.some((u: { kind: string }) => u.kind === "category"));
  const b = await admin.get(`/api/admin/media/${ban.data.media.id}/usage`);
  assert.ok(b.data.usage.some((u: { kind: string }) => u.kind === "banner"));

  assert.equal((await admin.post(`/api/admin/media/${kat.data.media.id}/archive`, {})).status, 409);
  assert.equal((await admin.post(`/api/admin/media/${ban.data.media.id}/archive`, {})).status, 409);
});

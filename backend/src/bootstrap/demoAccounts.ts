"use strict";

import type { Repositories, Row, Services } from "../application/shared/contracts";
import { Product, ProductStatus } from "../domain/catalog/Product";
import { DEMO_CUSTOMER_ID, DEMO_STORE_ID, DEMO_STORE_OWNER_ID } from "../domain/identity/DemoAccount";
import { RoleCodes } from "../domain/identity/Role";
import { Order } from "../domain/ordering/Order";
import { OrderStatus, PackageStatus, type PackageStatusKind } from "../domain/ordering/OrderStatus";
import { StoreStatus } from "../domain/stores/Store";
import { slugify } from "../domain/shared/guards";

/**
 * Parolasız tanıtım hesapları ve örnek kayıtları (bkz. domain/identity/DemoAccount).
 *
 * Bir kez kurulur: demo mağazası varsa hiçbir şeye dokunmaz. Bütün kişiler
 * uydurma, adresler ".test" uzantılıdır. Hesapların parolası rastgele üretilir
 * ve hiçbir yere yazılmaz; girişin tek yolu demo düğmesidir.
 */
const GUN = 24 * 60 * 60 * 1000;
const gorsel = (ad: string) => `/images/urunler/${ad}`;

const URUNLER: readonly (readonly [string, string, number, number, string, string])[] = [
  ["Kuzey Pro 15 Dizüstü", "16 GB bellek, 512 GB SSD, 15.6 inç ekran. Örnek ürün.", 38500, 9, "Laptop", gorsel("laptop.jpg")],
  ["Kuzey G7 Ekran Kartı", "8 GB bellekli, çift fanlı ekran kartı. Örnek ürün.", 21500, 2, "Ekran Kartı", gorsel("asusdual.jpg")],
  ["Kuzey K1 Mekanik Klavye", "Türkçe Q düzen, sessiz anahtar. Örnek ürün.", 3200, 24, "Klavye", gorsel("klavye.png")],
  ["Kuzey M2 Kablosuz Mouse", "Hafif gövde, 70 saat pil. Örnek ürün.", 1900, 31, "Mouse", gorsel("katalog/rival.png")],
  ["Kuzey S3 Kulaklık", "Mikrofonlu, hafızalı köpük yastıklı. Örnek ürün.", 2700, 3, "Kulaklık", gorsel("katalog/razerkrakenv3.jpg")],
  ["Kuzey P1 Oyun Kumandası", "Bluetooth bağlantılı, titreşimli. Örnek ürün.", 2400, 12, "Oyun Kumandası", gorsel("xboxkolmavi.jpg")]
];

interface OrnekSiparis {
  /** null: demo müşterisinin kendi siparişi; dolu ise üyeliksiz uydurma alıcı. */
  readonly alici: string | null;
  readonly gunOnce: number;
  readonly kalemler: readonly (readonly [urun: number, adet: number])[];
  readonly durum: PackageStatusKind;
}

const SIPARISLER: readonly OrnekSiparis[] = [
  { alici: null, gunOnce: 26, kalemler: [[0, 1]], durum: PackageStatus.DELIVERED },
  { alici: "Selin Örnek", gunOnce: 22, kalemler: [[2, 1], [3, 1]], durum: PackageStatus.DELIVERED },
  { alici: "Kerem Örnek", gunOnce: 17, kalemler: [[1, 1]], durum: PackageStatus.DELIVERED },
  { alici: null, gunOnce: 12, kalemler: [[4, 1], [3, 1]], durum: PackageStatus.DELIVERED },
  { alici: "Deniz Örnek", gunOnce: 8, kalemler: [[5, 2]], durum: PackageStatus.DELIVERED },
  { alici: "Selin Örnek", gunOnce: 4, kalemler: [[0, 1], [2, 1]], durum: PackageStatus.SHIPPED },
  { alici: null, gunOnce: 2, kalemler: [[2, 1]], durum: PackageStatus.SHIPPED },
  { alici: "Ece Örnek", gunOnce: 1, kalemler: [[3, 2]], durum: PackageStatus.PREPARING },
  { alici: "Kerem Örnek", gunOnce: 0, kalemler: [[4, 1]], durum: PackageStatus.PENDING }
];

const ADRES = {
  phone: "05550000000",
  city: "İstanbul",
  district: "Kadıköy",
  line: "Örnek Mahallesi, Deneme Sokak No:1",
  postalCode: "34000"
};
const MUSTERI = { fullName: "Demo Müşteri", email: "demo-musteri@donanex.test" };
const SAHIP = { fullName: "Demo Mağaza", email: "demo-magaza@donanex.test" };

type Gerekli = Pick<Services, "unitOfWork" | "passwordHasher" | "opaqueTokens" | "ids" | "clock" | "logger" | "platformCommissionBps">;

export async function ensureDemoAccounts(services: Gerekli): Promise<boolean> {
  const { unitOfWork, passwordHasher, opaqueTokens, logger } = services;
  if (await unitOfWork.run(({ stores }) => stores.exists(DEMO_STORE_ID))) return false;

  const passwordHash = await passwordHasher.hash(opaqueTokens.generate());
  await unitOfWork.run((repos) => kur(repos, services, passwordHash));
  logger.info("Demo girişi hesapları ve örnek kayıtları kuruldu");
  return true;
}

async function kur(repos: Repositories, { opaqueTokens, ids, clock, platformCommissionBps }: Gerekli, passwordHash: string): Promise<void> {
  const simdi = clock.now().getTime();

  for (const [id, kisi] of [[DEMO_CUSTOMER_ID, MUSTERI], [DEMO_STORE_OWNER_ID, SAHIP]] as const) {
    const user = await repos.users.createIfEmailFree({ id, ...kisi, phone: null, passwordHash });
    if (!user) throw new Error(`Demo hesabı kurulamadı: ${kisi.email} başka bir hesapta kayıtlı.`);
    await repos.users.markEmailVerified(id);
    await repos.roles.assign({ userId: id, roleCode: RoleCodes.CUSTOMER, storeId: null });
  }
  await repos.users.addAddress(DEMO_CUSTOMER_ID, { id: ids.uuid(), title: "Ev", ...ADRES, fullName: MUSTERI.fullName });

  const store = await repos.stores.create({
    id: DEMO_STORE_ID,
    slug: "demo-kuzey-donanim",
    name: "Kuzey Donanım (demo)",
    description: "Mağaza panelini göstermek için örnek kayıtlar. Vitrinde yer almaz, satış yapmaz.",
    contactEmail: SAHIP.email,
    phone: "0850 000 00 00",
    taxNumber: null,
    status: StoreStatus.SUSPENDED,
    ownerUserId: DEMO_STORE_OWNER_ID
  });
  await repos.roles.assign({ userId: DEMO_STORE_OWNER_ID, roleCode: RoleCodes.STORE_OWNER, storeId: store.id });

  await repos.stockMovements.setContext({ reason: "seed" });
  const urunler: Row[] = [];
  for (const [name, description, price, stock, kategori, imageUrl] of URUNLER) {
    const categoryId = (await repos.categories.findBySlug(slugify(kategori)))?.id ?? null;
    const urun = Product.create({ id: ids.uuid(), storeId: store.id, categoryId, name, description, price, stock, imageUrl, status: ProductStatus.ACTIVE });
    urunler.push(await repos.products.create({ ...urun, slug: await repos.products.reserveSlug(store.id, urun.slug) }));
  }
  const urunHaritasi = new Map(
    urunler.map((u) => [
      u.id,
      { id: u.id, name: u.name, priceCents: Number(u.priceCents), stock: u.stock, status: u.status, imageUrl: u.imageUrl, storeId: store.id, storeName: store.name, storeStatus: StoreStatus.ACTIVE }
    ])
  );

  const paketler: Row[] = [];
  for (const [sira, ornek] of SIPARISLER.entries()) {
    const fullName = ornek.alici ?? MUSTERI.fullName;
    const email = ornek.alici ? `${slugify(ornek.alici)}@donanex.test` : MUSTERI.email;
    const tarih = new Date(simdi - ornek.gunOnce * GUN);
    const taslak = Order.place({
      userId: ornek.alici ? null : DEMO_CUSTOMER_ID,
      checkout: Order.validateCheckout({ contact: { email, fullName, phone: ADRES.phone }, shippingAddress: { ...ADRES, fullName } }),
      lines: ornek.kalemler.map(([u, quantity]) => ({ productId: urunler[u].id, quantity })),
      products: urunHaritasi
    });
    const siparis = await repos.orders.create({
      id: ids.uuid(),
      orderNumber: await repos.orders.nextOrderNumber(),
      trackingCodeHash: opaqueTokens.hash(opaqueTokens.generate()),
      placedAt: tarih,
      commissionBps: platformCommissionBps,
      ...taslak
    });
    await repos.orders.recordPayment({
      id: ids.uuid(),
      orderId: siparis.id,
      provider: "simulated",
      status: "succeeded",
      amountCents: taslak.total.cents,
      reference: `SIM-DEMO-GEZI${sira + 1}`,
      createdAt: tarih
    });

    const paket = (await repos.orders.listPackages(siparis.id))[0];
    const teslim = ornek.durum === PackageStatus.DELIVERED;
    await repos.orders.setStatus(siparis.id, teslim ? OrderStatus.COMPLETED : OrderStatus.PAID);
    if (teslim || ornek.durum === PackageStatus.SHIPPED) {
      await repos.orders.setPackageShipping(paket.id, store.id, { carrier: "Örnek Kargo", trackingNumber: `ORNEK${1000 + sira}`, trackingUrl: null });
    }
    if (ornek.durum !== PackageStatus.PENDING) await repos.orders.setPackageStatus(paket.id, ornek.durum);
    await repos.db.query(
      `UPDATE order_packages SET created_at = $2, delivered_at = CASE WHEN status = 'delivered' THEN $2::timestamptz + INTERVAL '2 days' END WHERE id = $1`,
      [paket.id, tarih]
    );
    paketler.push({ orderId: siparis.id, orderNumber: siparis.orderNumber, packageId: paket.id, kalemler: ornek.kalemler });
  }

  /* Demo müşterisinin bir iade ve bir garanti talebi: iki panelde de aynı kayıt görünür. */
  const kalem = (u: number) => ({
    productId: urunler[u].id,
    productName: urunler[u].name,
    unitPriceCents: Number(urunler[u].priceCents),
    quantity: 1
  });
  const talep = (p: Row) => ({ id: ids.uuid(), orderId: p.orderId, packageId: p.packageId, storeId: store.id, userId: DEMO_CUSTOMER_ID });
  await repos.returns.create({
    ...talep(paketler[3]),
    reference: await repos.returns.nextReference(),
    reason: "changed_mind",
    note: "Kulaklık beklediğimden büyük geldi.",
    items: [kalem(4)]
  });
  await repos.warranty.create({
    ...talep(paketler[0]),
    reference: await repos.warranty.nextReference(),
    ...kalem(0),
    description: "Ekranın sol kenarında ışık sızması var."
  });

  for (const [fullName, userId, subject, message, yanit] of [
    [MUSTERI.fullName, DEMO_CUSTOMER_ID, "Klavyenin faturası", "Siparişimin faturasını nereden indirebilirim?", "Faturanız sipariş ayrıntısında, kargo bilgisinin altında."],
    ["Ece Örnek", null, "Mouse ne zaman kargoda?", "Dün sipariş verdim, kargoya ne zaman verilir?", null]
  ] as const) {
    const destek = await repos.support.createTicket({
      id: ids.uuid(),
      userId,
      storeId: store.id,
      orderId: null,
      email: userId ? MUSTERI.email : `${slugify(fullName)}@donanex.test`,
      fullName,
      subject,
      message,
      status: yanit ? "answered" : "open"
    });
    if (yanit) {
      await repos.support.addMessage({ id: ids.uuid(), ticketId: destek.id, authorUserId: DEMO_STORE_OWNER_ID, body: yanit, isStaff: true });
    }
  }

  const bildirim = (scope: "user" | "store", kind: string, title: string, body: string, url: string) => ({
    id: ids.uuid(),
    scope,
    scopeId: scope === "user" ? DEMO_CUSTOMER_ID : DEMO_STORE_ID,
    kind,
    title,
    body,
    url
  });
  const panel = `/magaza/${DEMO_STORE_ID}`;
  await repos.notifications.addMany({
    items: [
      bildirim("user", "order.package_status_changed", "Siparişiniz kargoda", `${paketler[6].orderNumber} numaralı sipariş yola çıktı.`, `/hesabim/siparisler/${paketler[6].orderNumber}`),
      bildirim("user", "support.ticket_answered", "Destek talebiniz yanıtlandı", "Klavyenin faturası", "/hesabim/destek"),
      bildirim("store", "order.placed", "Yeni sipariş", `${paketler[8].orderNumber} hazırlanmayı bekliyor.`, `${panel}/siparisler`),
      bildirim("store", "return.requested", "Yeni iade talebi", urunler[4].name, `${panel}/iadeler`)
    ]
  });
}

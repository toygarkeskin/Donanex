"use strict";

import type { Row, Services } from "../../src/application/shared/contracts";
import type { FakeState } from "./fakes";

/**
 * Mağaza kuponu: indirim hesabı, satırlara dağıtım, geçerlilik kuralları ve
 * siparişe uygulanması (sahte unit of work ile).
 */
import test from "node:test";
import assert from "node:assert/strict";

import { CommandBus } from "../../src/application/shared/cqrs/bus";
import ordering from "../../src/application/ordering";
import { ConflictError, ForbiddenError, ValidationError } from "../../src/domain/shared/errors";
import { AccessPolicy } from "../../src/domain/identity/AccessPolicy";
import { RoleCodes } from "../../src/domain/identity/Role";
import {
  allocateDiscount,
  assertCouponUsable,
  couponDiscountCents,
  normalizeCouponCode,
  validateCouponInput,
  type CouponRule
} from "../../src/domain/ordering/Coupon";
import { createStore, fakeOpaqueTokens, fixedClock, fakeIds, TRACKING_CODE } from "./fakes";
import { InMemoryCache } from "../../src/infrastructure/cache/RedisCache";

const NOW = new Date("2026-01-15T10:00:00.000Z");
const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const P3 = "33333333-3333-4333-8333-333333333333";
const S1 = "aaaaaaa1-1111-4111-8111-111111111111";
const S2 = "bbbbbbb2-2222-4222-8222-222222222222";
const U1 = "ccccccc1-1111-4111-8111-111111111111";
const K1 = "fffffff1-1111-4111-8111-111111111111";

const kural = (o: Partial<CouponRule> = {}): CouponRule => ({
  id: K1,
  storeId: S1,
  storeName: "Mağaza A",
  code: "YUZDE10",
  kind: "percent",
  value: 10,
  minSubtotalCents: 0,
  maxDiscountCents: null,
  startsAt: "2026-01-01T00:00:00.000Z",
  endsAt: null,
  usageLimit: null,
  perUserLimit: 1,
  active: true,
  ...o
});

/* ------------------------------------------------------------ domain */

test("Kupon kodu büyük harfe çevrilir; geçersiz karakter reddedilir", () => {
  assert.equal(normalizeCouponCode("  yaz-2026 "), "YAZ-2026");
  assert.equal(normalizeCouponCode("indirim"), "INDIRIM");
  assert.throws(() => normalizeCouponCode("ab"), ValidationError);
  assert.throws(() => normalizeCouponCode("YAZ 2026"), ValidationError);
  assert.throws(() => normalizeCouponCode(undefined), ValidationError);
});

test("Yüzde indirim aşağı yuvarlanır ve üst sınırla kesilir", () => {
  assert.equal(couponDiscountCents(kural({ value: 10 }), 9999), 999);
  assert.equal(couponDiscountCents(kural({ value: 50, maxDiscountCents: 2000 }), 10000), 2000);
  assert.equal(couponDiscountCents(kural({ kind: "fixed", value: 1500 }), 10000), 1500);
});

test("İndirim satırlara orantılı dağılır, toplam tam tutar eder", () => {
  const paylar = allocateDiscount([10000, 2500, 1], 1001);
  assert.equal(paylar.reduce((a, b) => a + b, 0), 1001);
  paylar.forEach((pay, i) => assert.ok(pay <= [10000, 2500, 1][i]));
  assert.deepEqual(allocateDiscount([300, 300, 300], 100), [34, 33, 33]);
  assert.deepEqual(allocateDiscount([500], 0), [0]);
  // Büyük tutarlarda taşma yok.
  const buyuk = allocateDiscount([90_000_000_000, 9_000_000_000], 9_000_000_001);
  assert.equal(buyuk[0] + buyuk[1], 9_000_000_001);
});

test("Kupon tanımı doğrulanır: yüzde aralığı, sabit tutarda en az sepet, tarih", () => {
  const yuzde = validateCouponInput({ code: "kis10", kind: "percent", percent: 10, maxDiscount: "250" }, NOW);
  assert.equal(yuzde.code, "KIS10");
  assert.equal(yuzde.value, 10);
  assert.equal(yuzde.maxDiscountCents, 25000);
  assert.equal(yuzde.perUserLimit, 1);

  const sabit = validateCouponInput({ code: "SABIT100", kind: "fixed", amount: "100", minSubtotal: "500" }, NOW);
  assert.equal(sabit.value, 10000);
  assert.equal(sabit.minSubtotalCents, 50000);

  assert.throws(() => validateCouponInput({ code: "COK90", kind: "percent", percent: 95 }, NOW), ValidationError);
  assert.throws(() => validateCouponInput({ code: "SABIT", kind: "fixed", amount: "100" }, NOW), ValidationError);
  assert.throws(
    () => validateCouponInput({ code: "GECMIS", kind: "percent", percent: 5, endsAt: "2026-01-01" }, NOW),
    ValidationError
  );
  assert.throws(() => validateCouponInput({ code: "TUR1", kind: "bedava" }, NOW), ValidationError);
});

test("Geçersiz kupon müşteriye nedenini söyleyen 409 verir", () => {
  const dene = (c: CouponRule, o: Partial<{ storeSubtotalCents: number | null; totalUsed: number; buyerUsed: number }> = {}) =>
    assertCouponUsable(c, { now: NOW, storeSubtotalCents: 10000, totalUsed: 0, buyerUsed: 0, ...o });

  assert.doesNotThrow(() => dene(kural()));
  assert.throws(() => dene(kural({ active: false })), /artık geçerli değil/);
  assert.throws(() => dene(kural({ startsAt: "2026-02-01T00:00:00Z" })), /henüz başlamadı/);
  assert.throws(() => dene(kural({ endsAt: "2026-01-10T00:00:00Z" })), /süresi doldu/);
  assert.throws(() => dene(kural(), { storeSubtotalCents: null }), /yalnızca "Mağaza A" ürünlerinde/);
  assert.throws(() => dene(kural({ minSubtotalCents: 50000 })), /en az 500,00 TL/);
  assert.throws(() => dene(kural({ usageLimit: 3 }), { totalUsed: 3 }), /kullanım hakkı doldu/);
  assert.throws(() => dene(kural({ perUserLimit: 2 }), { buyerUsed: 2 }), /kullanım hakkınız doldu/);
  try {
    dene(kural({ active: false }));
  } catch (hata) {
    assert.ok(hata instanceof ConflictError);
    assert.equal((hata as ConflictError).details?.reason, "coupon_invalid");
  }
});

/* ------------------------------------------------------- siparişte */

const urun = (o: Row) => ({
  id: P1,
  name: "Ürün A",
  priceCents: 10000,
  stock: 10,
  status: "active",
  imageUrl: "/a.png",
  storeId: S1,
  storeName: "Mağaza A",
  storeStatus: "active",
  ...o
});

const checkout = {
  contact: { email: "ali@example.com", fullName: "Ali Veli", phone: "0555 000 00 00" },
  shippingAddress: { fullName: "Ali Veli", city: "İstanbul", district: "Kadıköy", line: "Adres 1" }
};

function kur(seed: Partial<FakeState> = {}) {
  const store = createStore({
    products: [
      urun({}),
      urun({ id: P3, name: "Ürün C", priceCents: 3333 }),
      urun({ id: P2, priceCents: 2500, storeId: S2, storeName: "Mağaza B" })
    ],
    coupons: [kural() as unknown as Row],
    ...seed
  });
  const services = {
    unitOfWork: store.unitOfWork,
    opaqueTokens: fakeOpaqueTokens,
    clock: fixedClock(),
    ids: fakeIds,
    paymentsMode: "simulated",
    cache: new InMemoryCache(),
    transientStore: new InMemoryCache(),
    secretBox: { seal: (t: string) => t, open: (t: string) => t }
  };
  const bus = new CommandBus<Row>();
  for (const [Message, Handler] of ordering.commandHandlers) {
    bus.register(Message, new Handler(services as unknown as Services));
  }
  return { store, bus };
}

async function siparis(
  bus: CommandBus<Row>,
  { userId = U1, lines = [[P1, 2]], couponCode, expectedTotalCents }: { userId?: string | null; lines?: [string, number][]; couponCode?: string; expectedTotalCents?: number } = {}
) {
  let cartId: string | null = null;
  for (const [productId, quantity] of lines) {
    const r = await bus.execute<Row>(new ordering.AddToCartCommand({ userId, guestCartId: cartId, productId, quantity }));
    cartId = r.cartId as string | null;
  }
  return bus.execute<Row>(
    new ordering.PlaceOrderCommand({ userId, guestCartId: cartId, checkout: { ...checkout, couponCode, expectedTotalCents } })
  );
}

test("Kupon yalnızca kendi mağazasının paketine uygulanır; toplam ve satırlar indirimli yazılır", async () => {
  const { bus, store } = kur();
  const order = await siparis(bus, { lines: [[P1, 2], [P3, 1], [P2, 2]], couponCode: "yuzde10" });

  // Mağaza A: 20000 + 3333 = 23333 → %10 = 2333; Mağaza B: 5000 indirimsiz.
  assert.equal(order.discount.cents, 2333);
  assert.equal(order.total.cents, 23333 + 5000 - 2333);
  assert.equal(order.couponCode, "YUZDE10");
  const a = store.state.packages.find((p) => p.storeId === S1)!;
  const b = store.state.packages.find((p) => p.storeId === S2)!;
  assert.equal(a.discountCents, 2333);
  assert.equal(a.couponCode, "YUZDE10");
  assert.equal(b.discountCents, 0);
  assert.equal(store.state.couponRedemptions.length, 1);
  assert.equal(store.state.couponRedemptions[0].packageId, a.id);
  assert.equal(store.state.couponRedemptions[0].discountCents, 2333);
  assert.equal(store.state.couponRedemptions[0].buyerKey, `hash:kullanici:${U1}`);
});

test("Ekrandaki toplam indirimli toplamla karşılaştırılır", async () => {
  const { bus } = kur();
  const order = await siparis(bus, { couponCode: "YUZDE10", expectedTotalCents: 18000 });
  assert.equal(order.total.cents, 18000);

  const { bus: bus2 } = kur();
  await assert.rejects(siparis(bus2, { couponCode: "YUZDE10", expectedTotalCents: 20000 }), /fiyatlar değişti/);
});

test("Kişi başı sınır dolunca ikinci sipariş açılmaz; başka alıcı kullanabilir", async () => {
  const { bus, store } = kur();
  await siparis(bus, { couponCode: "YUZDE10" });
  await assert.rejects(siparis(bus, { couponCode: "YUZDE10" }), /kullanım hakkınız doldu/);
  const misafir = await siparis(bus, { userId: null, couponCode: "YUZDE10" });
  assert.equal(misafir.discount.cents, 2000);
  assert.equal(store.state.couponRedemptions.length, 2);
});

test("İptal edilen siparişteki kullanım hakkı geri döner", async () => {
  const { bus, store } = kur();
  const ilk = await siparis(bus, { couponCode: "YUZDE10" });
  await bus.execute<Row>(new ordering.CancelOrderCommand({ userId: U1, orderId: ilk.orderId }));
  assert.equal(store.state.packages.find((p) => p.orderId === ilk.orderId)?.status, "cancelled");
  const ikinci = await siparis(bus, { couponCode: "YUZDE10" });
  assert.equal(ikinci.discount.cents, 2000);
});

test("Geçersiz kuponla sipariş açılmaz, stok ve sepet değişmez", async () => {
  const { bus, store } = kur();
  await assert.rejects(siparis(bus, { lines: [[P2, 1]], couponCode: "YUZDE10" }), (h: unknown) => {
    assert.ok(h instanceof ConflictError);
    assert.equal(h.details?.reason, "coupon_invalid");
    return true;
  });
  await assert.rejects(siparis(bus, { couponCode: "YOKBOYLE" }), /bulunamadı/);
  assert.equal(store.state.orders.length, 0);
  assert.equal(store.state.products.find((p) => p.id === P2)?.stock, 10);
});

test("Elle iadede para iadesi indirimli (ödenen) tutardan yapılır", async () => {
  const { bus, store } = kur();
  const order = await siparis(bus, { couponCode: "YUZDE10" });
  await bus.execute<Row>(new ordering.ProcessPaymentCommand({ orderId: order.orderId, trackingCode: TRACKING_CODE, outcome: "success" }));
  const pkg = store.state.packages[0];
  const context = {
    actorId: U1,
    policy: new AccessPolicy([{ roleCode: RoleCodes.STORE_OWNER, storeId: S1, permissions: ["order:read", "order:fulfil", "order:refund"] }])
  };
  for (const status of ["preparing", "shipped", "delivered", "refunded"]) {
    await bus.execute<Row>(new ordering.UpdatePackageStatusCommand({ storeId: S1, packageId: pkg.id, status }), context);
  }
  assert.equal(store.state.refunds[0].amountCents, 18000);
});

test("Kupon açmak mağaza ayarları yetkisi ister; kod tekildir", async () => {
  const { bus, store } = kur();
  const sahip = {
    actorId: U1,
    policy: new AccessPolicy([{ roleCode: RoleCodes.STORE_OWNER, storeId: S1, permissions: ["store:read", "store:write"] }])
  };
  const calisan = {
    actorId: U1,
    policy: new AccessPolicy([{ roleCode: RoleCodes.STORE_STAFF, storeId: S1, permissions: ["store:read"] }])
  };
  const veri = { code: "yeni20", kind: "percent", percent: 20 };
  await assert.rejects(bus.execute<Row>(new ordering.CreateCouponCommand({ storeId: S1, data: veri }), calisan), ForbiddenError);
  await assert.rejects(bus.execute<Row>(new ordering.CreateCouponCommand({ storeId: S2, data: veri }), sahip), ForbiddenError);
  const k = await bus.execute<Row>(new ordering.CreateCouponCommand({ storeId: S1, data: veri }), sahip);
  assert.equal(k.code, "YENI20");
  await assert.rejects(bus.execute<Row>(new ordering.CreateCouponCommand({ storeId: S1, data: veri }), sahip), /kullanılıyor/);
  const kapali = await bus.execute<Row>(
    new ordering.SetCouponActiveCommand({ storeId: S1, couponId: k.id as string, active: false }),
    sahip
  );
  assert.equal(kapali.active, false);
  assert.ok(store.state.audit.some((a) => a.action === "coupon.deactivated"));
});

test("Ödenmiş siparişte iptal edilen paket için ödenen tutar kadar iade kaydı yazılır; ödenmemişte yazılmaz", async () => {
  const { bus, store } = kur();
  const odenmemis = await siparis(bus, { couponCode: "YUZDE10" });
  await bus.execute<Row>(new ordering.CancelOrderCommand({ userId: U1, orderId: odenmemis.orderId }));
  assert.equal(store.state.refunds.length, 0, "para alınmadı, iade yok");

  const odenmis = await siparis(bus, { couponCode: "YUZDE10" });
  await bus.execute<Row>(new ordering.ProcessPaymentCommand({ orderId: odenmis.orderId, trackingCode: TRACKING_CODE, outcome: "success" }));
  await bus.execute<Row>(new ordering.CancelOrderCommand({ userId: U1, orderId: odenmis.orderId }));
  assert.equal(store.state.refunds.length, 1);
  assert.equal(store.state.refunds[0].kind, "cancellation");
  assert.equal(store.state.refunds[0].amountCents, 18000, "indirimli (ödenen) tutar");
  assert.equal(store.state.orders.find((o) => o.id === odenmis.orderId)?.status, "cancelled");
});

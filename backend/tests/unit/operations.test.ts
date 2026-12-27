"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { applyPercent, validateBulkPrice } from "../../src/domain/catalog/BulkPrice";
import { favoriteAlertReason } from "../../src/domain/catalog/FavoriteAlert";
import { Money } from "../../src/domain/shared/Money";
import { findProblems, type JobRun, type OperationsFacts } from "../../src/domain/system/OperationsHealth";
import { renderNotifications } from "../../src/infrastructure/notifications/templates";

const is = (ek: Partial<JobRun> = {}): JobRun => ({
  name: "provider-refunds", everyMinutes: 5, minutesSinceSuccess: 1, neverSucceeded: false, consecutiveFailures: 0, lastError: null, ...ek
});
const olcum = (ek: Partial<OperationsFacts> = {}): OperationsFacts => ({ workerAlive: true, outboxOldestSeconds: 0, queues: [], jobs: [is()], ...ek });
const kodlar = (ek: Partial<OperationsFacts>) => findProblems(olcum(ek)).map((p) => p.code);

test("sağlıklı sistemde sorun yok; tek atlanan tur uyarı üretmez", () => {
  assert.deepEqual(kodlar({}), []);
  assert.deepEqual(kodlar({ jobs: [is({ minutesSinceSuccess: 25, consecutiveFailures: 2 })] }), []);
});

test("her sorun kendi koduyla çıkar ve kod 29 karakteri aşmaz", () => {
  const kuyruk = { name: "donanex.notifications", label: "Bildirim", waiting: 0, consumers: 1, failed: 2 };
  const hepsi = kodlar({
    outboxOldestSeconds: 301,
    queues: [kuyruk],
    jobs: [is({ consecutiveFailures: 3 }), is({ name: "purge-transient-entries", minutesSinceSuccess: 26 }), is({ name: "backup", everyMinutes: 1440, minutesSinceSuccess: 2896 })]
  });
  assert.deepEqual(hepsi, ["outbox", "dlq:donanex.notifications", "job:provider-refunds", "job:purge-transient-entries", "job:backup"]);
  assert.ok(hepsi.every((k) => k.length <= 29));
  assert.deepEqual(kodlar({ queues: null }), ["rabbit"]);
});

test("worker durduysa geciken işler ayrıca sayılmaz ama yedek sayılır; ölçülemiyorsa durdu denmez", () => {
  const jobs = [is({ minutesSinceSuccess: 500 }), is({ name: "backup", everyMinutes: 60, minutesSinceSuccess: 500 })];
  assert.deepEqual(kodlar({ workerAlive: false, jobs }), ["worker", "job:backup"]);
  assert.deepEqual(kodlar({ workerAlive: null }), []);
});

test("toplu fiyat: tam sayı hesabı, sınırlar ve bir kuruş tabanı", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  assert.deepEqual(validateBulkPrice({ productIds: [id, id], percent: "12,5" }), { productIds: [id], percentBps: 1250 });
  assert.equal(applyPercent(Money.fromCents(1999), 1000).cents, 2199);
  assert.equal(applyPercent(Money.fromCents(1), -9000).cents, 1);
  assert.equal(applyPercent(Money.fromCents(0), 1000).cents, 0);
  assert.throws(() => applyPercent(Money.fromCents(99_999_999_999), 100));
  assert.throws(() => validateBulkPrice({ productIds: Array(201).fill(id), percent: 5 }));
  assert.throws(() => validateBulkPrice({ productIds: ["x"], percent: 5 }));
});

test("favori kuralı: tam %5 bildirilir, stoksuz ürün bildirilmez", () => {
  const d = { knownPriceCents: 10000, priceCents: 10000, knownInStock: true, inStock: true };
  assert.equal(favoriteAlertReason(d), null);
  assert.equal(favoriteAlertReason({ ...d, priceCents: 9501 }), null);
  assert.equal(favoriteAlertReason({ ...d, priceCents: 9500 }), "price_drop");
  assert.equal(favoriteAlertReason({ ...d, knownInStock: false }), "back_in_stock");
  assert.equal(favoriteAlertReason({ ...d, priceCents: 1, inStock: false }), null);
});

test("birden çok favori tek bildirimde toplanır", () => {
  const u = (name: string) => ({ reason: "price_drop", name, storeSlug: "m", productSlug: "u", price: "90.00" });
  const [b] = renderNotifications("product.favorite_alert", { aggregateId: null, payload: { userId: "k", items: [u("A"), u("B"), u("C")] } });
  assert.equal(b!.title, "Favorilerinizde 3 ürün için gelişme var");
  assert.equal(b!.body, "A, B ve diğerleri");
  assert.equal(b!.url, "/hesabim/favoriler");
  assert.deepEqual(renderNotifications("product.favorite_alert", { aggregateId: null, payload: { userId: "k", items: [] } }), []);
});

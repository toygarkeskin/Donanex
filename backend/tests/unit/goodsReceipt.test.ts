"use strict";

/** Mal kabul ve tedarikçi kuralları (veritabanısız). */
import test from "node:test";
import assert from "node:assert/strict";

import { ValidationError } from "../../src/domain/shared/errors";
import {
  formatReceiptNumber,
  receiptReference,
  validateReceipt,
  validateSupplier,
  MAX_RECEIPT_ITEMS
} from "../../src/domain/catalog/GoodsReceipt";

const NOW = new Date("2026-11-29T10:00:00.000Z");
const T1 = "aaaaaaa1-1111-4111-8111-111111111111";
const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";

test("Tedarikçi: ad zorunlu, vergi numarası 10 ya da 11 hane", () => {
  const t = validateSupplier({ name: "  Arena Bilgisayar ", taxNumber: "123 456 7890" });
  assert.equal(t.name, "Arena Bilgisayar");
  assert.equal(t.taxNumber, "1234567890");
  assert.equal(validateSupplier({ name: "Penta" }).taxNumber, null);
  assert.throws(() => validateSupplier({ name: "" }), ValidationError);
  assert.throws(() => validateSupplier({ name: "X", taxNumber: "12345" }), ValidationError);
  assert.throws(() => validateSupplier({ name: "X", taxNumber: "12345678ab" }), ValidationError);
});

test("Mal kabul: toplam alış tutarı kuruşla hesaplanır", () => {
  const k = validateReceipt(
    {
      supplierId: T1,
      invoiceNumber: "ABC2026000123",
      invoiceDate: "2026-11-28",
      items: [
        { productId: P1, quantity: 3, unitCost: "1234.56" },
        { productId: P2, quantity: 10, unitCost: "0.10" }
      ]
    },
    NOW
  );
  assert.equal(k.totalCostCents, 3 * 123456 + 10 * 10);
  assert.equal(k.items[0].unitCostCents, 123456);
  assert.equal(k.invoiceDate, "2026-11-28");
});

test("Mal kabul: boş, yinelenen ürün, geçersiz adet ve fiyat reddedilir", () => {
  const dene = (items: unknown[], ek: Record<string, unknown> = {}) =>
    validateReceipt({ supplierId: T1, items, ...ek }, NOW);
  assert.throws(() => dene([]), /En az bir ürün/);
  assert.throws(
    () =>
      dene([
        { productId: P1, quantity: 1, unitCost: "1" },
        { productId: P1, quantity: 2, unitCost: "1" }
      ]),
    /iki satırda/
  );
  assert.throws(() => dene([{ productId: P1, quantity: 0, unitCost: "1" }]), /adedi/);
  assert.throws(() => dene([{ productId: P1, quantity: 1.5, unitCost: "1" }]), /adedi/);
  assert.throws(() => dene([{ productId: P1, quantity: 1, unitCost: "-5" }]), /alış fiyatı/);
  assert.throws(() => dene([{ productId: "yok", quantity: 1, unitCost: "1" }]), ValidationError);
  assert.throws(() => dene([{ productId: P1, quantity: 1, unitCost: "1" }], { supplierId: "x" }), /Tedarikçi/);
  const cok = Array.from({ length: MAX_RECEIPT_ITEMS + 1 }, (_, i) => ({
    productId: `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
    quantity: 1,
    unitCost: "1"
  }));
  assert.throws(() => dene(cok), /en fazla/);
});

test("Mal kabul: fatura tarihi ileri bir gün olamaz (İstanbul saatiyle)", () => {
  const dene = (invoiceDate: string, now = NOW) =>
    validateReceipt({ supplierId: T1, invoiceDate, items: [{ productId: P1, quantity: 1, unitCost: "1" }] }, now);
  assert.doesNotThrow(() => dene("2026-11-29"));
  assert.throws(() => dene("2026-11-30"), /ileri bir gün/);
  // UTC 22:30 = İstanbul'da ertesi gün: o günün tarihi kabul edilir.
  assert.doesNotThrow(() => dene("2026-11-30", new Date("2026-11-29T22:30:00Z")));
  assert.throws(() => dene("29.11.2026"), /YYYY-AA-GG/);
});

test("Mal kabul numarası ve referans çözümü", () => {
  assert.equal(formatReceiptNumber(2026, 1000), "MK-2026-001000");
  assert.deepEqual(receiptReference("mk-2026-001000"), { id: null, number: "MK-2026-001000" });
  assert.deepEqual(receiptReference(P1), { id: P1, number: null });
  assert.throws(() => receiptReference("1 OR 1=1"), ValidationError);
});

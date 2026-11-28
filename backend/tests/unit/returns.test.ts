"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { ConflictError, ValidationError } from "../../src/domain/shared/errors";
import {
  RETURN_WINDOW_DAYS,
  ReturnStatus,
  assertReturnTransition,
  assertWithinReturnWindow,
  validateReturnRequest,
  validateConditions,
  returnReference,
  refundAmountCents,
  formatReturnNumber
} from "../../src/domain/ordering/ReturnRequest";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const GUN = 24 * 60 * 60 * 1000;

test("İade talebi yalnızca beklenen sırayla ilerler", () => {
  assert.doesNotThrow(() => assertReturnTransition(ReturnStatus.REQUESTED, ReturnStatus.APPROVED));
  assert.doesNotThrow(() => assertReturnTransition(ReturnStatus.REQUESTED, ReturnStatus.REJECTED));
  assert.doesNotThrow(() => assertReturnTransition(ReturnStatus.APPROVED, ReturnStatus.COMPLETED));
  assert.throws(() => assertReturnTransition(ReturnStatus.REQUESTED, ReturnStatus.COMPLETED), ConflictError, "onaysız tamamlanmaz");
  assert.throws(() => assertReturnTransition(ReturnStatus.REJECTED, ReturnStatus.APPROVED), ConflictError);
  assert.throws(() => assertReturnTransition(ReturnStatus.COMPLETED, ReturnStatus.APPROVED), ConflictError);
});

test(`Cayma süresi teslimden itibaren ${RETURN_WINDOW_DAYS} gün`, () => {
  const teslim = new Date("2026-03-01T10:00:00Z");
  assert.doesNotThrow(() => assertWithinReturnWindow(teslim, new Date(teslim.getTime() + RETURN_WINDOW_DAYS * GUN - 1)));
  assert.throws(() => assertWithinReturnWindow(teslim, new Date(teslim.getTime() + RETURN_WINDOW_DAYS * GUN + 1)), ConflictError);
  assert.throws(() => assertWithinReturnWindow(null, teslim), ConflictError, "teslim edilmemiş paket");
});

test("İade talebi doğrulaması: sebep, açıklama, adetler", () => {
  const kalan = new Map([
    [P1, 2],
    [P2, 0]
  ]);
  const gecerli = validateReturnRequest({ reason: "defective", items: [{ productId: P1, quantity: 1 }, { productId: P1, quantity: 1 }] }, kalan);
  assert.deepEqual(gecerli.lines, [{ productId: P1, quantity: 2 }], "aynı ürün satırları birleşir");

  assert.throws(() => validateReturnRequest({ reason: "keyfi", items: [{ productId: P1, quantity: 1 }] }, kalan), ValidationError);
  assert.throws(() => validateReturnRequest({ reason: "other", items: [{ productId: P1, quantity: 1 }] }, kalan), ValidationError, "diğer: açıklama zorunlu");
  assert.throws(() => validateReturnRequest({ reason: "defective", items: [] }, kalan), ValidationError);
  assert.throws(() => validateReturnRequest({ reason: "defective", items: [{ productId: P1, quantity: 3 }] }, kalan), ConflictError, "satın alınandan fazla");
  assert.throws(() => validateReturnRequest({ reason: "defective", items: [{ productId: P2, quantity: 1 }] }, kalan), ConflictError, "zaten iade istendi");
  assert.throws(
    () => validateReturnRequest({ reason: "defective", items: [{ productId: "33333333-3333-4333-8333-333333333333", quantity: 1 }] }, kalan),
    ValidationError,
    "pakette olmayan ürün"
  );
  assert.throws(() => validateReturnRequest({ reason: "defective", items: [{ productId: P1, quantity: 0 }] }, kalan), ValidationError);
});

test("Tamamlarken talepteki her ürün tam bir kez işaretlenir", () => {
  const durum = validateConditions(
    [
      { productId: P1, condition: "resaleable" },
      { productId: P2, condition: "damaged" }
    ],
    [P1, P2]
  );
  assert.equal(durum.get(P1), "resaleable");
  assert.equal(durum.get(P2), "damaged");
  assert.throws(() => validateConditions([{ productId: P1, condition: "resaleable" }], [P1, P2]), ValidationError, "eksik");
  assert.throws(() => validateConditions([{ productId: P1, condition: "yeni" }], [P1]), ValidationError);
  assert.throws(() => validateConditions(null, [P1]), ValidationError);
});

test("İade numarası ve tutar", () => {
  assert.equal(formatReturnNumber(2026, 1000), "IA-2026-001000");
  assert.deepEqual(returnReference("ia-2026-001000"), { id: null, number: "IA-2026-001000" });
  assert.deepEqual(returnReference(P1), { id: P1, number: null });
  assert.throws(() => returnReference("PZ-2026-001000"), ValidationError);
  assert.throws(() => returnReference("'; DROP TABLE x"), ValidationError);
  assert.equal(refundAmountCents([{ unitPriceCents: 1999, quantity: 2 }, { unitPriceCents: 500, quantity: 1 }]), 4498);
});

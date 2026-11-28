"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { ConflictError, ValidationError } from "../../src/domain/shared/errors";
import {
  WARRANTY_YEARS,
  WarrantyStatus,
  assertWarrantyTransition,
  assertWithinWarranty,
  warrantyEndsAt,
  validateWarrantyClaim,
  validateResolution,
  warrantyReference,
  formatWarrantyNumber
} from "../../src/domain/ordering/WarrantyClaim";

const P1 = "11111111-1111-4111-8111-111111111111";
const ACIKLAMA = "Ekran bir hafta sonra açılmıyor.";

test("Garanti talebi yalnızca beklenen sırayla ilerler", () => {
  assert.doesNotThrow(() => assertWarrantyTransition(WarrantyStatus.REQUESTED, WarrantyStatus.APPROVED));
  assert.doesNotThrow(() => assertWarrantyTransition(WarrantyStatus.REQUESTED, WarrantyStatus.REJECTED));
  assert.doesNotThrow(() => assertWarrantyTransition(WarrantyStatus.APPROVED, WarrantyStatus.RESOLVED));
  assert.throws(() => assertWarrantyTransition(WarrantyStatus.REQUESTED, WarrantyStatus.RESOLVED), ConflictError, "kabulsüz sonuç olmaz");
  assert.throws(() => assertWarrantyTransition(WarrantyStatus.RESOLVED, WarrantyStatus.APPROVED), ConflictError);
});

test(`Garanti süresi teslimden itibaren ${WARRANTY_YEARS} yıl`, () => {
  const teslim = new Date("2026-03-01T10:00:00Z");
  assert.equal(warrantyEndsAt(teslim).toISOString(), "2028-03-01T10:00:00.000Z");
  assert.doesNotThrow(() => assertWithinWarranty(teslim, new Date("2028-02-29T10:00:00Z")));
  assert.throws(() => assertWithinWarranty(teslim, new Date("2028-03-01T10:00:01Z")), ConflictError);
  assert.throws(() => assertWithinWarranty(null, teslim), ConflictError);
});

test("Garanti talebi doğrulaması: ürün, adet, açıklama", () => {
  const kalan = new Map([[P1, 2]]);
  assert.deepEqual(validateWarrantyClaim({ productId: P1, description: ACIKLAMA }, kalan), {
    productId: P1,
    quantity: 1,
    description: ACIKLAMA
  });
  assert.throws(() => validateWarrantyClaim({ productId: P1, description: "bozuk" }, kalan), ValidationError, "açıklama çok kısa");
  assert.throws(() => validateWarrantyClaim({ productId: P1, quantity: 3, description: ACIKLAMA }, kalan), ConflictError);
  assert.throws(() => validateWarrantyClaim({ productId: P1, description: ACIKLAMA }, new Map([[P1, 0]])), ConflictError);
  assert.throws(
    () => validateWarrantyClaim({ productId: "22222222-2222-4222-8222-222222222222", description: ACIKLAMA }, kalan),
    ValidationError
  );
  assert.throws(() => validateWarrantyClaim({ productId: "x", description: ACIKLAMA }, kalan), ValidationError);
});

test("Sonuç: onarımda not zorunlu", () => {
  assert.equal(validateResolution({ resolution: "replaced" }).resolution, "replaced");
  assert.equal(validateResolution({ resolution: "refunded", note: "" }).note, null);
  assert.throws(() => validateResolution({ resolution: "repaired" }), ValidationError);
  assert.equal(validateResolution({ resolution: "repaired", note: "Anakart değişti." }).note, "Anakart değişti.");
  assert.throws(() => validateResolution({ resolution: "kayboldu" }), ValidationError);
});

test("Garanti numarası", () => {
  assert.equal(formatWarrantyNumber(2026, 1000), "GT-2026-001000");
  assert.deepEqual(warrantyReference("gt-2026-001000"), { id: null, number: "GT-2026-001000" });
  assert.throws(() => warrantyReference("IA-2026-001000"), ValidationError);
});

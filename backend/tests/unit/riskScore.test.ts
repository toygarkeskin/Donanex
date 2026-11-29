"use strict";

/** Risk puanı: açıklanabilir kurallar, yalnızca inceleme desteği. */
import test from "node:test";
import assert from "node:assert/strict";

import { ValidationError } from "../../src/domain/shared/errors";
import { assessRisk, validateRiskReview, type RiskFacts } from "../../src/domain/ordering/RiskScore";

const temiz: RiskFacts = {
  isGuest: false,
  accountAgeHours: 24 * 400,
  totalCents: 150_000,
  maxLineQuantity: 1,
  recentOrders: 0,
  failedPayments: 0,
  failedSignins: 0,
  recoveryEvents: 0,
  previousPaidOrders: 1,
  previousAverageCents: 120_000,
  contactMismatch: false
};
const kodlar = (f: Partial<RiskFacts>) => assessRisk({ ...temiz, ...f }).reasons.map((r) => r.code);

test("Sıradan sipariş düşük risk, gerekçesiz", () => {
  const r = assessRisk(temiz);
  assert.equal(r.score, 0);
  assert.equal(r.level, "low");
  assert.deepEqual(r.reasons, []);
});

test("Her sinyal kendi gerekçesiyle puan ekler", () => {
  assert.deepEqual(kodlar({ totalCents: 6_000_000 }), ["high_value"]);
  assert.deepEqual(kodlar({ totalCents: 10_000_000 }), ["very_high_value"]);
  assert.deepEqual(kodlar({ isGuest: true, accountAgeHours: null, totalCents: 1_500_000 }), ["guest_high_value"]);
  assert.deepEqual(kodlar({ accountAgeHours: 2 }), ["new_account"]);
  assert.deepEqual(kodlar({ maxLineQuantity: 5 }), ["bulk_quantity"]);
  assert.deepEqual(kodlar({ recentOrders: 3 }), ["velocity"]);
  assert.deepEqual(kodlar({ failedPayments: 2 }), ["failed_payments"]);
  assert.deepEqual(kodlar({ failedSignins: 3 }), ["failed_signins"]);
  assert.deepEqual(kodlar({ recoveryEvents: 1 }), ["account_recovery"]);
  assert.deepEqual(kodlar({ contactMismatch: true }), ["contact_mismatch"]);
  assert.deepEqual(kodlar({ previousPaidOrders: 2, previousAverageCents: 10_000, totalCents: 60_000 }), ["unusual_amount"]);
  // Eşiklerin hemen altı sinyal üretmez.
  assert.deepEqual(kodlar({ recentOrders: 2, failedPayments: 1, failedSignins: 2, maxLineQuantity: 4, accountAgeHours: 24 }), []);
});

test("Seviye eşikleri ve güvenilir geçmiş indirimi; puan 0–100 arası", () => {
  const yuksek = assessRisk({ ...temiz, isGuest: true, accountAgeHours: null, totalCents: 60_000_000, maxLineQuantity: 10 });
  assert.equal(yuksek.score, 55);
  assert.equal(yuksek.level, "high");
  assert.equal(assessRisk({ ...temiz, recoveryEvents: 1, contactMismatch: true }).level, "medium");
  const sadik = assessRisk({ ...temiz, previousPaidOrders: 5, maxLineQuantity: 5 });
  assert.equal(sadik.score, 0, "10 − 10");
  assert.ok(sadik.reasons.some((r) => r.code === "trusted_history" && r.weight < 0));
  const hepsi = assessRisk({
    isGuest: false,
    accountAgeHours: 1,
    totalCents: 20_000_000,
    maxLineQuantity: 50,
    recentOrders: 9,
    failedPayments: 9,
    failedSignins: 9,
    recoveryEvents: 2,
    previousPaidOrders: 2,
    previousAverageCents: 100,
    contactMismatch: true
  });
  assert.equal(hepsi.score, 100);
});

test("İnceleme: karar zorunlu, şüphelide gerekçe zorunlu", () => {
  assert.deepEqual(validateRiskReview({ decision: "legit" }), { decision: "legit", note: null });
  assert.throws(() => validateRiskReview({ decision: "suspicious" }), /nedenini/);
  assert.throws(() => validateRiskReview({ decision: "iptal" }), ValidationError);
  assert.equal(validateRiskReview({ decision: "suspicious", note: "Kart sahibine ulaşılamadı." }).decision, "suspicious");
});

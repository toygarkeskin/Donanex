"use strict";

import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateReviewEligibility, type ReviewCandidate } from "../../src/domain/feedback/ReviewEligibility";

const kalem = (orderStatus: string, packageStatus: string, reviewed = false, id = "k1"): ReviewCandidate => ({
  orderItemId: id,
  orderStatus,
  packageStatus,
  reviewed
});

test("yorum hakkı: siparişi olmayan kişi hak kazanmaz", () => {
  const s = evaluateReviewEligibility([]);
  assert.equal(s.eligible, false);
  assert.equal(s.reason, "no_purchase");
  assert.match(s.message, /teslim edilmiş bir siparişiniz olmalı/);
});

test("yorum hakkı: ödeme bekleyen, başarısız ve iptal sipariş hak vermez", () => {
  for (const durum of ["pending_payment", "payment_failed", "cancelled"]) {
    assert.equal(evaluateReviewEligibility([kalem(durum, "pending")]).reason, "no_purchase", durum);
    assert.equal(evaluateReviewEligibility([kalem(durum, "delivered")]).eligible, false, durum);
  }
});

test("yorum hakkı: ödenmiş ama teslim edilmemiş paket hak vermez", () => {
  for (const paket of ["pending", "preparing", "shipped"]) {
    assert.equal(evaluateReviewEligibility([kalem("paid", paket)]).reason, "not_delivered", paket);
  }
});

test("yorum hakkı: teslim edilmiş kalem hak verir ve kalemi bildirir", () => {
  const s = evaluateReviewEligibility([kalem("paid", "delivered", false, "abc")]);
  assert.equal(s.eligible, true);
  assert.equal(s.orderItemId, "abc");
  assert.equal(evaluateReviewEligibility([kalem("completed", "delivered")]).eligible, true);
});

test("yorum hakkı: hak tüketilir; ikinci teslim edilmiş kalem yeniden hak verir", () => {
  assert.equal(evaluateReviewEligibility([kalem("paid", "delivered", true)]).reason, "already_reviewed");
  const s = evaluateReviewEligibility([kalem("paid", "delivered", true, "eski"), kalem("paid", "delivered", false, "yeni")]);
  assert.equal(s.eligible, true);
  assert.equal(s.orderItemId, "yeni");
});

test("yorum hakkı: tümüyle iade edilen paket yeni hak vermez", () => {
  const s = evaluateReviewEligibility([kalem("paid", "refunded")]);
  assert.equal(s.eligible, false);
  assert.equal(s.reason, "refunded");
  assert.equal(evaluateReviewEligibility([kalem("paid", "cancelled")]).reason, "refunded");
});

"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { splitRefund } from "../../src/domain/ordering/Loyalty";

test("iade bölüşümü: tam iadede nakit ödenen kadar, kalanı puan", () => {
  assert.deepEqual(splitRefund(100000, 0, 100000, 5000), { cashCents: 95000, pointsCents: 5000 });
  assert.deepEqual(splitRefund(100000, 0, 100000, 0), { cashCents: 100000, pointsCents: 0 });
});

test("iade bölüşümü: parça parça iadelerin toplamı yuvarlamada kayıp vermez", () => {
  // 3 x 333,34 TL; 100,00 TL puan.
  const net = 100002;
  let onceki = 0;
  let nakit = 0;
  let puan = 0;
  for (let i = 0; i < 3; i++) {
    const b = splitRefund(33334, onceki, net, 10000);
    onceki += 33334;
    nakit += b.cashCents;
    puan += b.pointsCents;
    assert.equal(b.cashCents + b.pointsCents, 33334);
  }
  assert.equal(puan, 10000);
  assert.equal(nakit, net - 10000);
});

test("iade bölüşümü: nakit kısım hiçbir zaman sıfıra inmez", () => {
  assert.deepEqual(splitRefund(1, 1, 2, 1), { cashCents: 1, pointsCents: 0 });
});

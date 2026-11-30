"use strict";

/** Sağlayıcıya iade: tutarın kalem işlemlerine dağıtılması. */
import test from "node:test";
import assert from "node:assert/strict";

import { ConflictError } from "../../src/domain/shared/errors";
import { allocateRefund } from "../../src/domain/ordering/RefundAllocation";

test("İade, kalemlerin kalanına sırayla dağıtılır; hiçbir kaleme ödenenden fazlası gitmez", () => {
  assert.deepEqual(
    allocateRefund(25000, [
      { providerTransactionId: "A", remainingCents: 10000 },
      { providerTransactionId: "B", remainingCents: 20000 }
    ]),
    [
      { providerTransactionId: "A", priceCents: 10000 },
      { providerTransactionId: "B", priceCents: 15000 }
    ]
  );
  // Tamamen iade edilmiş kalem atlanır.
  assert.deepEqual(
    allocateRefund(500, [
      { providerTransactionId: "A", remainingCents: 0 },
      { providerTransactionId: "B", remainingCents: 900 }
    ]),
    [{ providerTransactionId: "B", priceCents: 500 }]
  );
});

test("Kalan yetmezse ya da tutar geçersizse iade sessizce eksik gönderilmez", () => {
  assert.throws(() => allocateRefund(30000, [{ providerTransactionId: "A", remainingCents: 29999 }]), (h: unknown) => {
    assert.ok(h instanceof ConflictError);
    assert.equal(h.details?.reason, "refund_exceeds_capacity");
    return true;
  });
  assert.throws(() => allocateRefund(0, [{ providerTransactionId: "A", remainingCents: 1 }]), ConflictError);
  assert.throws(() => allocateRefund(100, []), ConflictError);
});

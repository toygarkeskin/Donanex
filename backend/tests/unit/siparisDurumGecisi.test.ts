"use strict";

import { test } from "node:test";
import assert from "node:assert/strict";

import { ConflictError } from "../../src/domain/shared/errors";
import { OrderStatus } from "../../src/domain/ordering/OrderStatus";
import { markOrderPaid } from "../../src/application/ordering/services/settlePayment";
import { setOrderStatus } from "../../src/application/ordering/services/setOrderStatus";
import type { Repositories, Row } from "../../src/application/shared/contracts";

function kur() {
  const yazilan: string[] = [];
  const olaylar: unknown[] = [];
  const repos = {
    orders: { setStatus: async (_id: string, s: string) => void yazilan.push(s), listPackages: async () => [] },
    outbox: { add: async (o: unknown) => void olaylar.push(o) }
  } as unknown as Repositories;
  return { repos, yazilan, olaylar };
}
const siparis = (status: string): Row => ({ id: "s1", status });

test("kapanmış ya da ödenmiş sipariş ödendi yapılamaz; durum yazılmaz, mağazaya haber gitmez", async () => {
  for (const durum of [OrderStatus.CANCELLED, OrderStatus.PAYMENT_FAILED, OrderStatus.COMPLETED]) {
    const { repos, yazilan, olaylar } = kur();
    await assert.rejects(markOrderPaid(repos, siparis(durum)), ConflictError, durum);
    assert.deepEqual([yazilan, olaylar], [[], []], durum);
  }
});

test("izin verilen geçişler yazılır", async () => {
  const { repos, yazilan } = kur();
  await markOrderPaid(repos, siparis(OrderStatus.PENDING_PAYMENT));
  await setOrderStatus(repos, siparis(OrderStatus.PAID), OrderStatus.COMPLETED);
  await setOrderStatus(repos, siparis(OrderStatus.PENDING_PAYMENT), OrderStatus.CANCELLED);
  assert.deepEqual(yazilan, ["paid", "completed", "cancelled"]);
});

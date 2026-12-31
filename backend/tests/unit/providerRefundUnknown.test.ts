"use strict";

/**
 * Sağlayıcı iadesinde çift ödeme koruması: sonucu bilinmeyen istek "başarısız"
 * sayılmaz, çünkü başarısız iade yeniden gönderilebilir.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { ProcessProviderRefundsCommand, ProcessProviderRefundsHandler } from "../../src/application/ordering/commands/ProviderRefunds";
import { IyzicoGateway } from "../../src/infrastructure/payments/IyzicoGateway";

/** Kalem başına 100 TL; iadeyi gerçek iyzico adaptörüyle işler, yalnızca ağ sahtedir. */
async function isle(t: { mock: { method: typeof test.mock.method } }, kalemler: string[], ag: (sira: number) => Promise<Response>) {
  let cagri = 0;
  t.mock.method(globalThis, "fetch", () => ag(++cagri));
  const parcalar = new Map<string, string>();
  let durum = "processing";
  let sira = 0;
  const providerRefunds = {
    markStaleProcessing: async () => 0,
    claimPending: async () => ["r1"],
    detail: async () => ({ amountCents: kalemler.length * 10000, doneCents: 0, unknownParts: 0 }),
    candidates: async () => kalemler.map((k) => ({ providerTransactionId: k, remainingCents: 10000 })),
    insertPart: async (p: { id: string }) => void parcalar.set(p.id, "sent"),
    finishPart: async (id: string, s: { status: string }) => void parcalar.set(id, s.status),
    setStatus: async (_id: string, s: string) => void (durum = s)
  };
  const handler = new ProcessProviderRefundsHandler({
    unitOfWork: { run: (is: (r: unknown) => unknown) => is({ providerRefunds }) },
    paymentGateway: new IyzicoGateway({ apiKey: "a", secretKey: "s", baseUrl: "http://127.0.0.1:1" }),
    ids: { uuid: () => `p${++sira}` },
    logger: { info() {}, warn() {}, error() {}, debug() {} }
  } as never);
  await handler.handle(new ProcessProviderRefundsCommand());
  return { durum, parcalar: [...parcalar.values()], cagri };
}

const json = (veri: unknown, status = 200) => new Response(JSON.stringify(veri), { status });
const agHatasi = (code: string) => Object.assign(new TypeError("fetch failed"), { cause: { code } });

const BELIRSIZ: [string, () => Promise<Response>][] = [
  ["zaman aşımı", async () => Promise.reject(new DOMException("timeout", "TimeoutError"))],
  ["bağlantı yarıda koptu", async () => Promise.reject(agHatasi("ECONNRESET"))],
  ["bozuk yanıt", async () => new Response("<html>504</html>", { status: 504 })],
  ["durumu olmayan yanıt", async () => json({ message: "Bad Gateway" }, 502)]
];
for (const [ad, ag] of BELIRSIZ) {
  test(`iade: ${ad} → incelemede, yeniden gönderilemez`, async (t) => {
    assert.deepEqual(await isle(t, ["tx1"], ag), { durum: "needs_review", parcalar: ["sent"], cagri: 1 });
  });
}

test("iade: açık ret ve hiç kurulamayan bağlantı → başarısız, yeniden denenebilir", async (t) => {
  const ret = await isle(t, ["tx1"], async () => json({ status: "failure", errorMessage: "Banka reddetti" }));
  assert.deepEqual([ret.durum, ret.parcalar], ["failed", ["failed"]]);
  const kapali = await isle(t, ["tx1"], async () => Promise.reject(agHatasi("ECONNREFUSED")));
  assert.deepEqual([kapali.durum, kapali.parcalar], ["failed", ["failed"]]);
});

test("iade: üç parçadan biri belirsiz, biri ret → bütünü incelemede; diğerlerinin sonucu kaydedilir", async (t) => {
  const sonuc = await isle(t, ["tx1", "tx2", "tx3"], async (sira) => {
    if (sira === 1) throw new DOMException("timeout", "TimeoutError");
    return sira === 2 ? json({ status: "failure" }) : json({ status: "success", paymentTransactionId: "tx3" });
  });
  assert.deepEqual(sonuc, { durum: "needs_review", parcalar: ["sent", "failed", "succeeded"], cagri: 3 });
});

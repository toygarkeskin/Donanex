"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { IyzicoGateway } from "../../src/infrastructure/payments/IyzicoGateway";

const istek = { buyer: {}, shippingAddress: {}, billingAddress: {}, lines: [], priceCents: 100, paidPriceCents: 100 } as never;

test("sağlayıcı art arda yanıt vermeyince istek gönderilmeden reddedilir", async (t) => {
  let cagri = 0;
  t.mock.method(globalThis, "fetch", async () => {
    cagri++;
    throw new Error("kopuk");
  });
  const gateway = new IyzicoGateway({ apiKey: "a", secretKey: "s", baseUrl: "http://127.0.0.1:1" });
  for (let i = 0; i < 8; i++) await assert.rejects(gateway.initializeCheckout(istek), /ulaşılamıyor/);
  assert.equal(cagri, 5);
});

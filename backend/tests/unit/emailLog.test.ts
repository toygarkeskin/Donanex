"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { startEmailConsumer } from "../../src/bootstrap/emailConsumer";
import { InMemoryCache } from "../../src/infrastructure/cache/RedisCache";

test("e-posta gönderim kaydı alıcının açık adresini taşımaz", async () => {
  let islet: (mesaj: unknown) => Promise<void> = async () => {};
  const kayitlar: unknown[] = [];
  await startEmailConsumer({
    broker: { subscribe: async (_q: string, _p: string[], h: typeof islet) => void (islet = h) } as never,
    mailer: { send: async () => true } as never,
    queries: { ask: async () => ({ muted: false }) } as never,
    config: { publicUrl: "http://localhost:8090" } as never,
    logger: { info: (...a: unknown[]) => void kayitlar.push(a) } as never
  });

  await islet({
    type: "order.placed",
    payload: { email: "ayse.yilmaz@ornek.com", fullName: "Ayşe", orderNumber: "DX-1", total: "1.00", trackingCode: "a".repeat(64), isGuest: true }
  });

  assert.equal(kayitlar.length, 1);
  assert.doesNotMatch(JSON.stringify(kayitlar), /ayse\.yilmaz/);
});

test("aynı olay yeniden teslim edilince ikinci e-posta gönderilmez", async () => {
  let islet: (mesaj: unknown) => Promise<void> = async () => {};
  let gonderim = 0;
  await startEmailConsumer({
    broker: { subscribe: async (_q: string, _p: string[], h: typeof islet) => void (islet = h) } as never,
    mailer: { send: async () => ++gonderim > 0 } as never,
    queries: { ask: async () => ({ muted: false }) } as never,
    config: { publicUrl: "http://localhost:8090" } as never,
    logger: { info: () => {} } as never,
    transientStore: new InMemoryCache() as never
  });
  const mesaj = {
    type: "order.placed",
    payload: { id: "42", payload: { email: "a@ornek.com", fullName: "A", orderNumber: "DX-1", total: "1.00", trackingCode: "a".repeat(64), isGuest: true } }
  };
  await islet(mesaj);
  await islet(mesaj);
  assert.equal(gonderim, 1);
});

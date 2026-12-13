"use strict";

/**
 * Redis kapalıyken: giriş yapılabilmeli, deneme sınırları kalkmamalı.
 */
import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import { enabled, skip, startHarness, Client, DEMO_PASSWORD } from "./helpers";

const opts = { skip: enabled ? false : skip };
let app: Awaited<ReturnType<typeof startHarness>>;

before(async () => {
  if (enabled) app = await startHarness({ redisDown: true });
});
after(async () => {
  if (enabled) await app.stop();
});

test("Redis kapalıyken parola ve e-posta koduyla giriş yapılır", opts, async () => {
  const musteri = new Client(app.base);
  const sonuc = await musteri.signIn("musteri@donanex.test", DEMO_PASSWORD);
  assert.ok(sonuc.ok, JSON.stringify(sonuc));
  assert.equal((await musteri.get("/api/me")).status, 200);
});

test("Redis kapalıyken passkey girişi başlatılabilir", opts, async () => {
  const yanit = await new Client(app.base).post("/api/auth/passkey/options", {}, { Origin: app.base });
  assert.equal(yanit.status, 200, JSON.stringify(yanit.data));
});

test("Redis kapalıyken IP ve hesap deneme sınırları sürer", opts, async () => {
  const limitli = new Client(app.limitedBase);
  const ip: number[] = [];
  for (let i = 0; i < 13; i++) {
    ip.push((await limitli.post("/api/auth/sign-in", { email: `yok-${i}@donanex.test`, password: "YanlisParola1" })).status);
  }
  assert.ok(ip.includes(429), `IP sınırı: ${ip}`);

  // Sınırlayıcısız sunucuda yalnızca hesap başına bekleme devrededir.
  const serbest = new Client(app.base);
  const hesap: number[] = [];
  for (let i = 0; i < 12; i++) {
    hesap.push((await serbest.post("/api/auth/sign-in", { email: "ahmet@donanex.test", password: "YanlisParola1" })).status);
  }
  assert.ok(hesap.includes(429), `hesap sınırı: ${hesap}`);
});

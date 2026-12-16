"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import {
  KOD_DENEME_SINIRI,
  acquireCodeAttempt,
  acquireSignInAttempt,
  clearCodeAttempts,
  clearSignInAttempts
} from "../../src/application/identity/services/loginThrottle";
import { InMemoryCache } from "../../src/infrastructure/cache/RedisCache";

const clock = { now: () => new Date() };

test("giriş sınırı: ilk altı deneme serbest, sonra bekleme iki katına çıkar ve 15 dakikada durur", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const cache = new InMemoryCache();
  const dene = () => acquireSignInAttempt(cache, clock, "a");

  for (let i = 0; i < 6; i++) assert.equal(await dene(), 0);

  const beklemeler: number[] = [];
  for (let i = 0; i < 8; i++) {
    const saniye = await dene();
    beklemeler.push(saniye);
    t.mock.timers.tick(saniye * 1000);
    assert.equal(await dene(), 0, "süre dolunca bir deneme hakkı açılır");
  }
  assert.deepEqual(beklemeler, [30, 60, 120, 240, 480, 900, 900, 900]);
});

test("giriş sınırı: bekleyen deneme sayacı büyütmez, temizlenince sıfırlanır, hesaplar ayrıdır", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const cache = new InMemoryCache();

  for (let i = 0; i < 6; i++) await acquireSignInAttempt(cache, clock, "a");
  for (let i = 0; i < 20; i++) assert.equal(await acquireSignInAttempt(cache, clock, "a"), 30);
  assert.equal(await acquireSignInAttempt(cache, clock, "b"), 0, "başka hesap etkilenmez");

  await clearSignInAttempts(cache, "a");
  assert.equal(await acquireSignInAttempt(cache, clock, "a"), 0);
});

test("giriş sınırı: bir saat sessizlikten sonra sayaç düşer", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const cache = new InMemoryCache();

  for (let i = 0; i < 6; i++) await acquireSignInAttempt(cache, clock, "a");
  t.mock.timers.tick(3600_000 + 1);
  for (let i = 0; i < 6; i++) assert.equal(await acquireSignInAttempt(cache, clock, "a"), 0);
});

test("kod sınırı: hesap başına sayılır, temizlenince ve bir saat sonra açılır", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const cache = new InMemoryCache();

  for (let i = 0; i < KOD_DENEME_SINIRI; i++) assert.equal(await acquireCodeAttempt(cache, "a"), true);
  assert.equal(await acquireCodeAttempt(cache, "a"), false);
  assert.equal(await acquireCodeAttempt(cache, "b"), true, "başka hesap etkilenmez");

  await clearCodeAttempts(cache, "a");
  assert.equal(await acquireCodeAttempt(cache, "a"), true);

  for (let i = 0; i < KOD_DENEME_SINIRI; i++) await acquireCodeAttempt(cache, "a");
  t.mock.timers.tick(3600_000 + 1);
  assert.equal(await acquireCodeAttempt(cache, "a"), true);
});

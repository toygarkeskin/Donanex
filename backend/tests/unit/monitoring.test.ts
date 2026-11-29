"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { maskSensitive, normalizeErrorPath, sanitizeErrorReport } from "../../src/domain/system/ErrorReport";
import { RequestMetrics } from "../../src/infrastructure/monitoring/RequestMetrics";

test("Hata kaydı kişisel veri ve belirteç tutmaz", () => {
  const m = maskSensitive("ayse@ornek.com için 0555 111 22 33 ve 4111 1111 1111 1111, jeton a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4");
  assert.ok(!m.includes("ayse@ornek.com") && !m.includes("0555") && !m.includes("4111") && !m.includes("a1b2c3d4e5f6"));
  assert.match(m, /\[e-posta\].*\[sayı\].*\[sayı\].*\[belirteç\]/);
});

test("Hata yolu gruplanır: sorgu, #, kimlik ve numaralar atılır", () => {
  assert.equal(
    normalizeErrorPath("https://donanex.test/hesabim/siparisler/PZ-2026-001005?x=1#t=abc"),
    "/hesabim/siparisler/:no"
  );
  assert.equal(normalizeErrorPath("/api/stores/1b4e28ba-2fa1-4d2a-9c3e-0123456789ab/orders/12"), "/api/stores/:id/orders/:n");
  assert.equal(normalizeErrorPath(42), null);
});

test("Geçersiz bildirim kaydedilmez; mesaj kısaltılır", () => {
  assert.equal(sanitizeErrorReport({ source: "kotu", message: "x" }), null);
  assert.equal(sanitizeErrorReport({ source: "web", message: "   " }), null);
  const r = sanitizeErrorReport({ source: "web", message: "Hata ".repeat(300), path: "/sepet", status: 999 })!;
  assert.equal(r.message.length, 500);
  assert.equal(r.status, null, "geçersiz durum kodu atılır");
});

test("İstek ölçümü: rota başına sayı, hata ve yüzdelikler; pencere dışı düşer", () => {
  const m = new RequestMetrics();
  const t = Date.UTC(2026, 10, 29, 10, 0, 0);
  for (let i = 1; i <= 100; i++) m.record("GET /api/products", i === 100 ? 500 : 200, i, t);
  m.record("POST /api/orders", 409, 30, t);
  const s = m.snapshot(t);
  const urunler = s.routes.find((r: { route: string }) => r.route === "GET /api/products");
  assert.equal(urunler.count, 100);
  assert.equal(urunler.serverErrors, 1);
  assert.equal(urunler.p50, 50);
  assert.equal(urunler.p95, 95);
  assert.equal(urunler.max, 100);
  assert.equal(s.routes.find((r: { route: string }) => r.route === "POST /api/orders").clientErrors, 1);
  assert.equal(s.totalRequests, 101);
  assert.equal(m.snapshot(t + 16 * 60 * 1000).totalRequests, 0, "15 dakikadan eski ölçüm düşer");
});

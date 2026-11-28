"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import { securityScore } from "../../src/domain/identity/SecurityScore";

const tam = { emailVerified: true, passkeyCount: 1, activeSessionCount: 2, trustedDeviceCount: 1, recentFailureCount: 0 };

test("Güvenlik puanı: bütün kontroller geçince 100 ve 'iyi'", () => {
  const p = securityScore(tam);
  assert.equal(p.score, 100);
  assert.equal(p.level, "iyi");
  assert.ok(p.checks.every((c) => c.passed));
});

test("Güvenlik puanı: ağırlıklar toplamı 100, her eksik kendi ağırlığı kadar düşürür", () => {
  assert.equal(securityScore(tam).checks.reduce((t, c) => t + c.weight, 0), 100);
  assert.equal(securityScore({ ...tam, passkeyCount: 0 }).score, 60, "passkey 40");
  assert.equal(securityScore({ ...tam, emailVerified: false }).score, 80, "e-posta 20");
  assert.equal(securityScore({ ...tam, recentFailureCount: 3 }).score, 85, "başarısız deneme 15");
  assert.equal(securityScore({ ...tam, activeSessionCount: 6 }).score, 85, "çok oturum 15");
  assert.equal(securityScore({ ...tam, trustedDeviceCount: 4 }).score, 90, "çok hatırlanan cihaz 10");
});

test("Güvenlik puanı: sınırlar dahil (5 oturum, 3 hatırlanan cihaz makul)", () => {
  assert.equal(securityScore({ ...tam, activeSessionCount: 5, trustedDeviceCount: 3 }).score, 100);
});

test("Güvenlik puanı: seviye eşikleri ve geçmeyen kontrolde öneri", () => {
  const zayif = securityScore({ emailVerified: false, passkeyCount: 0, activeSessionCount: 9, trustedDeviceCount: 9, recentFailureCount: 1 });
  assert.equal(zayif.score, 0);
  assert.equal(zayif.level, "zayif");
  assert.ok(zayif.checks.every((c) => !c.passed && c.advice.length > 10));
  assert.equal(securityScore({ ...tam, passkeyCount: 0 }).level, "orta");
});

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import {
  RECOVERY_CODE_LENGTH,
  normalizeRecoveryCode,
  recoveryCodeFromHex,
  formatRecoveryCode
} from "../../src/domain/identity/RecoveryCode";

test("Kurtarma kodu: karışan karakter yok, biçim ve normalizasyon", () => {
  for (let i = 0; i < 200; i++) {
    const kod = recoveryCodeFromHex(crypto.randomBytes(32).toString("hex"));
    assert.equal(kod.length, RECOVERY_CODE_LENGTH);
    assert.doesNotMatch(kod, /[01OIL]/, "0/O, 1/I/L karışmasın");
    assert.equal(normalizeRecoveryCode(formatRecoveryCode(kod)), kod, "gösterim biçimi geri okunur");
  }
  assert.equal(normalizeRecoveryCode(" abcd-efgh "), "ABCDEFGH", "küçük harf ve boşluk kabul");
  assert.equal(normalizeRecoveryCode("ABCD EFGH"), "ABCDEFGH");
  assert.equal(normalizeRecoveryCode("ABCD-EFG"), null, "kısa");
  assert.equal(normalizeRecoveryCode("ABCD-EFG0"), null, "alfabe dışı");
  assert.equal(normalizeRecoveryCode("123456"), null, "e-posta kodu kurtarma kodu sayılmaz");
  assert.equal(normalizeRecoveryCode(12345678), null);
});

"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { TotpService } from "../../src/infrastructure/security/TotpService";

const totp = new TotpService();
/** RFC 6238 ek B'nin SHA-1 sırrı ("12345678901234567890"). */
const RFC_SIR = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

test("TOTP: RFC 6238 sınama değerleri (son 6 hane)", () => {
  for (const [saniye, kod] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]] as const) {
    assert.equal(totp.codeAt(RFC_SIR, Math.floor(saniye / 30)), kod);
    assert.equal(totp.matchStep(RFC_SIR, kod, new Date(saniye * 1000)), Math.floor(saniye / 30));
  }
});

test("TOTP: bir önceki ve sonraki 30 saniye geçerli, ötesi değil", () => {
  const simdi = new Date(1_800_000_000_000);
  const adim = Math.floor(simdi.getTime() / 30_000);
  for (const fark of [-1, 0, 1]) assert.equal(totp.matchStep(RFC_SIR, totp.codeAt(RFC_SIR, adim + fark), simdi), adim + fark);
  for (const fark of [-2, 2]) assert.equal(totp.matchStep(RFC_SIR, totp.codeAt(RFC_SIR, adim + fark), simdi), null);
  for (const bozuk of ["", "12345", "1234567", "abcdef"]) assert.equal(totp.matchStep(RFC_SIR, bozuk, simdi), null);
});

test("TOTP: sır 160 bit ve her seferinde farklı; adres uygulamaların beklediği biçimde", () => {
  const a = totp.generateSecret();
  assert.match(a, /^[A-Z2-7]{32}$/);
  assert.notEqual(a, totp.generateSecret());
  const u = new URL(totp.uri(a, "ada+1@x.test"));
  assert.equal(u.protocol, "otpauth:");
  assert.equal(u.searchParams.get("secret"), a);
  assert.equal(u.searchParams.get("issuer"), "Donanex");
  assert.ok(u.href.includes("ada%2B1%40x.test"));
});

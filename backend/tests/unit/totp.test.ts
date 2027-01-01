"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import { TotpService } from "../../src/infrastructure/security/TotpService";

const totp = new TotpService();
/** RFC 6238 ek B'nin SHA-1 anahtarı ("12345678901234567890") base32 hâli. */
const ANAHTAR = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const an = (sn: number) => new Date(sn * 1000);

test("TOTP: RFC 6238 örnek değerleriyle aynı kodu üretir", () => {
  const ornekler: [number, string][] = [
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"]
  ];
  for (const [sn, kod] of ornekler) assert.equal(totp.codeAt(ANAHTAR, Math.floor(sn / 30)), kod, String(sn));
});

test("TOTP: bir adım kayma kabul, iki adım ret; biçimsiz kod ret", () => {
  const adim = Math.floor(1234567890 / 30);
  const kod = totp.codeAt(ANAHTAR, adim);
  assert.equal(totp.matchStep(ANAHTAR, kod, an(1234567890)), adim);
  assert.equal(totp.matchStep(ANAHTAR, kod, an(1234567890 + 30)), adim);
  assert.equal(totp.matchStep(ANAHTAR, kod, an(1234567890 - 30)), adim);
  assert.equal(totp.matchStep(ANAHTAR, kod, an(1234567890 + 60)), null);
  for (const bozuk of ["", "12345", "1234567", "abcdef", "００５９２４"]) assert.equal(totp.matchStep(ANAHTAR, bozuk, an(1234567890)), null);
});

test("TOTP: anahtar 160 bit ve her seferinde farklı; adres uygulamaların okuduğu biçimde", () => {
  const anahtarlar = new Set(Array.from({ length: 50 }, () => totp.generateSecret()));
  assert.equal(anahtarlar.size, 50);
  for (const a of anahtarlar) assert.match(a, /^[A-Z2-7]{32}$/);
  const uri = new URL(totp.keyUri(ANAHTAR, "ada+1@example.com"));
  assert.equal(uri.protocol, "otpauth:");
  assert.ok(uri.href.includes("Donanex:ada%2B1%40example.com"));
  assert.equal(uri.searchParams.get("secret"), ANAHTAR);
  assert.equal(uri.searchParams.get("issuer"), "Donanex");
});

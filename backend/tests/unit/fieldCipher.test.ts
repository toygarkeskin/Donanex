"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { FieldCipher, ALAN } from "../../src/infrastructure/security/FieldCipher";

const anahtar = () => crypto.randomBytes(32).toString("base64");

test("AES-256-GCM: şifreler ve çözer; aynı değer her seferinde farklı çıktı verir", () => {
  const c = FieldCipher.fromSpec(`v1:${anahtar()}`);
  const a = c.encrypt("0555 111 22 33", ALAN.USER_PHONE)!;
  const b = c.encrypt("0555 111 22 33", ALAN.USER_PHONE)!;
  assert.match(a, /^enc:v1:[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.notEqual(a, b, "rastgele IV");
  assert.ok(!a.includes("0555"), "düz metin görünmez");
  assert.equal(c.decrypt(a, ALAN.USER_PHONE), "0555 111 22 33");
  assert.equal(c.encrypt(null, ALAN.USER_PHONE), null);
  assert.equal(c.decrypt(null, ALAN.USER_PHONE), null);
  assert.equal(c.decrypt("0555 düz", ALAN.USER_PHONE), "0555 düz", "şifreleme öncesi düz değer olduğu gibi okunur");
});

test("Kurcalanmış değer ve başka sütuna taşınan değer çözülmez", () => {
  const c = FieldCipher.fromSpec(`v1:${anahtar()}`);
  const s = c.encrypt("Moda Cad. No:12", ALAN.ADDRESS_LINE)!;
  const [on, iv, etiket, govde] = [s.slice(0, s.lastIndexOf(":") + 1), ...s.slice(s.lastIndexOf(":") + 1).split(".")];
  const bozuk = `${on}${iv}.${etiket}.${govde.slice(0, -2)}${govde.endsWith("A") ? "B" : "A"}A`;
  assert.throws(() => c.decrypt(bozuk, ALAN.ADDRESS_LINE), "GCM etiketi bütünlüğü korur");
  assert.throws(() => c.decrypt(s, ALAN.USER_PHONE), "AAD: başka sütunun değeri çözülmez");
});

test("Anahtar yenileme: eski sürüm okunur, yeni yazım etkin anahtarla; eksik anahtar açık hata verir", () => {
  const eski = anahtar();
  const v1 = FieldCipher.fromSpec(`v1:${eski}`);
  const eskiDeger = v1.encrypt("0555 000 00 00", ALAN.ORDER_PHONE)!;

  const v2 = FieldCipher.fromSpec(`v2:${anahtar()},v1:${eski}`);
  assert.equal(v2.activeVersion, "v2");
  assert.equal(v2.decrypt(eskiDeger, ALAN.ORDER_PHONE), "0555 000 00 00", "eski sürüm hâlâ okunur");
  assert.equal(v2.needsRekey(eskiDeger), true);
  const yeni = v2.encrypt("0555 000 00 00", ALAN.ORDER_PHONE)!;
  assert.match(yeni, /^enc:v2:/);
  assert.equal(v2.needsRekey(yeni), false);
  assert.equal(v2.needsRekey("düz"), true, "düz değer şifrelenmeli");
  assert.equal(v2.needsRekey(null), false);

  const yalnizV2 = FieldCipher.fromSpec(`v2:${anahtar()}`);
  assert.throws(() => yalnizV2.decrypt(eskiDeger, ALAN.ORDER_PHONE), /sürüm v1/);
});

test("JSON alan (teslimat adresi) şifrelenir; düz JSON geriye dönük okunur", () => {
  const c = FieldCipher.fromSpec(`v1:${anahtar()}`);
  const adres = { fullName: "Ayşe Yılmaz", city: "İstanbul", line: "Moda Cad. 12" };
  const s = c.encryptJson(adres, ALAN.ORDER_ADDRESS)!;
  assert.ok(!JSON.stringify(s).includes("Moda"));
  assert.deepEqual(c.decryptJson(s, ALAN.ORDER_ADDRESS), adres);
  assert.deepEqual(c.decryptJson(adres, ALAN.ORDER_ADDRESS), adres, "eski düz kayıt");
  assert.equal(c.jsonNeedsRekey(adres), true);
  assert.equal(c.jsonNeedsRekey(s), false);
});

test("Anahtar biçimi denetlenir; geliştirmede türetilmiş anahtar kararlıdır", () => {
  assert.throws(() => FieldCipher.fromSpec("v1:kisa"), /32 bayt/);
  assert.throws(() => FieldCipher.fromSpec(`V1!:${anahtar()}`), /sürüm/);
  assert.throws(() => FieldCipher.fromSpec(""), /tanımlı değil/);
  const a = FieldCipher.fromSpec("", "p".repeat(40));
  const b = FieldCipher.fromSpec("", "p".repeat(40));
  assert.equal(a.activeVersion, "dev");
  assert.equal(b.decrypt(a.encrypt("x", "t.c")!, "t.c"), "x", "aynı sırdan aynı anahtar");
});

test("kör indeks: yazım farkı aynı özeti verir, sütun ve anahtar değişince özet değişir", () => {
  const anahtar = (v: string, b: number) => new FieldCipher([{ version: v, key: Buffer.alloc(32, b) }]);
  const c = anahtar("v1", 1);
  const ozet = c.phoneIndex("0555 111 22 33", "users.phone");
  assert.match(String(ozet), /^v1:[a-f0-9]{64}$/);
  for (const yazim of ["+90 (555) 111-22-33", "5551112233", "905551112233"]) assert.equal(c.phoneIndex(yazim, "users.phone"), ozet);
  assert.notEqual(c.phoneIndex("05551112234", "users.phone"), ozet);
  assert.notEqual(c.phoneIndex("05551112233", "orders.contact_phone"), ozet);
  assert.notEqual(anahtar("v1", 2).phoneIndex("05551112233", "users.phone"), ozet);
  assert.equal(c.phoneIndex(null, "users.phone"), null);
  assert.equal(c.phoneIndex("-", "users.phone"), "v1:-");
});

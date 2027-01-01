"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";

import { loadConfig, validateConfig } from "../../src/config/env";

const keys = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" }
});

/** Geçerli bir ortam; testler bunun üzerine tek bir değeri bozar. */
const valid = {
  NODE_ENV: "development",
  DB_NAME: "donanex",
  DB_USER: "donanex",
  DB_PASSWORD: crypto.randomBytes(18).toString("hex"),
  JWT_PRIVATE_KEY: keys.privateKey,
  JWT_PUBLIC_KEY: keys.publicKey,
  TOKEN_PEPPER: "p".repeat(40),
  DATA_ENCRYPTION_KEYS: `v1:${crypto.randomBytes(32).toString("base64")}`
};

const problemsFor = (overrides: Record<string, string>) => validateConfig(loadConfig({ ...valid, ...overrides })).join(" | ");

test("Geçerli ayarlar kabul edilir", () => {
  assert.deepEqual(validateConfig(loadConfig(valid)), []);
});

test("PEM anahtarı tek satırdan geri açılır", () => {
  const config = loadConfig(valid);
  assert.ok(config.jwt.privateKey.includes("-----BEGIN PRIVATE KEY-----"));
  assert.ok(config.jwt.privateKey.includes("\n"), "satır sonları geri açılmalı");
});

test("Eksik veritabanı ayarı reddedilir", () => {
  assert.match(problemsFor({ DB_PASSWORD: "" }), /DB_NAME, DB_USER ve DB_PASSWORD/);
  assert.match(problemsFor({ DB_NAME: "" }), /DB_NAME/);
});

test("Zayıf veya eksik gizli değerler reddedilir", () => {
  assert.match(problemsFor({ TOKEN_PEPPER: "kisa" }), /TOKEN_PEPPER/);
  assert.match(problemsFor({ JWT_PRIVATE_KEY: "" }), /JWT_PRIVATE_KEY/);
  assert.match(problemsFor({ JWT_PRIVATE_KEY: "bu-bir-pem-degil" }), /PEM/);
  assert.match(problemsFor({ DB_PASSWORD: "parola123" }), /tahmin edilebilir/);
  assert.match(problemsFor({ BOOTSTRAP_ADMIN_PASSWORD: "kisa" }), /ADMIN_PASSWORD/);
});

test("Demo varsayılanları geliştirme ortamında geçerlidir", () => {
  const config = loadConfig({ ...valid, PAYMENTS_MODE: "simulated", SEED_DEMO_DATA: "true" });
  assert.equal(config.paymentsMode, "simulated");
  assert.equal(config.seedDemoData, true);
  assert.equal(config.cookieSecure, false);
  assert.deepEqual(validateConfig(config), []);
});

/** Üretimde geçerli sayılan eksiksiz ortam; testler bunun üzerine tek değeri bozar. */
const production = {
  NODE_ENV: "production",
  PAYMENTS_MODE: "iyzico",
  IYZICO_API_KEY: "canli-a",
  IYZICO_SECRET_KEY: "canli-s",
  IYZICO_BASE_URL: "https://api.iyzipay.com",
  IYZICO_BUYER_IDENTITY_NUMBER: "10000000146",
  BOOTSTRAP_ADMIN_EMAIL: "admin@donanex.com",
  SMTP_HOST: "smtp.saglayici.example",
  SMTP_FROM: "Donanex <noreply@donanex.com>"
};

test("Üretimde e-posta yakalayıcısı, boş sunucu ya da .test gönderen reddedilir", () => {
  for (const SMTP_HOST of ["", "mail", "localhost", "127.0.0.1"]) {
    assert.match(problemsFor({ ...production, SMTP_HOST }), /SMTP_HOST/);
  }
  assert.match(problemsFor({ ...production, SMTP_FROM: "" }), /SMTP_FROM/);
  assert.match(problemsFor({ ...production, SMTP_FROM: "Donanex <noreply@donanex.test>" }), /SMTP_FROM/);
  assert.match(problemsFor({ ...production, SMTP_USER: "kullanici" }), /SMTP_PASS/);
  assert.equal(loadConfig({ ...valid, ...production }).smtp.requireTLS, true);
  assert.equal(loadConfig(valid).smtp.requireTLS, false);
  // Geliştirmede Mailpit geçerli kalır.
  assert.deepEqual(validateConfig(loadConfig({ ...valid, SMTP_HOST: "mail" })), []);
});

test("Üretimde güvensiz ayarlar sunucuyu başlatmaz", () => {
  // Üretim varsayılanları zaten güvenli: Secure çerez açık, benzetim kapalı.
  const config = loadConfig({ ...valid, ...production });
  assert.equal(config.cookieSecure, true);
  assert.deepEqual(validateConfig(config), []);

  assert.match(problemsFor({ ...production, COOKIE_SECURE: "false" }), /COOKIE_SECURE/);
  assert.match(problemsFor({ ...production, PAYMENTS_MODE: "simulated" }), /PAYMENTS_MODE/);
  assert.match(problemsFor({ ...production, SEED_DEMO_DATA: "true" }), /SEED_DEMO_DATA/);
  assert.match(problemsFor({ ...production, DEMO_LOGIN: "true" }), /DEMO_LOGIN/);
  // Alan şifreleme anahtarı üretimde zorunlu; verilmişse biçimi doğrulanır.
  assert.match(problemsFor({ ...production, DATA_ENCRYPTION_KEYS: "" }), /DATA_ENCRYPTION_KEYS/);
  assert.match(problemsFor({ DATA_ENCRYPTION_KEYS: "v1:kisa" }), /DATA_ENCRYPTION_KEYS geçersiz/);
  // Gerçek ödeme modu anahtarsız açılmaz; bilinmeyen mod reddedilir.
  assert.match(problemsFor({ PAYMENTS_MODE: "iyzico" }), /IYZICO_API_KEY/);
  assert.match(problemsFor({ PAYMENTS_MODE: "live" }), /PAYMENTS_MODE/);
});

test("Üretimde iyzico sandbox adresi ya da sahte kimlik numarası sunucuyu başlatmaz", () => {
  // Sandbox adresi (açık ya da varsayılan) reddedilir.
  assert.match(problemsFor({ ...production, IYZICO_BASE_URL: "https://sandbox-api.iyzipay.com" }), /IYZICO_BASE_URL sandbox/);
  assert.match(problemsFor({ ...production, IYZICO_BASE_URL: "" }), /IYZICO_BASE_URL sandbox/);
  // Boş ya da sahte varsayılan kimlik reddedilir.
  assert.match(problemsFor({ ...production, IYZICO_BUYER_IDENTITY_NUMBER: "" }), /IYZICO_BUYER_IDENTITY_NUMBER/);
  assert.match(problemsFor({ ...production, IYZICO_BUYER_IDENTITY_NUMBER: "11111111111" }), /IYZICO_BUYER_IDENTITY_NUMBER/);
  // Geçerli canlı ayar kabul edilir.
  assert.equal(problemsFor(production), "");
  // Geliştirme/testte sandbox ve sahte kimlik serbesttir.
  assert.equal(problemsFor({ ...production, NODE_ENV: "development", IYZICO_BASE_URL: "", IYZICO_BUYER_IDENTITY_NUMBER: "" }), "");
  assert.equal(problemsFor({ ...production, NODE_ENV: "test", IYZICO_BASE_URL: "https://sandbox-api.iyzipay.com", IYZICO_BUYER_IDENTITY_NUMBER: "11111111111" }), "");
});

test("Üretimde varsayılan ya da .test yönetici e-postası sunucuyu başlatmaz", () => {
  assert.match(problemsFor({ ...production, BOOTSTRAP_ADMIN_EMAIL: "" }), /BOOTSTRAP_ADMIN_EMAIL/);
  assert.match(problemsFor({ ...production, BOOTSTRAP_ADMIN_EMAIL: "admin@donanex.test" }), /BOOTSTRAP_ADMIN_EMAIL/);
  assert.match(problemsFor({ ...production, BOOTSTRAP_ADMIN_EMAIL: "Biri@Ornek.TEST" }), /BOOTSTRAP_ADMIN_EMAIL/);
  // Şablondaki değer ve benzeri gerçek adresler geçerli kalır.
  assert.equal(problemsFor({ ...production, BOOTSTRAP_ADMIN_EMAIL: "admin@donanex.com" }), "");
  // Geliştirmede varsayılan serbest.
  assert.equal(problemsFor({ BOOTSTRAP_ADMIN_EMAIL: "" }), "");
});

test("PUBLIC_URL sondaki eğik çizgiden arındırılır ve issuer olur", () => {
  const config = loadConfig({ ...valid, PUBLIC_URL: "https://donanex.test/" });
  assert.equal(config.publicUrl, "https://donanex.test");
  assert.equal(config.issuer, "https://donanex.test");
});

test("PUBLIC_URL tünele çevrilse bile yerel giriş adresi kayıtlı kalır", () => {
  /*
   * Gerçek bir arıza: telefonda denemek için PUBLIC_URL bir tünel adresine
   * çevrilince bilgisayardaki giriş "redirect_uri bu istemci için kayıtlı
   * değil" diye kırıldı. Sebebi redirect_uris'in tek kaynağının PUBLIC_URL
   * olmasıydı.
   */
  const config = loadConfig({ ...valid, PUBLIC_URL: "https://rastgele-kelimeler.trycloudflare.com" });
  assert.ok(
    config.extraRedirectUris.includes("http://localhost:8090/auth/callback"),
    "geliştirmede yerel adres her zaman kabul edilmeli"
  );
  assert.ok(config.extraRedirectUris.includes("http://localhost:5173/auth/callback"), "Vite adresi de kalmalı");
});

test("Üretimde ek giriş adresi varsayılan olarak yoktur", () => {
  // localhost'a dönen bir redirect_uri üretimde yalnızca saldırı yüzeyi.
  const config = loadConfig({ ...valid, ...production });
  assert.deepEqual(config.extraRedirectUris, []);
});

test("EXTRA_REDIRECT_URIS virgülle ayrılır ve boşluklar atılır", () => {
  const config = loadConfig({
    ...valid,
    EXTRA_REDIRECT_URIS: " https://a.test/auth/callback , https://b.test/auth/callback ,, "
  });
  assert.deepEqual(config.extraRedirectUris, ["https://a.test/auth/callback", "https://b.test/auth/callback"]);
});

test("Boş EXTRA_REDIRECT_URIS varsayılanı silmez", () => {
  /*
   * docker compose, tanımsız bir değişkeni BOŞ DİZE olarak geçiriyor.
   * Boş dize "verilmedi" sayılmazsa, ayarı compose'tan geçirmek yerel giriş
   * adreslerini sessizce siler ve hata ancak telefonda denerken çıkar.
   */
  const config = loadConfig({ ...valid, EXTRA_REDIRECT_URIS: "" });
  assert.ok(config.extraRedirectUris.includes("http://localhost:8090/auth/callback"));
});

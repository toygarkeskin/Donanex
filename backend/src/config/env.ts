"use strict";

import path from "node:path";
import { FieldCipher } from "../infrastructure/security/FieldCipher";
import { vapidProblem, type VapidKeys } from "../infrastructure/notifications/WebPushSender";
import dotenv from "dotenv";

import type { DbConfig } from "../infrastructure/persistence/postgres/pool";
import type { LogLevel } from "../infrastructure/logging/SeqLogger";
import type { SmtpConfig } from "../infrastructure/mail/NodemailerMailer";

// Önce backend/.env, sonra proje kökündeki .env okunur (ilk bulunan geçerli).
// Docker'da değerler compose tarafından verilir; .env dosyası imaja girmez.
dotenv.config({
  path: [path.resolve(__dirname, "../../.env"), path.resolve(__dirname, "../../../.env")],
  quiet: true
});

const MIN_SECRET_LENGTH = 32;
const PLACEHOLDER = /^(guclu-bir|change-?me|password|parola|secret|admin|test|123)/i;

/** loadConfig'in kimlik numarası verilmediğinde kullandığı sahte değer. */
const PLACEHOLDER_IDENTITY_NUMBER = "11111111111";

/** Postayı yakalayıp internete çıkarmayan geliştirme sunucuları (compose'daki "mail" Mailpit'tir). */
const DEV_SMTP_HOSTS = ["mail", "mailpit", "localhost", "127.0.0.1", "::1"];

function flag(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === "") return fallback;
  return String(value).toLowerCase() === "true";
}

/** .env tek satırda tuttuğu için PEM'deki \n'ler geri açılır. */
const pem = (value: string | undefined): string => (value ? String(value).replace(/\\n/g, "\n").trim() : "");

/** Çalışma zamanı ayarları. Tamamı dondurulmuştur: açılıştan sonra değişmez. */
export interface AppConfig {
  readonly role: string;
  readonly port: number;
  readonly isProduction: boolean;
  readonly isTest: boolean;
  readonly publicUrl: string;
  /** PUBLIC_URL'in yanında giriş dönüşü için kabul edilecek EK adresler. */
  readonly extraRedirectUris: readonly string[];
  /** Jetonların "iss" alanı. Doğrulayan taraf bu değeri bekler. */
  readonly issuer: string;
  /** Express'in "trust proxy" ayarı: atlanacak vekil sayısı ya da false. */
  readonly trustProxy: number | string | false;
  readonly cookieSecure: boolean;
  /** "simulated" (benzetim) ya da "iyzico" (gerçek ödeme formu). */
  readonly paymentsMode: string;
  /** iyzico anahtarları yalnızca ortam değişkeninden gelir; depoya girmez. */
  readonly iyzico?: {
    readonly apiKey: string;
    readonly secretKey: string;
    readonly baseUrl: string;
    readonly buyerIdentityNumber: string;
    /** Pazaryeri bölünmesi (alt üye işyerleri). Varsayılan açık. */
    readonly marketplace?: boolean;
  };
  /** Platform komisyonu, baz puan (1000 = %10). Karar: tek oran %10. */
  readonly platformCommissionBps: number;
  readonly seedDemoData: boolean;
  /** Giriş ekranında parolasız, salt okunur demo düğmeleri. Üretimde reddedilir. */
  readonly demoLogin?: boolean;
  readonly uploadDir: string;
  readonly db: DbConfig;
  readonly redisUrl: string;
  readonly rabbitUrl: string;
  readonly jwt: { readonly privateKey: string; readonly publicKey: string };
  readonly tokenPepper: string;
  /**
   * Alan şifreleme anahtarları: "v2:<base64 32 bayt>,v1:<…>" (ilki etkin).
   * Geliştirme/testte boşsa TOKEN_PEPPER'dan türetilir; üretimde zorunlu.
   */
  readonly dataEncryptionKeys: string;
  /** Tarayıcı bildirimi (Web Push) anahtarları; verilmezse özellik kapalı. */
  readonly vapid?: VapidKeys | null;
  readonly logging: { readonly url: string; readonly apiKey: string; readonly level: LogLevel };
  readonly smtp: SmtpConfig;
  readonly bootstrapAdmin: { readonly email: string; readonly password: string };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const isProduction = env.NODE_ENV === "production";
  const publicUrl = String(env.PUBLIC_URL || "http://localhost:8090").replace(/\/+$/, "");

  return Object.freeze({
    role: env.ROLE || "api",
    port: Number(env.PORT || 3000),
    isProduction,
    isTest: env.NODE_ENV === "test",
    publicUrl,
    /*
     * Giriş dönüşünün kabul edileceği EK adresler.
     *
     * redirect_uris'in tek kaynağı PUBLIC_URL olduğunda, PUBLIC_URL'i bir
     * tünele çevirmek YERELDEKİ girişi anında kırıyor: tarayıcı
     * http://localhost:8090/auth/callback gönderiyor, kayıtlı tek adres
     * tünelin adresi oluyor, istek "redirect_uri kayıtlı değil" diye
     * reddediliyor. Telefonda denemek için PUBLIC_URL'i değiştirmek olağan
     * bir iş olduğundan geliştirmede yerel adresler HER ZAMAN kayıtlı kalır.
     *
     * Üretimde varsayılan BOŞ: orada localhost'a dönen bir redirect_uri
     * tutmanın faydası yok, yalnızca saldırı yüzeyini genişletir.
     *
     * WEB_PORT'u değiştirdiysen bu değişkeni elle vermen gerekir; api
     * konteyneri compose'un yayın portunu görmüyor.
     */
    extraRedirectUris: Object.freeze(
      String(
        // Boş dize de "verilmedi" sayılır: compose tanımsız değişkeni boş
        // geçiriyor, "??" buna düşmediği için varsayılan kaybolurdu.
        env.EXTRA_REDIRECT_URIS ||
          (isProduction ? "" : "http://localhost:8090/auth/callback,http://localhost:5173/auth/callback")
      )
        .split(",")
        .map((adres) => adres.trim())
        .filter(Boolean)
    ),
    // Jetonların "iss" alanı. Doğrulayan taraf bu değeri bekler.
    issuer: publicUrl,
    trustProxy: env.TRUST_PROXY ? Number(env.TRUST_PROXY) || env.TRUST_PROXY : false,
    cookieSecure: flag(env.COOKIE_SECURE, isProduction),
    paymentsMode: env.PAYMENTS_MODE || "simulated",
    iyzico: Object.freeze({
      apiKey: env.IYZICO_API_KEY || "",
      secretKey: env.IYZICO_SECRET_KEY || "",
      // Varsayılan test (sandbox) ortamı; gerçek ortam için https://api.iyzipay.com verilir.
      baseUrl: env.IYZICO_BASE_URL || "https://sandbox-api.iyzipay.com",
      // TCKN toplanmıyor; iyzico alıcı kimlik numarası istiyor. İşletme kararıyla değiştirilebilir.
      buyerIdentityNumber: env.IYZICO_BUYER_IDENTITY_NUMBER || "11111111111",
      // Pazaryeri: her kalemin mağaza payı mağazanın alt üye işyeri hesabına bölünür.
      marketplace: flag(env.IYZICO_MARKETPLACE, true)
    }),
    platformCommissionBps: Number(env.PLATFORM_COMMISSION_BPS ?? 1000),
    seedDemoData: flag(env.SEED_DEMO_DATA, false),
    demoLogin: flag(env.DEMO_LOGIN, false),
    // Yüklenen ürün görsellerinin yeri. Konteynerde kalıcı bir volume;
    // yerel çalışmada proje altındaki var/ klasörü (git tarafından yok sayılır).
    uploadDir: env.UPLOAD_DIR || "./var/uploads",

    db: Object.freeze({
      host: env.DB_HOST || "127.0.0.1",
      port: Number(env.DB_PORT || 5432),
      database: env.DB_NAME!,
      user: env.DB_USER!,
      password: env.DB_PASSWORD!,
      poolSize: Number(env.DB_POOL_SIZE || 10)
    }),

    redisUrl: env.REDIS_URL || "",
    rabbitUrl: env.RABBITMQ_URL || "",

    jwt: Object.freeze({
      privateKey: pem(env.JWT_PRIVATE_KEY),
      publicKey: pem(env.JWT_PUBLIC_KEY)
    }),
    tokenPepper: env.TOKEN_PEPPER || "",
    dataEncryptionKeys: env.DATA_ENCRYPTION_KEYS || "",
    vapid:
      env.VAPID_PUBLIC_KEY || env.VAPID_PRIVATE_KEY
        ? Object.freeze({
            publicKey: env.VAPID_PUBLIC_KEY || "",
            privateKey: env.VAPID_PRIVATE_KEY || "",
            subject: env.VAPID_SUBJECT || publicUrl
          })
        : null,

    logging: Object.freeze({
      url: env.SEQ_URL || "",
      apiKey: env.SEQ_API_KEY || "",
      level: (env.LOG_LEVEL || "info") as LogLevel
    }),

    smtp: Object.freeze({
      host: env.SMTP_HOST || "",
      port: Number(env.SMTP_PORT || 1025),
      secure: flag(env.SMTP_SECURE, false),
      // Üretimde STARTTLS zorunlu: sunucu sunmuyorsa kimlik bilgisi düz metin gönderilmez.
      requireTLS: isProduction && !flag(env.SMTP_SECURE, false),
      user: env.SMTP_USER || "",
      pass: env.SMTP_PASS || "",
      from: env.SMTP_FROM || "Donanex <noreply@donanex.test>"
    }),

    bootstrapAdmin: Object.freeze({
      email: env.BOOTSTRAP_ADMIN_EMAIL || "admin@donanex.test",
      password: env.BOOTSTRAP_ADMIN_PASSWORD || ""
    })
  });
}

/**
 * Eksik ya da zayıf ayarları listeler. Sunucu bu listeyle BAŞLAMAZ:
 * yanlış yapılandırılmış bir sistemin sessizce ayağa kalkıp güvensiz
 * çalışmasındansa, açılışta durup nedeni söylemesi yeğdir.
 *
 * db.database/user/password tipte string yazılıdır ama ortam değişkeni
 * verilmemiş olabilir; bu yüzden burada gerçekten var mı diye bakılır.
 */
export function validateConfig(config: AppConfig): string[] {
  const problems: string[] = [];

  if (!Number.isInteger(config.platformCommissionBps) || config.platformCommissionBps < 0 || config.platformCommissionBps > 5000) {
    problems.push("PLATFORM_COMMISSION_BPS 0 ile 5000 arasında bir tam sayı olmalıdır (1000 = %10).");
  }
  if (!["simulated", "iyzico"].includes(config.paymentsMode)) {
    problems.push('PAYMENTS_MODE "simulated" ya da "iyzico" olmalıdır.');
  }
  if (config.paymentsMode === "iyzico" && (!config.iyzico?.apiKey || !config.iyzico?.secretKey)) {
    problems.push("PAYMENTS_MODE=iyzico için IYZICO_API_KEY ve IYZICO_SECRET_KEY zorunludur.");
  }
  if (!config.db.database || !config.db.user || !config.db.password) {
    problems.push("DB_NAME, DB_USER ve DB_PASSWORD zorunludur.");
  }
  if (!config.jwt.privateKey || !config.jwt.publicKey) {
    problems.push("JWT_PRIVATE_KEY ve JWT_PUBLIC_KEY zorunludur (generate-env.js ile üretin).");
  }
  if (config.jwt.privateKey && !config.jwt.privateKey.includes("PRIVATE KEY")) {
    problems.push("JWT_PRIVATE_KEY geçerli bir PEM değil.");
  }
  if (config.tokenPepper.length < MIN_SECRET_LENGTH) {
    problems.push(`TOKEN_PEPPER en az ${MIN_SECRET_LENGTH} karakter olmalıdır.`);
  }
  if (PLACEHOLDER.test(config.db.password || "")) {
    problems.push("DB_PASSWORD örnek veya tahmin edilebilir bir değer olamaz.");
  }
  if (config.bootstrapAdmin.password && config.bootstrapAdmin.password.length < 12) {
    problems.push("BOOTSTRAP_ADMIN_PASSWORD en az 12 karakter olmalıdır (ya da boş bırakın, üretilsin).");
  }

  if (config.dataEncryptionKeys) {
    try {
      FieldCipher.fromSpec(config.dataEncryptionKeys);
    } catch (hata) {
      problems.push(`DATA_ENCRYPTION_KEYS geçersiz: ${hata instanceof Error ? hata.message : String(hata)}`);
    }
  }

  if (config.vapid) {
    const sorun = vapidProblem(config.vapid);
    if (sorun) problems.push(`Tarayıcı bildirimi ayarı geçersiz: ${sorun} (generate-env.js ile üretin ya da ikisini de boş bırakın).`);
  }

  if (config.isProduction) {
    if (!config.dataEncryptionKeys) {
      problems.push("Üretimde DATA_ENCRYPTION_KEYS zorunludur (generate-env.js ile üretin; veriden ayrı saklayın).");
    }
    if (!config.cookieSecure) {
      problems.push("Üretimde COOKIE_SECURE=true olmalıdır (HTTPS zorunlu).");
    }
    if (config.paymentsMode === "simulated") {
      problems.push("Üretimde PAYMENTS_MODE=simulated kullanılamaz; gerçek ödeme sağlayıcısı bağlanmalıdır.");
    }
    if (config.seedDemoData) {
      problems.push("Üretimde SEED_DEMO_DATA=true kullanılamaz.");
    }
    if (config.demoLogin) {
      problems.push("Üretimde DEMO_LOGIN=true kullanılamaz.");
    }
    if (config.paymentsMode === "iyzico") {
      const baseUrl = config.iyzico?.baseUrl || "";
      if (!baseUrl || /sandbox/i.test(baseUrl)) {
        problems.push(
          "Üretimde IYZICO_BASE_URL sandbox adresi olamaz; ödemeler sessizce test ortamına giderdi. IYZICO_BASE_URL=https://api.iyzipay.com verin."
        );
      }
      const kimlik = config.iyzico?.buyerIdentityNumber || "";
      if (!kimlik || kimlik === PLACEHOLDER_IDENTITY_NUMBER) {
        problems.push(
          "Üretimde IYZICO_BUYER_IDENTITY_NUMBER boş ya da sahte varsayılan (11111111111) olamaz; gerçek iyzico'ya sahte kimlik gönderilmez. İşletmenin iyzico ile kararlaştırdığı geçerli değeri verin."
        );
      }
    }
    // Üretimde posta kullanıcının kendi kutusuna gitmeli; yakalayıcı ya da boş ayar sessizce yutar.
    const smtpHost = (config.smtp.host || "").trim().toLowerCase();
    if (!smtpHost || DEV_SMTP_HOSTS.includes(smtpHost)) {
      problems.push(
        'Üretimde SMTP_HOST gerçek bir e-posta sağlayıcısı olmalıdır (boş, "mail" ya da localhost olamaz); aksi halde doğrulama ve parola sıfırlama e-postaları kimseye ulaşmaz.'
      );
    }
    const gonderen = (/<([^>]*)>\s*$/.exec(config.smtp.from || "")?.[1] ?? config.smtp.from ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gonderen) || /\.(test|local|localhost)$/i.test(gonderen)) {
      problems.push("Üretimde SMTP_FROM doğrulanmış alan adınızdan bir adres olmalıdır (ör. Donanex <noreply@donanex.com>).");
    }
    if (Boolean(config.smtp.user) !== Boolean(config.smtp.pass)) {
      problems.push("SMTP_USER ve SMTP_PASS birlikte verilmelidir (ya da ikisi de boş olmalıdır).");
    }

    const adminEposta = config.bootstrapAdmin.email.trim().toLowerCase();
    if (!adminEposta || adminEposta.endsWith(".test")) {
      problems.push(
        "Üretimde BOOTSTRAP_ADMIN_EMAIL gerçek, ulaşılabilir bir adres olmalıdır (boş ya da .test uzantılı varsayılan admin@donanex.test olamaz); parola sıfırlama e-postası bu adrese gider."
      );
    }
  }

  return problems;
}

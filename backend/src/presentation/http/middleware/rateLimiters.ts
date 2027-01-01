"use strict";

import rateLimit, { MemoryStore, type Options, type Store } from "express-rate-limit";
import { RedisStore, type RedisReply } from "rate-limit-redis";
import type { RequestHandler } from "express";

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const passThrough: RequestHandler = (_req, _res, next) => next();

/**
 * Sayaçları Redis'te tutmak için gereken en küçük arayüz.
 *
 * Tüm redis istemcisi değil yalnızca bu tek metot istenir: sınırlayıcı
 * başka bir şeye dokunmasın ve testte yerine küçük bir sahte konabilsin.
 */
export interface RateLimitRedisClient {
  sendCommand(args: string[]): Promise<RedisReply>;
  /** false ise komut gönderilmez; bağlantısız istemci komutu kuyrukta bekletir. */
  readonly isReady?: boolean;
}

/**
 * Sayaçlar Redis'te; erişilemezse istek düşmesin ve sınır kalkmasın diye süreç
 * içi sayaca düşülür.
 */
class YedekliSayac implements Store {
  private readonly bellek = new MemoryStore();
  private redis: RedisStore | undefined;
  private ayar!: Options;
  readonly prefix: string;

  constructor(
    private readonly client: RateLimitRedisClient,
    name: string
  ) {
    this.prefix = `rl:${name}:`;
  }

  init(options: Options): void {
    this.ayar = options;
    this.bellek.init(options);
  }

  private async dene<T>(redisIle: (s: RedisStore) => Promise<T>, bellekIle: () => Promise<T>): Promise<T> {
    if (this.client.isReady === false) return bellekIle();
    try {
      if (!this.redis) {
        this.redis = new RedisStore({ prefix: this.prefix, sendCommand: (...args: string[]) => this.client.sendCommand(args) });
        this.redis.init(this.ayar);
      }
      return await redisIle(this.redis);
    } catch {
      this.redis = undefined;
      return bellekIle();
    }
  }

  increment(key: string) {
    return this.dene(
      (s) => s.increment(key),
      () => this.bellek.increment(key)
    );
  }

  decrement(key: string) {
    return this.dene(
      (s) => s.decrement(key),
      () => this.bellek.decrement(key)
    );
  }

  resetKey(key: string) {
    return this.dene(
      (s) => s.resetKey(key),
      () => this.bellek.resetKey(key)
    );
  }
}

export interface RateLimiterOptions {
  readonly enabled?: boolean;
  readonly redisClient?: RateLimitRedisClient | null;
}

/** Uygulamanın kullandığı sınırlayıcılar; adları rotalarda geçer. */
export interface RateLimiters {
  readonly api: RequestHandler;
  readonly signIn: RequestHandler;
  readonly demo: RequestHandler;
  readonly register: RequestHandler;
  readonly token: RequestHandler;
  readonly passwordReset: RequestHandler;
  readonly passwordChange: RequestHandler;
  readonly emailVerification: RequestHandler;
  readonly pairing: RequestHandler;
  readonly telemetry: RequestHandler;
  readonly checkout: RequestHandler;
  readonly tracking: RequestHandler;
  readonly support: RequestHandler;
  readonly storeApplication: RequestHandler;
  readonly dataExport: RequestHandler;
  readonly mediaUpload: RequestHandler;
  readonly supplierMail: RequestHandler;
}

/**
 * İstek sınırları.
 *
 * Sayaçlar Redis'te tutulur: birden çok API konteyneri çalıştığında sınır
 * ortak sayılır ve sunucu yeniden başlayınca sıfırlanmaz.
 *
 * Giriş ve parola uçlarında yalnızca BAŞARISIZ denemeler sayılır; doğru
 * parolayla çalışan kullanıcı sınıra takılmaz.
 */
export function createRateLimiters({ enabled = true, redisClient = null }: RateLimiterOptions = {}): RateLimiters {
  /**
   * Her limitin KENDİ Redis öneki olmalıdır. Ortak önek kullanılırsa bütün
   * limitler tek bir sayacı paylaşır ve en dar limit (ör. kayıt) tüm siteyi
   * kilitler — sessiz ama yıkıcı bir hata.
   */
  const storeFor = (name: string) => (redisClient ? new YedekliSayac(redisClient, name) : undefined);

  const limiter = (name: string, limit: number, message: string, options: Partial<Options> = {}): RequestHandler =>
    enabled
      ? rateLimit({
          windowMs: FIFTEEN_MINUTES,
          limit,
          standardHeaders: "draft-8",
          legacyHeaders: false,
          store: storeFor(name),
          message: { error: "rate_limited", message },
          ...options
        })
      : passThrough;

  const LATER = "Lütfen daha sonra tekrar deneyin.";
  const failedOnly: Partial<Options> = { skipSuccessfulRequests: true };

  return {
    api: limiter("api", 900, `Çok fazla istek gönderildi. ${LATER}`),
    signIn: limiter("signin", 10, `Çok fazla hatalı giriş denemesi. ${LATER}`, failedOnly),
    // Parolasız tanıtım girişi: her çağrı bir oturum satırı açar.
    demo: limiter("demo", 30, `Çok fazla demo girişi. ${LATER}`),
    register: limiter("register", 10, `Çok fazla kayıt denemesi. ${LATER}`),
    token: limiter("token", 120, `Çok fazla jeton isteği. ${LATER}`),
    passwordReset: limiter("pwreset", 5, `Çok fazla parola sıfırlama isteği. ${LATER}`),
    passwordChange: limiter("pwchange", 10, `Çok fazla deneme. ${LATER}`, failedOnly),
    // QR eşleştirme isteği açmak: sahte isteklerle tabloyu doldurmayı sınırlar.
    pairing: limiter("pairing", 30, `Çok fazla QR isteği. ${LATER}`),
    // Tarayıcı hata bildirimi: hatalı bir sayfa döngüye girerse kaydı boğmasın.
    telemetry: limiter("telemetry", 60, `Çok fazla hata bildirimi. ${LATER}`),
    emailVerification: limiter("emailverify", 5, `Çok fazla doğrulama e-postası istendi. ${LATER}`),
    // Sahte siparişlerle stok kilitlemeyi sınırlar.
    checkout: limiter("checkout", 30, `Çok fazla sipariş denemesi. ${LATER}`),
    tracking: limiter("tracking", 30, `Çok fazla takip denemesi. ${LATER}`),
    support: limiter("support", 10, `Çok fazla destek talebi gönderdiniz. ${LATER}`),
    storeApplication: limiter("storeapp", 3, `Çok fazla mağaza başvurusu. ${LATER}`),
    // Kişisel veri dökümü ağır bir sorgu ve hassas bir dosya: seyrek istenir.
    dataExport: limiter("dataexport", 5, `Çok fazla veri indirme isteği. ${LATER}`),
    // Medya yükleme disk ve işlemci yer: yükleme başına sınır.
    mediaUpload: limiter("mediaupload", 60, `Çok fazla görsel yüklendi. ${LATER}`),
    // Alıcı adresini mağaza seçer: sınır IP'ye değil mağazaya bağlı, yoksa platform istenmeyen posta aracı olur.
    supplierMail: limiter("suppliermail", 20, `Bu mağazadan çok fazla sipariş e-postası gönderildi. ${LATER}`, {
      windowMs: 60 * 60 * 1000,
      keyGenerator: (req) => String(req.params.storeId)
    })
  };
}

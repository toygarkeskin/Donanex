"use strict";

import { createClient, type RedisClientType } from "redis";

import type { Cache, Logger } from "../../application/shared/contracts";

/**
 * Redis önbelleği.
 *
 * Kullanım alanları: katalog sorguları, yetki çözümü, bekleyen OAuth istekleri
 * ve istek sınırlama sayaçları. Önbellek kullanılamazsa sistem çalışmayı
 * sürdürür (sadece yavaşlar) — bu yüzden okuma hataları yutulur.
 */
export class RedisCache implements Cache {
  private readonly logger: Partial<Logger>;
  /**
   * Ham istemci. İstek sınırlayıcı sayaçlarını doğrudan Redis komutlarıyla
   * tuttuğu için dışarı açıldı; önbellek okuma/yazması için kullanılmaz.
   */
  readonly client: RedisClientType;
  /** Bağlantı kopmuşsa önbelleğe hiç gidilmez, doğrudan kaynağa düşülür. */
  available = false;
  /**
   * Redis erişilemezken deneme sayaçları süreç içinde tutulur: kaba kuvvet
   * koruması kesintide tümden kapanmasın.
   */
  private readonly yedek = new InMemoryCache();

  constructor(url: string, logger: Partial<Logger> = console) {
    this.logger = logger;
    this.client = createClient({
      url,
      socket: { reconnectStrategy: (retries: number) => Math.min(retries * 200, 5000) }
    }) as RedisClientType;

    this.client.on("error", (error: Error) => {
      if (this.available) this.logger.warn?.("Redis bağlantı hatası: {Reason}", { Reason: error.message });
      this.available = false;
    });
    this.client.on("ready", () => {
      this.available = true;
    });
  }

  /** Redis yoksa açılış beklemez; istemci arkada yeniden bağlanmayı sürdürür. */
  async connect(timeoutMs = 5000): Promise<void> {
    let sayac: NodeJS.Timeout | undefined;
    const baglanti = this.client.connect();
    baglanti.catch(() => {});
    try {
      await Promise.race([
        baglanti,
        new Promise((_, reddet) => {
          sayac = setTimeout(() => reddet(new Error("bağlantı zaman aşımı")), timeoutMs);
        })
      ]);
      this.available = true;
    } finally {
      clearTimeout(sayac);
    }
  }

  async close(): Promise<void> {
    if (!this.client.isOpen) return;
    // Bağlı değilken quit yanıt beklerken asılı kalır.
    if (this.client.isReady) await this.client.quit();
    else this.client.destroy();
  }

  async get<T = any>(key: string): Promise<T | null> {
    if (!this.available) return null;
    try {
      const value = await this.client.get(key);
      return value === null ? null : (JSON.parse(value) as T);
    } catch {
      return null;
    }
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    if (!this.available) return;
    try {
      await this.client.set(key, JSON.stringify(value), { EX: Math.max(1, Math.floor(ttlSeconds)) });
    } catch {
      /* önbellek yazılamazsa işlem yine de sürer */
    }
  }

  async delete(key: string): Promise<void> {
    await this.yedek.delete(key);
    if (!this.available) return;
    try {
      await this.client.del(key);
    } catch {
      /* yok say */
    }
  }

  /** GETDEL: okuma ve silme Redis tarafında tek komut; iki istek aynı değeri alamaz. */
  async take<T = any>(key: string): Promise<T | null> {
    if (!this.available) return null;
    try {
      const value = await this.client.getDel(key);
      return value === null ? null : (JSON.parse(value) as T);
    } catch {
      return null;
    }
  }

  async increment(key: string, ttlSeconds: number): Promise<number> {
    if (!this.available) return this.yedek.increment(key, ttlSeconds);
    try {
      const [sayi] = await this.client.multi().incr(key).expire(key, ttlSeconds).exec();
      return Number(sayi);
    } catch {
      return this.yedek.increment(key, ttlSeconds);
    }
  }

  async add(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
    if (!this.available) return this.yedek.add(key, value, ttlSeconds);
    try {
      const yazildi = await this.client.set(key, JSON.stringify(value), {
        EX: Math.max(1, Math.floor(ttlSeconds)),
        NX: true
      });
      return yazildi !== null;
    } catch {
      return this.yedek.add(key, value, ttlSeconds);
    }
  }

  /** SCAN ile ilerler; KEYS kullanılmaz çünkü büyük veride sunucuyu kilitler. */
  async deleteByPrefix(prefix: string): Promise<void> {
    if (!this.available) return;
    try {
      for await (const keys of this.client.scanIterator({ MATCH: `${prefix}*`, COUNT: 200 })) {
        const batch = Array.isArray(keys) ? keys : [keys];
        if (batch.length) await this.client.del(batch);
      }
    } catch {
      /* yok say */
    }
  }
}

interface CacheEntry {
  readonly value: unknown;
  readonly expiresAt: number;
}

/** Testler ve Redis'siz çalışma için bellek içi karşılık. */
export class InMemoryCache implements Cache {
  private readonly store = new Map<string, CacheEntry>();

  async get<T = any>(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return structuredClone(entry.value) as T;
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    this.store.set(key, { value: structuredClone(value), expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async take<T = any>(key: string): Promise<T | null> {
    const value = await this.get<T>(key);
    this.store.delete(key);
    return value;
  }

  async increment(key: string, ttlSeconds: number): Promise<number> {
    const entry = this.store.get(key);
    const onceki = entry && entry.expiresAt > Date.now() ? (entry.value as number) : 0;
    this.store.set(key, { value: onceki + 1, expiresAt: Date.now() + ttlSeconds * 1000 });
    return onceki + 1;
  }

  async add(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
    const entry = this.store.get(key);
    if (entry && entry.expiresAt > Date.now()) return false;
    this.store.set(key, { value: structuredClone(value), expiresAt: Date.now() + ttlSeconds * 1000 });
    return true;
  }

  async deleteByPrefix(prefix: string): Promise<void> {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }

  async close(): Promise<void> {}
}

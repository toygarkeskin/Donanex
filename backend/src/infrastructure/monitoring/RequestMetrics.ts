"use strict";

import os from "node:os";
import type { RequestMetricsPort, Row } from "../../application/shared/contracts";

/**
 * Süreç içi istek ölçümü: son 15 dakika, dakikalık kovalar.
 *
 * Her uç için (yöntem + rota deseni; gerçek kimlikler değil) istek sayısı,
 * 4xx/5xx sayısı ve süre örnekleri tutulur. Bellekte durur ve süreç
 * yeniden başlayınca sıfırlanır; birden çok API kopyası varsa her kopya kendi
 * sayılarını verir (yanıtta kopyanın adı yazar). Kalıcı ve birleşik metrik için
 * Seq'teki erişim günlüğü (her isteğin süresi) duruyor.
 */
const PENCERE_DK = 15;
const KOVA_ORNEK = 300;

interface Kova {
  readonly dakika: number;
  sayi: number;
  istemciHatasi: number;
  sunucuHatasi: number;
  sureler: number[];
}

export class RequestMetrics implements RequestMetricsPort {
  private readonly uclar = new Map<string, Kova[]>();
  private readonly baslangic = Date.now();

  record(key: string, status: number, durationMs: number, now = Date.now()): void {
    const dakika = Math.floor(now / 60000);
    let kovalar = this.uclar.get(key);
    if (!kovalar) {
      kovalar = [];
      this.uclar.set(key, kovalar);
    }
    let kova = kovalar[kovalar.length - 1];
    if (!kova || kova.dakika !== dakika) {
      kova = { dakika, sayi: 0, istemciHatasi: 0, sunucuHatasi: 0, sureler: [] };
      kovalar.push(kova);
      // Pencere dışındakiler atılır.
      while (kovalar.length && kovalar[0].dakika <= dakika - PENCERE_DK) kovalar.shift();
    }
    kova.sayi += 1;
    if (status >= 500) kova.sunucuHatasi += 1;
    else if (status >= 400) kova.istemciHatasi += 1;
    // Sabit boyutlu örnek: çok yoğun uçta bellek büyümesin (rezervuar örnekleme).
    if (kova.sureler.length < KOVA_ORNEK) kova.sureler.push(durationMs);
    else {
      const i = Math.floor(Math.random() * kova.sayi);
      if (i < KOVA_ORNEK) kova.sureler[i] = durationMs;
    }
  }

  snapshot(now = Date.now()): Row {
    const sinir = Math.floor(now / 60000) - PENCERE_DK;
    const yuzdelik = (sirali: number[], p: number) =>
      sirali.length ? sirali[Math.min(sirali.length - 1, Math.ceil((p / 100) * sirali.length) - 1)] : 0;
    const uclar: Row[] = [];
    let toplam = 0;
    let toplamHata = 0;
    for (const [key, kovalar] of this.uclar) {
      const gecerli = kovalar.filter((k) => k.dakika > sinir);
      const sayi = gecerli.reduce((t, k) => t + k.sayi, 0);
      if (!sayi) continue;
      const sureler = gecerli.flatMap((k) => k.sureler).sort((a, b) => a - b);
      const sunucu = gecerli.reduce((t, k) => t + k.sunucuHatasi, 0);
      toplam += sayi;
      toplamHata += sunucu;
      uclar.push({
        route: key,
        count: sayi,
        clientErrors: gecerli.reduce((t, k) => t + k.istemciHatasi, 0),
        serverErrors: sunucu,
        p50: Math.round(yuzdelik(sureler, 50)),
        p95: Math.round(yuzdelik(sureler, 95)),
        max: Math.round(sureler[sureler.length - 1] ?? 0)
      });
    }
    uclar.sort((a, b) => b.p95 - a.p95 || b.count - a.count);
    const bellek = process.memoryUsage();
    return {
      instance: os.hostname(),
      windowMinutes: PENCERE_DK,
      uptimeSeconds: Math.round((now - this.baslangic) / 1000),
      memoryMb: Math.round(bellek.rss / 1024 / 1024),
      totalRequests: toplam,
      serverErrors: toplamHata,
      routes: uclar.slice(0, 30)
    };
  }
}

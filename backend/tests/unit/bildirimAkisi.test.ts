"use strict";

/**
 * Canlı bildirim dağıtıcısı (SSE).
 *
 * Entegrasyon testinde Redis aboneliği yok (uç 503 döner); dağıtıcının
 * kendisi burada sahte kanal ve sahte yanıtla sınanıyor:
 *   - bildirim yalnızca o anahtarı dinleyen bağlantıya gider,
 *   - Redis'e süreç başına TEK abonelik kurulur, kurulamazsa sonra yeniden denenir,
 *   - bağlantı kapanınca dinleyici ve nabız temizlenir.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { Response } from "express";

import { bildirimDagitici } from "../../src/presentation/http/support/bildirimAkisi";
import type { Row } from "../../src/application/shared/contracts";

type Isleyici = (bildirim: { key: string; item: Row }) => void;

function sahteKanal({ hazir = true, hata = false } = {}) {
  const kanal = {
    available: hazir,
    dinleme: 0,
    isleyici: null as Isleyici | null,
    async listen(isleyici: Isleyici) {
      kanal.dinleme += 1;
      if (hata) throw new Error("redis yok");
      kanal.isleyici = isleyici;
    }
  };
  return kanal;
}

function sahteYanit({ yazmaHatasi = false } = {}) {
  const olaylar = new EventEmitter();
  const yanit = {
    basliklar: {} as Record<string, string>,
    yazilan: [] as string[],
    setHeader(ad: string, deger: string) {
      yanit.basliklar[ad] = deger;
    },
    flushHeaders() {},
    write(veri: string) {
      if (yazmaHatasi) throw new Error("bağlantı kapalı");
      yanit.yazilan.push(veri);
      return true;
    },
    on(ad: string, fn: () => void) {
      olaylar.on(ad, fn);
      return yanit;
    },
    kapat: () => olaylar.emit("close"),
    hata: () => olaylar.emit("error")
  };
  return yanit;
}
const res = (y: ReturnType<typeof sahteYanit>) => y as unknown as Response;
const olaylari = (y: ReturnType<typeof sahteYanit>) => y.yazilan.filter((s) => s.startsWith("event:"));

test("bağlantı SSE başlıklarıyla açılır, nginx tamponu kapatılır ve ilk satır yorum olarak gelir", async () => {
  const d = bildirimDagitici(sahteKanal());
  const y = sahteYanit();
  d.bagla(res(y), new Set(["user:u1"]));
  assert.equal(y.basliklar["Content-Type"], "text/event-stream; charset=utf-8");
  assert.equal(y.basliklar["Cache-Control"], "no-cache, no-transform");
  assert.equal(y.basliklar["X-Accel-Buffering"], "no");
  assert.deepEqual(y.yazilan, [": baglandi\n\n"]);
  assert.equal(d.count, 1);
  y.kapat();
});

test("bildirim yalnızca o anahtarı dinleyen bağlantıya, anahtarıyla birlikte gider", async () => {
  const kanal = sahteKanal();
  const d = bildirimDagitici(kanal);
  await d.aboneOl();
  const musteri = sahteYanit();
  const yonetici = sahteYanit();
  d.bagla(res(musteri), new Set(["user:u1"]));
  d.bagla(res(yonetici), new Set(["user:u2", "store:m1", "admin:"]));

  kanal.isleyici!({ key: "user:u1", item: { id: "b1" } });
  kanal.isleyici!({ key: "store:m1", item: { id: "b2" } });
  kanal.isleyici!({ key: "store:m9", item: { id: "b3" } });

  assert.deepEqual(olaylari(musteri), [`event: bildirim\ndata: ${JSON.stringify({ key: "user:u1", item: { id: "b1" } })}\n\n`]);
  assert.equal(olaylari(yonetici).length, 1, "başka mağazanın bildirimi kimseye gitmez");
  assert.ok(olaylari(yonetici)[0].includes('"key":"store:m1"'), "istemci sayacı anahtardan seçer");
  musteri.kapat();
  yonetici.kapat();
});

test("Redis'e süreç başına tek abonelik kurulur", async () => {
  const kanal = sahteKanal();
  const d = bildirimDagitici(kanal);
  await Promise.all([d.aboneOl(), d.aboneOl(), d.aboneOl()]);
  await d.aboneOl();
  assert.equal(kanal.dinleme, 1);
});

test("abonelik kurulamazsa hata döner ve bir sonraki bağlantıda yeniden denenir", async () => {
  const kanal = sahteKanal({ hata: true });
  const d = bildirimDagitici(kanal);
  await assert.rejects(d.aboneOl(), /redis yok/);
  await assert.rejects(d.aboneOl(), /redis yok/);
  assert.equal(kanal.dinleme, 2, "başarısız abonelik önbellekte tutulmaz");
});

test("kanal yoksa kullanılamaz görünür ve abonelik reddedilir", async () => {
  const d = bildirimDagitici(null);
  assert.equal(d.available, false);
  await assert.rejects(d.aboneOl(), /Bildirim kanalı yok/);
  assert.equal(bildirimDagitici(sahteKanal({ hazir: false })).available, false);
  assert.equal(bildirimDagitici(sahteKanal()).available, true);
});

test("nabız hattı canlı tutar; bağlantı kapanınca ya da hata verince dinleyici ve nabız temizlenir", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const kanal = sahteKanal();
  const d = bildirimDagitici(kanal);
  await d.aboneOl();
  const a = sahteYanit();
  const b = sahteYanit();
  d.bagla(res(a), new Set(["user:u1"]), { nabizMs: 1000 });
  d.bagla(res(b), new Set(["user:u1"]), { nabizMs: 1000 });
  t.mock.timers.tick(2000);
  assert.equal(a.yazilan.filter((s) => s === ": nabiz\n\n").length, 2);

  a.kapat();
  b.hata();
  assert.equal(d.count, 0);
  t.mock.timers.tick(5000);
  assert.equal(a.yazilan.filter((s) => s === ": nabiz\n\n").length, 2, "kapanan bağlantıya nabız yazılmaz");
  kanal.isleyici!({ key: "user:u1", item: { id: "x" } });
  assert.equal(olaylari(a).length, 0, "kapanan bağlantıya bildirim yazılmaz");
});

test("kopmuş bağlantıya yazma hatası dağıtımı durdurmaz", async () => {
  const kanal = sahteKanal();
  const d = bildirimDagitici(kanal);
  await d.aboneOl();
  const kopuk = sahteYanit({ yazmaHatasi: true });
  const saglam = sahteYanit();
  assert.doesNotThrow(() => d.bagla(res(kopuk), new Set(["admin:"])));
  d.bagla(res(saglam), new Set(["admin:"]));
  assert.doesNotThrow(() => kanal.isleyici!({ key: "admin:", item: { id: "y" } }));
  assert.equal(olaylari(saglam).length, 1);
  kopuk.kapat();
  saglam.kapat();
});

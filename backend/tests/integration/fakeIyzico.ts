"use strict";

/**
 * Sahte iyzico sunucusu (yalnızca testte). Gerçek ödeme ya da ağ yok.
 *
 * Belgede yazan kurallara SIKI uyar; böylece adaptörün yanlışı burada
 * yakalanır:
 *  - Authorization: IYZWSv2 base64("apiKey:..&randomKey:..&signature:..")
 *    ve signature = HEX(HMACSHA256(secretKey, randomKey + path + gövde));
 *  - sepet kalemlerinin toplamı "price" alanına eşit olmalı;
 *  - zorunlu alanlar: price, paidPrice, currency, callbackUrl, buyer,
 *    shippingAddress, billingAddress, basketItems;
 *  - pazaryeri: alt üye işyeri kaydında türe göre zorunlu alanlar; sepette
 *    subMerchantKey varsa her kalemde olmalı, kayıtlı olmalı ve
 *    0 < subMerchantPrice <= price; kalem onayı yalnızca bilinen işleme.
 *
 * Test, token başına sonucu ayarlar: başarılı, başarısız, inceleme, tutar
 * uyuşmazlığı.
 */
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Row } from "../../src/application/shared/contracts";

export const FAKE_API_KEY = "sandbox-test-api-key";
export const FAKE_SECRET_KEY = "sandbox-test-secret-key";

type Sonuc = "success" | "failure" | "review" | "wrong_amount" | "fraud_reject" | "outage" | "ara_adim";

const kurus = (v: unknown) => Math.round(Number(v) * 100);

export async function startFakeIyzico() {
  const oturumlar = new Map<string, { istek: Row; sonuc: Sonuc; paymentId: string }>();
  const istekler: { path: string; body: Row }[] = [];
  let yetkisiz = 0;
  /** İşlem numarası → ödenen kuruş; iade bunu aşamaz (gerçek sağlayıcı kuralı). */
  const islemler = new Map<string, number>();
  const iadeEdilen = new Map<string, number>();
  const iadeler: { paymentTransactionId: string; price: string }[] = [];
  let iadeReddet = false;
  let iadeYanitiKayip = false;
  /** Pazaryeri: kayıtlı alt üye işyerleri ve onaylanan işlemler. */
  const altUyeler = new Map<string, Row>();
  const onaylar: string[] = [];
  let onayReddet = false;

  const server = http.createServer((req, res) => {
    let ham = "";
    req.on("data", (c) => (ham += c));
    req.on("end", () => {
      const yaz = (kod: number, veri: Row) => {
        res.writeHead(kod, { "Content-Type": "application/json" });
        res.end(JSON.stringify(veri));
      };
      const path = req.url ?? "";

      // İmza denetimi (belgedeki formül).
      const auth = String(req.headers.authorization ?? "");
      const m = auth.match(/^IYZWSv2 (.+)$/);
      const acik = m ? Buffer.from(m[1], "base64").toString("utf8") : "";
      const parca = Object.fromEntries(acik.split("&").map((p) => [p.slice(0, p.indexOf(":")), p.slice(p.indexOf(":") + 1)]));
      const beklenen = crypto.createHmac("sha256", FAKE_SECRET_KEY).update(`${parca.randomKey}${path}${ham}`).digest("hex");
      if (parca.apiKey !== FAKE_API_KEY || parca.signature !== beklenen) {
        yetkisiz++;
        return yaz(200, { status: "failure", errorCode: "1001", errorMessage: "api bilgileri bulunamadı" });
      }

      const body = JSON.parse(ham || "{}") as Row;
      istekler.push({ path, body });

      if (path === "/payment/iyzipos/checkoutform/initialize/auth/ecom") {
        for (const alan of ["price", "paidPrice", "currency", "callbackUrl", "buyer", "shippingAddress", "billingAddress", "basketItems"]) {
          if (body[alan] === undefined) return yaz(200, { status: "failure", errorMessage: `${alan} zorunlu` });
        }
        const toplam = (body.basketItems as Row[]).reduce((t, k) => t + kurus(k.price), 0);
        if (toplam !== kurus(body.price)) {
          return yaz(200, { status: "failure", errorMessage: "Sepet tutarı ile ürünlerin toplamı eşit olmalı" });
        }
        if ((body.basketItems as Row[]).some((k) => kurus(k.price) <= 0)) {
          return yaz(200, { status: "failure", errorMessage: "Sepet kalemi tutarı 0 olamaz" });
        }
        const kalemler = body.basketItems as Row[];
        const bolunmus = kalemler.filter((k) => k.subMerchantKey !== undefined);
        if (bolunmus.length && bolunmus.length !== kalemler.length) {
          return yaz(200, { status: "failure", errorMessage: "Pazaryeri sepetinde her kalemde subMerchantKey olmalı" });
        }
        for (const k of bolunmus) {
          if (!altUyeler.has(String(k.subMerchantKey))) return yaz(200, { status: "failure", errorMessage: "subMerchantKey bulunamadı" });
          const pay = kurus(k.subMerchantPrice);
          if (!(pay > 0) || pay > kurus(k.price)) {
            return yaz(200, { status: "failure", errorMessage: "subMerchantPrice 0'dan büyük ve kalem tutarından küçük olmalı" });
          }
        }
        const token = crypto.randomBytes(18).toString("hex");
        // Gerçek sağlayıcıda ödeme numarası tekildir; her sahte sunucu da tekil üretir.
        oturumlar.set(token, { istek: body, sonuc: "success", paymentId: String(crypto.randomInt(100_000_000, 999_999_999)) });
        return yaz(200, {
          status: "success",
          conversationId: body.conversationId,
          token,
          paymentPageUrl: `http://sahte-iyzico.test/odeme/${token}`,
          checkoutFormContent: ""
        });
      }

      if (path === "/payment/iyzipos/checkoutform/auth/ecom/detail") {
        const o = oturumlar.get(String(body.token));
        if (!o) return yaz(200, { status: "failure", errorMessage: "token bulunamadı" });
        if (o.sonuc === "outage") {
          res.writeHead(502, { "Content-Type": "text/plain" });
          return res.end("Bad Gateway");
        }
        if (o.sonuc === "ara_adim") return yaz(200, { status: "success", paymentStatus: "INIT_THREEDS", token: body.token });
        if (o.sonuc === "failure") {
          return yaz(200, { status: "success", paymentStatus: "FAILURE", token: body.token, errorMessage: "Kart reddedildi" });
        }
        return yaz(200, {
          status: "success",
          paymentStatus: "SUCCESS",
          token: body.token,
          paymentId: o.paymentId,
          conversationId: o.istek.conversationId,
          basketId: o.istek.basketId,
          price: o.istek.price,
          paidPrice: o.sonuc === "wrong_amount" ? "1.00" : o.istek.paidPrice,
          currency: "TRY",
          fraudStatus: o.sonuc === "review" ? 0 : o.sonuc === "fraud_reject" ? -1 : 1,
          itemTransactions: (o.istek.basketItems as Row[]).map((k, i) => ({
            itemId: k.id,
            paymentTransactionId: islemNo(o.paymentId, i, k.price),
            price: k.price,
            paidPrice: k.price,
            transactionStatus: 2,
            ...(k.subMerchantKey ? { subMerchantKey: k.subMerchantKey, subMerchantPrice: k.subMerchantPrice } : {})
          }))
        });
      }

      if (path === "/payment/refund") {
        const tx = String(body.paymentTransactionId);
        if (!islemler.has(tx)) return yaz(200, { status: "failure", errorMessage: "işlem bulunamadı" });
        if (iadeReddet) return yaz(200, { status: "failure", errorMessage: "Banka iadeyi reddetti" });
        const yeni = (iadeEdilen.get(tx) ?? 0) + kurus(body.price);
        if (yeni > islemler.get(tx)!) return yaz(200, { status: "failure", errorMessage: "iade tutarı ödenen tutarı aşıyor" });
        iadeEdilen.set(tx, yeni);
        iadeler.push({ paymentTransactionId: tx, price: String(body.price) });
        if (iadeYanitiKayip) {
          res.writeHead(504, { "Content-Type": "text/html" });
          return res.end("<html>Gateway Timeout</html>");
        }
        return yaz(200, { status: "success", paymentTransactionId: tx, price: body.price, refundHostReference: `IADE-${iadeler.length}` });
      }

      if (path === "/onboarding/submerchant") {
        const ortak = ["subMerchantExternalId", "subMerchantType", "name", "email", "gsmNumber", "address", "iban"];
        const ture = {
          PERSONAL: ["contactName", "contactSurname", "identityNumber"],
          PRIVATE_COMPANY: ["taxOffice", "legalCompanyTitle"],
          LIMITED_OR_JOINT_STOCK_COMPANY: ["taxOffice", "legalCompanyTitle", "taxNumber"]
        } as Record<string, string[]>;
        const ek = ture[String(body.subMerchantType)];
        if (!ek) return yaz(200, { status: "failure", errorMessage: "subMerchantType geçersiz" });
        for (const alan of [...ortak, ...ek]) {
          if (!body[alan]) return yaz(200, { status: "failure", errorMessage: `${alan} zorunlu` });
        }
        if ([...altUyeler.values()].some((a) => a.subMerchantExternalId === body.subMerchantExternalId)) {
          return yaz(200, { status: "failure", errorMessage: "Bu subMerchantExternalId ile kayıt var" });
        }
        const anahtar = crypto.randomBytes(12).toString("base64url");
        altUyeler.set(anahtar, body);
        return yaz(200, { status: "success", conversationId: body.conversationId, subMerchantKey: anahtar });
      }

      if (path === "/payment/iyzipos/item/approve") {
        const tx = String(body.paymentTransactionId);
        if (!islemler.has(tx)) return yaz(200, { status: "failure", errorMessage: "işlem bulunamadı" });
        if (onayReddet) return yaz(200, { status: "failure", errorMessage: "Onay şu an yapılamıyor" });
        onaylar.push(tx);
        return yaz(200, { status: "success", paymentTransactionId: tx });
      }

      yaz(404, { status: "failure", errorMessage: "bilinmeyen uç" });
    });
  });

  function islemNo(paymentId: string, sira: number, fiyat: unknown) {
    const tx = `${paymentId}${String(sira).padStart(2, "0")}`;
    islemler.set(tx, kurus(fiyat));
    return tx;
  }

  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as AddressInfo).port;

  return {
    base: `http://127.0.0.1:${port}`,
    istekler,
    get yetkisiz() {
      return yetkisiz;
    },
    /** Son açılan ödeme oturumunun token'ı ve gönderilen istek. */
    son() {
      const [token, o] = [...oturumlar.entries()].at(-1)!;
      return { token, istek: o.istek, paymentId: o.paymentId };
    },
    iadeler,
    /** İşlem numarasına bugüne dek iade edilen kuruş. */
    iadeEdilen(tx: string) {
      return iadeEdilen.get(tx) ?? 0;
    },
    /** Sağlayıcı iadeyi yapar ama yanıtı bize ulaşmaz. */
    iadeYanitiKaybolsun(deger: boolean) {
      iadeYanitiKayip = deger;
    },
    iadeleriReddet(deger: boolean) {
      iadeReddet = deger;
    },
    altUyeler,
    onaylar,
    onaylariReddet(deger: boolean) {
      onayReddet = deger;
    },
    sonucAyarla(token: string, sonuc: Sonuc) {
      oturumlar.get(token)!.sonuc = sonuc;
    },
    /** Sağlayıcının webhook imzası (X-IYZ-SIGNATURE-V3, ödeme formu biçimi). */
    webhookImzasi(p: Row) {
      return crypto
        .createHmac("sha256", FAKE_SECRET_KEY)
        .update(`${FAKE_SECRET_KEY}${p.iyziEventType}${p.iyziPaymentId}${p.token}${p.paymentConversationId}${p.status}`)
        .digest("hex");
    },
    async stop() {
      await new Promise<void>((r) => server.close(() => r()));
    }
  };
}

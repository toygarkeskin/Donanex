"use strict";

import type { Pool } from "pg";
import { ALAN, type FieldCipher } from "../../security/FieldCipher";

/**
 * Şifreli alanları ETKİN anahtara taşır:
 *  - şifreleme öncesinden kalan düz değerler şifrelenir,
 *  - eski anahtar sürümüyle şifrelenmiş değerler yeni anahtarla yeniden yazılır.
 *
 * Açılışta çalışır; anahtar yenileme bu sayede "yeni anahtarı başa ekle,
 * yeniden başlat" kadar basittir. Satırlar 200'lük gruplarla işlenir ve her
 * güncelleme "değer hâlâ okuduğum gibiyse" koşuluyla yapılır (karşılaştır-yaz):
 * bu sırada uygulamanın yazdığı yeni değer ezilmez. Yeniden çalıştırılabilir.
 */
interface Sutun {
  readonly tablo: string;
  readonly sutun: string;
  readonly aad: string;
  readonly json?: boolean;
}

const SUTUNLAR: readonly Sutun[] = [
  { tablo: "users", sutun: "phone", aad: ALAN.USER_PHONE },
  { tablo: "user_addresses", sutun: "full_name", aad: ALAN.ADDRESS_FULL_NAME },
  { tablo: "user_addresses", sutun: "phone", aad: ALAN.ADDRESS_PHONE },
  { tablo: "user_addresses", sutun: "line", aad: ALAN.ADDRESS_LINE },
  { tablo: "user_addresses", sutun: "postal_code", aad: ALAN.ADDRESS_POSTAL },
  { tablo: "orders", sutun: "contact_phone", aad: ALAN.ORDER_PHONE },
  { tablo: "orders", sutun: "shipping_address", aad: ALAN.ORDER_ADDRESS, json: true },
  { tablo: "orders", sutun: "tracking_code_enc", aad: ALAN.ORDER_TRACKING_CODE },
  { tablo: "totp_credentials", sutun: "secret_enc", aad: ALAN.TOTP_SECRET }
];

/** Telefon kör indeksleri: boş ya da eski anahtarla hesaplanmış olanlar yeniden yazılır. */
const TELEFON_INDEKSLERI = [
  { tablo: "users", sutun: "phone", indeks: "phone_bidx", aad: ALAN.USER_PHONE },
  { tablo: "orders", sutun: "contact_phone", indeks: "contact_phone_bidx", aad: ALAN.ORDER_PHONE }
] as const;

const GRUP = 200;

export async function rekeyEncryptedFields(pool: Pool, cipher: FieldCipher): Promise<Record<string, number>> {
  const sonuc: Record<string, number> = {};
  const etkin = `enc:${cipher.activeVersion}:%`;

  for (const s of SUTUNLAR) {
    let toplam = 0;
    // Adlar sabit listeden geliyor (kullanıcı girdisi değil).
    const kosul = s.json
      ? `NOT (${s.sutun} ? 'enc' AND ${s.sutun}->>'enc' LIKE $1)`
      : `${s.sutun} IS NOT NULL AND ${s.sutun} <> '' AND ${s.sutun} NOT LIKE $1`;
    for (;;) {
      const { rows } = await pool.query(
        `SELECT id, ${s.sutun} AS deger FROM ${s.tablo} WHERE ${kosul} ORDER BY id LIMIT ${GRUP}`,
        [etkin]
      );
      if (!rows.length) break;
      let yazilan = 0;
      for (const r of rows) {
        const yeni = s.json
          ? JSON.stringify(cipher.encryptJson(cipher.decryptJson(r.deger, s.aad), s.aad))
          : cipher.encrypt(cipher.decrypt(r.deger, s.aad), s.aad);
        const eski = s.json ? JSON.stringify(r.deger) : r.deger;
        const guncelle = await pool.query(
          s.json
            ? `UPDATE ${s.tablo} SET ${s.sutun} = $1::jsonb WHERE id = $2 AND ${s.sutun} = $3::jsonb`
            : `UPDATE ${s.tablo} SET ${s.sutun} = $1 WHERE id = $2 AND ${s.sutun} = $3`,
          [yeni, r.id, eski]
        );
        yazilan += guncelle.rowCount ?? 0;
      }
      toplam += yazilan;
      // Hiçbiri yazılamadıysa (hepsi aynı anda değişti) sonsuz döngüye girme.
      if (yazilan === 0) break;
    }
    if (toplam) sonuc[`${s.tablo}.${s.sutun}`] = toplam;
  }
  for (const t of TELEFON_INDEKSLERI) {
    let toplam = 0;
    for (;;) {
      const { rows } = await pool.query(
        `SELECT id, ${t.sutun} AS deger FROM ${t.tablo}
         WHERE ${t.sutun} IS NOT NULL AND ${t.sutun} <> '' AND (${t.indeks} IS NULL OR ${t.indeks} NOT LIKE $1)
         ORDER BY id LIMIT ${GRUP}`,
        [`${cipher.activeVersion}:%`]
      );
      if (!rows.length) break;
      let yazilan = 0;
      for (const r of rows) {
        const guncelle = await pool.query(`UPDATE ${t.tablo} SET ${t.indeks} = $1 WHERE id = $2 AND ${t.sutun} = $3`, [
          cipher.phoneIndex(cipher.decrypt(r.deger, t.aad), t.aad),
          r.id,
          r.deger
        ]);
        yazilan += guncelle.rowCount ?? 0;
      }
      toplam += yazilan;
      if (yazilan === 0) break;
    }
    if (toplam) sonuc[`${t.tablo}.${t.indeks}`] = toplam;
  }
  return sonuc;
}

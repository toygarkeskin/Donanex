"use strict";

import { ValidationError } from "../shared/errors";
import { requireEmail, requireText } from "../shared/guards";

/**
 * Pazaryeri alt üye işyeri (iyzico): mağazanın ödeme hesabı. Bu bilgiler
 * DOĞRULANIR ve yalnızca ödeme sağlayıcısına gönderilir; Donanex'te IBAN,
 * kimlik ve vergi numarası saklanmaz (yalnızca IBAN'ın son 4 hanesi, ekranda
 * hangi hesabın kayıtlı olduğunu göstermek için).
 */
export const SubMerchantType = {
  PERSONAL: "PERSONAL",
  PRIVATE_COMPANY: "PRIVATE_COMPANY",
  LIMITED_OR_JOINT_STOCK_COMPANY: "LIMITED_OR_JOINT_STOCK_COMPANY"
} as const;
export type SubMerchantTypeKind = (typeof SubMerchantType)[keyof typeof SubMerchantType];

export interface SubMerchantInput {
  readonly subMerchantType: SubMerchantTypeKind;
  readonly email: string;
  readonly gsmNumber: string;
  readonly address: string;
  readonly iban: string;
  readonly contactName: string | null;
  readonly contactSurname: string | null;
  readonly identityNumber: string | null;
  readonly taxOffice: string | null;
  readonly taxNumber: string | null;
  readonly legalCompanyTitle: string | null;
}

/** TR IBAN: 26 karakter, ISO 13616 mod-97 kontrolü. */
export function normalizeIban(raw: unknown): string {
  const iban = String(raw ?? "").replace(/\s+/g, "").toUpperCase();
  if (!/^TR\d{24}$/.test(iban)) throw new ValidationError("IBAN TR ile başlayan 26 karakter olmalı.");
  const yeniden = iban.slice(4) + iban.slice(0, 4);
  const sayisal = yeniden.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let kalan = 0;
  for (const rakam of sayisal) kalan = (kalan * 10 + Number(rakam)) % 97;
  if (kalan !== 1) throw new ValidationError("IBAN geçersiz (kontrol hanesi tutmuyor).");
  return iban;
}

/** TC kimlik numarası: 11 hane, ilk hane 0 değil, iki kontrol hanesi. */
export function validTckn(raw: unknown): string {
  const t = String(raw ?? "").replace(/\s+/g, "");
  if (!/^[1-9]\d{10}$/.test(t)) throw new ValidationError("TC kimlik numarası 11 haneli olmalı.");
  const d = t.split("").map(Number);
  const tek = d[0] + d[2] + d[4] + d[6] + d[8];
  const cift = d[1] + d[3] + d[5] + d[7];
  const on = (((tek * 7 - cift) % 10) + 10) % 10;
  const onBir = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  if (d[9] !== on || d[10] !== onBir) throw new ValidationError("TC kimlik numarası geçersiz.");
  return t;
}

function gsm(raw: unknown): string {
  const rakam = String(raw ?? "").replace(/\D/g, "");
  if (/^905\d{9}$/.test(rakam)) return `+${rakam}`;
  if (/^05\d{9}$/.test(rakam)) return `+9${rakam}`;
  if (/^5\d{9}$/.test(rakam)) return `+90${rakam}`;
  throw new ValidationError("Cep telefonu 05xx xxx xx xx biçiminde olmalı.");
}

export function validateSubMerchant(data: Record<string, unknown> | null | undefined): SubMerchantInput {
  const d = data ?? {};
  const tur = d.subMerchantType;
  if (!Object.values(SubMerchantType).includes(tur as SubMerchantTypeKind)) {
    throw new ValidationError("İşletme türü seçin: şahıs, şahıs şirketi ya da limited/anonim şirket.");
  }
  const ortak = {
    subMerchantType: tur as SubMerchantTypeKind,
    email: requireEmail(d.email),
    gsmNumber: gsm(d.gsmNumber),
    address: requireText(d.address, "Adres", 300),
    iban: normalizeIban(d.iban)
  };
  if (tur === SubMerchantType.PERSONAL) {
    return Object.freeze({
      ...ortak,
      contactName: requireText(d.contactName, "Ad", 100),
      contactSurname: requireText(d.contactSurname, "Soyad", 100),
      identityNumber: validTckn(d.identityNumber),
      taxOffice: null,
      taxNumber: null,
      legalCompanyTitle: null
    });
  }
  const vergiNo = String(d.taxNumber ?? "").replace(/\s+/g, "");
  if (tur === SubMerchantType.LIMITED_OR_JOINT_STOCK_COMPANY && !/^\d{10}$/.test(vergiNo)) {
    throw new ValidationError("Şirket vergi numarası 10 haneli olmalı.");
  }
  if (tur === SubMerchantType.PRIVATE_COMPANY && vergiNo && !/^\d{10}$/.test(vergiNo)) {
    throw new ValidationError("Vergi numarası 10 haneli olmalı.");
  }
  return Object.freeze({
    ...ortak,
    contactName: null,
    contactSurname: null,
    // Şahıs şirketinde vergi numarası yerine sahibin TCKN'si kullanılabilir.
    identityNumber: tur === SubMerchantType.PRIVATE_COMPANY && d.identityNumber ? validTckn(d.identityNumber) : null,
    taxOffice: requireText(d.taxOffice, "Vergi dairesi", 100),
    taxNumber: vergiNo || null,
    legalCompanyTitle: requireText(d.legalCompanyTitle, "Ticari unvan", 200)
  });
}

/** Ekranda gösterilecek: yalnızca son 4 hane. */
export const ibanLast4 = (iban: string): string => iban.slice(-4);

/**
 * Kalemin mağaza payı: kalem tutarı − komisyon (yarım kuruş yukarı yuvarlanan
 * komisyon, mutabakat raporuyla aynı kural).
 */
export const subMerchantShareCents = (priceCents: number, commissionBps: number): number =>
  priceCents - Math.round((priceCents * commissionBps) / 10000);

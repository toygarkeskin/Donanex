"use strict";

/**
 * Sistem hata kaydı kuralları.
 *
 * Hata mesajları kayda girmeden önce MASKELENİR: e-posta adresi, uzun sayılar
 * (telefon, kart, sipariş numarası parçası) ve uzun onaltılık dizgiler
 * (jeton, belirteç) yıldızlanır. Yol sorgu dizesi ve "#" kısmı olmadan,
 * kimlikler yer tutucuyla tutulur: aynı hata farklı siparişlerde tek grup olur.
 */
export const ErrorSource = { API: "api", WEB: "web", WORKER: "worker" } as const;
export type ErrorSourceKind = (typeof ErrorSource)[keyof typeof ErrorSource];

const EPOSTA = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const ONALTILIK = /\b[a-f0-9]{24,}\b/gi;
const UZUN_SAYI = /\d[\d\s-]{6,}\d/g;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function maskSensitive(metin: string): string {
  return metin
    .replace(EPOSTA, "[e-posta]")
    .replace(UUID, "[kimlik]")
    .replace(ONALTILIK, "[belirteç]")
    .replace(UZUN_SAYI, "[sayı]");
}

/** Yolu gruplanabilir hâle getirir: sorgu/# atılır, kimlik ve numaralar yer tutucu olur. */
export function normalizeErrorPath(girdi: unknown): string | null {
  if (typeof girdi !== "string" || !girdi) return null;
  let yol = girdi;
  try {
    // Tam adres geldiyse yalnızca yol kısmı.
    if (/^https?:\/\//i.test(yol)) yol = new URL(yol).pathname;
  } catch {
    return null;
  }
  yol = yol.split(/[?#]/)[0];
  yol = yol
    .replace(UUID, ":id")
    .replace(/\b(PZ|IA|GT|DT)-\d{4}-\d{6}\b/gi, ":no")
    .replace(/\/\d+(?=\/|$)/g, "/:n");
  return maskSensitive(yol).slice(0, 300);
}

export interface SanitizedErrorReport {
  readonly source: ErrorSourceKind;
  readonly message: string;
  readonly path: string | null;
  readonly status: number | null;
}

export function sanitizeErrorReport(input: { source?: unknown; message?: unknown; path?: unknown; status?: unknown }): SanitizedErrorReport | null {
  const source = input.source as ErrorSourceKind;
  if (!(Object.values(ErrorSource) as string[]).includes(source)) return null;
  const ham = typeof input.message === "string" ? input.message.trim() : "";
  if (!ham) return null;
  const status = Number.isInteger(input.status) && (input.status as number) >= 100 && (input.status as number) < 600 ? (input.status as number) : null;
  return {
    source,
    message: maskSensitive(ham.replace(/\s+/g, " ")).slice(0, 500),
    path: normalizeErrorPath(input.path),
    status
  };
}

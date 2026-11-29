"use strict";

import { ValidationError } from "../shared/errors";

export const MAX_REPORT_DAYS = 366;
export const DEFAULT_REPORT_DAYS = 30;
const GUN_MS = 86_400_000;
const TARIH = /^\d{4}-\d{2}-\d{2}$/;

/** İstanbul'da bugünün tarihi (UTC+3, yaz saati yok). */
export const istanbulToday = (now: Date): string => new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10);

function tarih(value: unknown, alan: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  const s = String(value);
  if (!TARIH.test(s) || Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()) || new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) !== s) {
    throw new ValidationError(`${alan} geçersiz (YYYY-AA-GG).`);
  }
  return s;
}

/**
 * Rapor aralığı. Varsayılan: bugün dahil son 30 gün. En fazla 366 gün;
 * başlangıç bitişten sonra olamaz.
 */
export function reportRange(input: { from?: unknown; to?: unknown }, now: Date): { from: string; to: string } {
  const to = tarih(input.to, "Bitiş tarihi") ?? istanbulToday(now);
  const varsayilan = new Date(new Date(`${to}T00:00:00Z`).getTime() - (DEFAULT_REPORT_DAYS - 1) * GUN_MS).toISOString().slice(0, 10);
  const from = tarih(input.from, "Başlangıç tarihi") ?? varsayilan;
  if (from > to) throw new ValidationError("Başlangıç tarihi bitişten sonra olamaz.");
  const gun = (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / GUN_MS + 1;
  if (gun > MAX_REPORT_DAYS) throw new ValidationError(`Rapor aralığı en fazla ${MAX_REPORT_DAYS} gün olabilir.`);
  return { from, to };
}

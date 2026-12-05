"use strict";

import { ValidationError } from "../../domain/shared/errors";
import { isUuid } from "../../domain/shared/guards";
import { assertCan, type UseCaseContext } from "../shared/authorize";

/**
 * Medya kapsamı: storeId null → PLATFORM, dolu → o mağaza.
 *
 * Yetki ham istekten değil BU noktadan geçer: platform kapsamı için izin
 * mağaza bağlamsız sorulur (yalnızca global rol karşılar; mağaza sahibinin
 * izni platform kapsamını açmaz), mağaza kapsamı için mağaza numarasıyla.
 */
export type MediaPermission = "media:read" | "media:upload" | "media:update" | "media:archive";

export function normalizeScope(storeId: unknown): string | null {
  if (storeId === null || storeId === undefined) return null;
  if (!isUuid(storeId)) throw new ValidationError("Mağaza numarası geçersiz.");
  return storeId;
}

export function assertMediaCan(context: UseCaseContext, permission: MediaPermission, storeId: string | null) {
  return assertCan(context, permission, storeId ? { storeId } : {});
}

export function actorOf(context: UseCaseContext): string {
  const id = context.actorId;
  if (typeof id !== "string" || !id) throw new ValidationError("İşlemi yapan kullanıcı bilinmiyor.");
  return id;
}

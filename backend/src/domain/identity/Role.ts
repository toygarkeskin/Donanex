"use strict";

import { ALL_PERMISSIONS, type PermissionCode } from "./Permission";

/**
 * Sistemle birlikte gelen roller. Bunlar silinemez; yeni rol eklenebilir.
 *
 *  SYSTEM_ADMIN  — her şeye yetkili, sistem genelinde
 *  STORE_OWNER   — kendi mağazasının sahibi; yalnızca kendi mağazasında yetkili
 *  STORE_STAFF   — mağaza çalışanı; ürün ve sipariş işler, mağazayı değiştiremez
 *  CONTENT_EDITOR — vitrin içeriği hazırlar (taslak); banner'ı yayına alamaz
 *  CUSTOMER      — alışveriş yapan kullanıcı; yönetim izni yoktur
 */
export const RoleCodes = {
  SYSTEM_ADMIN: "SYSTEM_ADMIN",
  STORE_OWNER: "STORE_OWNER",
  STORE_STAFF: "STORE_STAFF",
  CONTENT_EDITOR: "CONTENT_EDITOR",
  CUSTOMER: "CUSTOMER"
} as const;

export type RoleCode = (typeof RoleCodes)[keyof typeof RoleCodes];

/** Rolün nerede geçerli olabileceği. */
export type RoleScope = "global" | "store";

export interface SystemRole {
  readonly code: RoleCode;
  readonly name: string;
  readonly description: string;
  readonly scope: RoleScope;
  /*
   * PermissionCode dizisi: kataloğa eklenmemiş bir izin kodu yazılırsa
   * derleme hata verir. Önceden yazım hatası sessizce "izin yok" oluyordu.
   */
  readonly permissions: readonly PermissionCode[];
}

export const SYSTEM_ROLES: readonly SystemRole[] = Object.freeze([
  {
    code: RoleCodes.SYSTEM_ADMIN,
    name: "Sistem Yöneticisi",
    description: "Tüm sistemde sınırsız yetki.",
    scope: "global",
    permissions: ALL_PERMISSIONS
  },
  {
    code: RoleCodes.STORE_OWNER,
    name: "Mağaza Sahibi",
    description: "Kendi mağazasının ürünlerini, siparişlerini ve çalışanlarını yönetir.",
    scope: "store",
    permissions: [
      "catalog:product:read",
      "catalog:product:write",
      "catalog:product:delete",
      "store:read",
      "store:write",
      "store:member:manage",
      "media:read",
      "media:upload",
      "media:update",
      "media:archive",
      "order:read",
      "order:fulfil",
      "order:refund",
      "support:read",
      "support:respond",
      "review:read",
      "review:reply",
      "notification:read"
    ]
  },
  {
    code: RoleCodes.STORE_STAFF,
    name: "Mağaza Çalışanı",
    description: "Mağazanın ürünlerini ve siparişlerini işler; mağaza ayarlarına dokunamaz.",
    scope: "store",
    permissions: [
      "catalog:product:read",
      "catalog:product:write",
      "store:read",
      "media:read",
      "media:upload",
      "order:read",
      "order:fulfil",
      "support:read",
      "support:respond",
      "review:read",
      "review:reply",
      "notification:read"
    ]
  },
  {
    code: RoleCodes.CONTENT_EDITOR,
    name: "İçerik Editörü",
    description: "Marka, banner, sayfa ve görsel hazırlar; banner'ı yayına alamaz (content:publish ayrıdır).",
    scope: "global",
    permissions: ["content:manage", "media:read", "media:upload", "media:update"]
  },
  {
    code: RoleCodes.CUSTOMER,
    name: "Müşteri",
    description: "Alışveriş yapar; kendi siparişlerini ve bilgilerini görür.",
    scope: "global",
    permissions: []
  }
]);

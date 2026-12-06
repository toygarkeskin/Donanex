"use strict";

import test from "node:test";
import assert from "node:assert/strict";

import {
  ReviewStatus,
  MODERATION_REASONS,
  canTransition,
  assertTransition,
  decideModeration,
  decideReport,
  isPubliclyVisible,
  parseReason,
  createReplyBody
} from "../../src/domain/feedback/ReviewModeration";
import { ValidationError, ConflictError } from "../../src/domain/shared/errors";
import { PERMISSIONS, ALL_PERMISSIONS } from "../../src/domain/identity/Permission";
import { SYSTEM_ROLES } from "../../src/domain/identity/Role";

const ALL = Object.values(ReviewStatus);

test("geçiş tablosu: izin verilenler ve verilmeyenler", () => {
  const ok: Array<[string, string]> = [
    ["pending", "published"], ["pending", "rejected"],
    ["published", "hidden"], ["published", "rejected"], ["published", "reported"],
    ["reported", "published"], ["reported", "hidden"], ["reported", "rejected"],
    ["hidden", "published"]
  ];
  for (const from of ALL) {
    for (const to of ALL) {
      const beklenen = ok.some(([f, t]) => f === from && t === to);
      assert.equal(canTransition(from, to), beklenen, `${from} -> ${to}`);
    }
  }
  assert.throws(() => assertTransition("rejected", "published"), ConflictError);
  assert.throws(() => assertTransition("bilinmeyen", "published"), ValidationError);
});

test("yalnız published herkese açık", () => {
  for (const s of ALL) assert.equal(isPubliclyVisible(s), s === "published");
});

test("gerekçe tanımlı olmalı; düşük puan gerekçe değil", () => {
  for (const k of Object.keys(MODERATION_REASONS)) assert.equal(parseReason(k), k);
  for (const bad of ["low_rating", "düşük puan", "", undefined, null, 5, "__proto__", "toString"]) {
    assert.throws(() => parseReason(bad), ValidationError, String(bad));
  }
});

test("yönetici kararı: reddet/gizle gerekçe ister, yayına al istemez", () => {
  assert.throws(() => decideModeration("published", "hide", undefined), ValidationError);
  assert.throws(() => decideModeration("published", "reject", "low_rating"), ValidationError);
  assert.throws(() => decideModeration("published", "sil", "spam"), ValidationError);
  assert.deepEqual({ ...decideModeration("published", "hide", "spam") }, { to: "hidden", reason: "spam" });
  assert.deepEqual({ ...decideModeration("hidden", "publish", undefined) }, { to: "published", reason: null });
  assert.throws(() => decideModeration("hidden", "reject", "spam"), ConflictError);
  assert.throws(() => decideModeration("rejected", "publish", undefined), ConflictError);
});

test("rapor yalnız yayındaki yoruma; gerekçe zorunlu", () => {
  assert.equal(decideReport("published", "abuse").to, "reported");
  assert.throws(() => decideReport("hidden", "abuse"), ConflictError);
  assert.throws(() => decideReport("published", "low_rating"), ValidationError);
});

test("mağaza yanıtı metni doğrulanır", () => {
  assert.equal(createReplyBody("  Teşekkürler.  "), "Teşekkürler.");
  assert.throws(() => createReplyBody(" "), ValidationError);
  assert.throws(() => createReplyBody("x"), ValidationError);
});

test("izinler: moderasyon yalnız global ve sistem yöneticisinde; mağaza yanıtlar ama denetleyemez", () => {
  assert.equal(PERMISSIONS["review:moderate"].scope, "global");
  assert.ok(ALL_PERMISSIONS.includes("review:moderate"));
  const rol = (kod: string) => SYSTEM_ROLES.find((r) => r.code === kod)!;
  assert.ok(rol("SYSTEM_ADMIN").permissions.includes("review:moderate"));
  for (const r of SYSTEM_ROLES.filter((r) => r.code !== "SYSTEM_ADMIN")) {
    assert.ok(!r.permissions.includes("review:moderate"), `${r.code} moderasyon yetkisi almamalı`);
  }
  for (const kod of ["STORE_OWNER", "STORE_STAFF"]) {
    assert.ok(rol(kod).permissions.includes("review:reply"));
    assert.ok(rol(kod).permissions.includes("review:read"));
  }
});

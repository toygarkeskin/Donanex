"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { ListUsersHandler, ListUsersQuery } from "../../src/application/identity/queries/ListUsers";
import { AccessPolicy } from "../../src/domain/identity/AccessPolicy";
import { RoleCodes } from "../../src/domain/identity/Role";
import { ForbiddenError } from "../../src/domain/shared/errors";

/* Güvenlik denetimi (karar 71) regresyon testleri. */

test("Kullanıcı dökümü handler düzeyinde de yetki ister (ikinci kat)", async () => {
  let okundu = false;
  const handler = new ListUsersHandler({
    userReadModel: {
      listForAdmin: async () => {
        okundu = true;
        return { items: [], total: 0 };
      }
    } as never
  });
  const sorgu = new ListUsersQuery({});

  await assert.rejects(handler.handle(sorgu), ForbiddenError, "bağlamsız çağrı reddedilir");
  await assert.rejects(handler.handle(sorgu, { policy: AccessPolicy.empty() }), ForbiddenError, "izinsiz kullanıcı");
  await assert.rejects(
    handler.handle(sorgu, {
      policy: new AccessPolicy([{ roleCode: RoleCodes.STORE_OWNER, storeId: "s1", permissions: ["store:read"] }])
    }),
    ForbiddenError,
    "mağaza rolü sistem geneli kullanıcı listesini göremez"
  );
  assert.equal(okundu, false, "yetkisiz çağrıda veri katmanına inilmez");

  await handler.handle(sorgu, {
    policy: new AccessPolicy([{ roleCode: RoleCodes.SYSTEM_ADMIN, storeId: null, permissions: ["user:read"] }])
  });
  assert.equal(okundu, true);
});

/*
 * İstek sınırı kovası IP'ye göre tutulur. Üretimde isteği Caddy iletir; nginx
 * gerçek istemci adresini X-Real-IP'den almazsa herkes tek IP sayılır ve ortak
 * kova tek kişiyle dolar. Yapılandırma dosyaları yalnızca depo kökünde bulunur
 * (test konteyneri yalnızca backend'i kopyalar); yoksa test atlanır.
 */
/** Derlenmiş (.build) ya da kaynak koşusunda derinlik değişir: yukarı çıkarak depo kökünü ara. */
function depoKoku(): string | null {
  let dizin = __dirname;
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dizin, "frontend/nginx/default.conf")) && fs.existsSync(path.join(dizin, "Caddyfile"))) {
      return dizin;
    }
    dizin = path.dirname(dizin);
  }
  return null;
}
const kok = depoKoku();
const nginx = path.join(kok ?? "", "frontend/nginx/default.conf");
const caddy = path.join(kok ?? "", "Caddyfile");
const yapilandirmaVar = kok !== null;

test(
  "nginx gerçek istemci IP'sini Caddy'nin X-Real-IP başlığından alır",
  { skip: yapilandirmaVar ? false : "depo kökü bu ortamda yok" },
  () => {
    const n = fs.readFileSync(nginx, "utf8").replace(/#.*$/gm, "");
    assert.match(n, /real_ip_header\s+X-Real-IP\s*;/);
    assert.match(n, /set_real_ip_from\s+172\.16\.0\.0\/12\s*;/, "Docker ağı güvenilir");
    // Herkese açık aralığa güvenmek başlığın taklit edilmesine izin verirdi.
    assert.doesNotMatch(n, /set_real_ip_from\s+(0\.0\.0\.0\/0|::\/0)/);
    // Caddy başlığı istemciden gelene bırakmaz, kendisi yazar.
    const c = fs.readFileSync(caddy, "utf8");
    assert.match(c, /header_up\s+X-Real-IP\s+\{remote_host\}/);
  }
);

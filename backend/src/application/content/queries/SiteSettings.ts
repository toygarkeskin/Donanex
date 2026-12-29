"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { isNewYearOver, requireSiteSettingKey } from "../../../domain/content/SiteSettings";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, ContentReadModel, Row } from "../../shared/contracts";

/**
 * Vitrin: yayındaki ayar. Yayında kayıt yoksa 404 DEĞİL, `data: null` döner: bu normal
 * bir durumdur (istemci koddaki varsayılana düşer) ve 404 her sayfa açılışında
 * tarayıcı konsoluna üç kırmızı hata yazıp gerçek 404'leri gizliyordu.
 */
export class GetPublishedSiteSettingQuery extends Query {
  readonly key: unknown;
  constructor(input?: { key?: unknown }) {
    super();
    this.key = input?.key;
  }
}

export class GetPublishedSiteSettingHandler implements Handler<GetPublishedSiteSettingQuery, Row> {
  private readonly readModel: ContentReadModel;
  private readonly cache: Cache;

  constructor({ contentReadModel, cache }: { contentReadModel: ContentReadModel; cache: Cache }) {
    this.readModel = contentReadModel;
    this.cache = cache;
  }

  async handle({ key: raw }: GetPublishedSiteSettingQuery): Promise<Row> {
    const key = requireSiteSettingKey(raw);
    const anahtar = `content:setting:${key}`;
    let ayar = await this.cache.get<Row | { yok: true }>(anahtar);
    if (!ayar) {
      const kayit = await this.readModel.getSetting(key);
      ayar = kayit && kayit.status === "published" ? kayit : { yok: true };
      await this.cache.set(anahtar, ayar, 60);
    }
    if ("yok" in ayar) return { key, data: null, updatedAt: null };
    // Bitiş günü önbellekten SONRA denetlenir: süre dolunca beklemeden kapanır, zamanlanmış iş gerekmez.
    if (key === "newyear" && isNewYearOver(ayar.data as { endsOn?: unknown })) return { key, data: null, updatedAt: null };
    // Yönetim alanlarını (sürüm, kim) vitrine taşıma.
    return { key: ayar.key, data: ayar.data, updatedAt: ayar.updatedAt };
  }
}

/** Yönetim: tek ayar + sürüm geçmişi. Kayıt yoksa "varsayılan" döner (varsayılan değerler istemcide). */
export class GetSiteSettingAdminQuery extends Query {
  readonly key: unknown;
  constructor(input?: { key?: unknown }) {
    super();
    this.key = input?.key;
  }
}

export class GetSiteSettingAdminHandler implements Handler<GetSiteSettingAdminQuery, Row, UseCaseContext> {
  private readonly readModel: ContentReadModel;

  constructor({ contentReadModel }: { contentReadModel: ContentReadModel }) {
    this.readModel = contentReadModel;
  }

  async handle({ key: raw }: GetSiteSettingAdminQuery, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "content:manage");
    const key = requireSiteSettingKey(raw);
    const ayar = await this.readModel.getSetting(key);
    const gecmis = ayar ? await this.readModel.listSettingRevisions(key) : [];
    return { setting: ayar ?? { key, data: null, status: "default", version: 0 }, revisions: gecmis };
  }
}

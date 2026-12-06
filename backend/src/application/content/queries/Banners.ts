"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { isBannerLive } from "../../../domain/content/Banner";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, ContentReadModel, Row } from "../../shared/contracts";

/** Vitrin banner'ları (herkese açık): yayında ve zaman penceresi içindekiler. */
export class ListLiveBannersQuery extends Query {
  readonly placement: string;
  constructor(input?: { placement?: unknown }) {
    super();
    this.placement = typeof input?.placement === "string" && input.placement ? input.placement : "home_hero";
  }
}

export class ListLiveBannersHandler implements Handler<ListLiveBannersQuery, Row[]> {
  private readonly readModel: ContentReadModel;
  private readonly cache: Cache;

  constructor({ contentReadModel, cache }: { contentReadModel: ContentReadModel; cache: Cache }) {
    this.readModel = contentReadModel;
    this.cache = cache;
  }

  async handle({ placement }: ListLiveBannersQuery): Promise<Row[]> {
    // Yayındaki adaylar kısa süre önbelleklenir; yazma işlemleri "content:" önekini hemen siler.
    const key = `content:banners:${placement}`;
    let adaylar = await this.cache.get<Row[]>(key);
    if (!adaylar) {
      adaylar = await this.readModel.listPublished(placement);
      await this.cache.set(key, adaylar, 60);
    }
    const now = new Date();
    // Yönetim alanlarını (hak notu, sürüm, kim) vitrine taşıma.
    return adaylar
      .filter((b) => isBannerLive({ status: String(b.status), startsAt: b.startsAt, endsAt: b.endsAt }, now))
      .map((b) => ({
        id: b.id,
        eyebrow: b.eyebrow,
        title: b.title,
        subtitle: b.subtitle,
        ctaLabel: b.ctaLabel,
        targetPath: b.targetPath,
        imageUrl: b.imageUrl,
        imageMobileUrl: b.imageMobileUrl,
        imageAlt: b.imageAlt
      }));
  }
}

/** Yönetim: bütün banner'lar, durumları ve şu an vitrinde olup olmadıklarıyla. */
export class ListBannersAdminQuery extends Query {}

export class ListBannersAdminHandler implements Handler<ListBannersAdminQuery, Row[], UseCaseContext> {
  private readonly readModel: ContentReadModel;

  constructor({ contentReadModel }: { contentReadModel: ContentReadModel }) {
    this.readModel = contentReadModel;
  }

  async handle(_query: ListBannersAdminQuery, context: UseCaseContext = {}): Promise<Row[]> {
    assertCan(context, "content:manage");
    const now = new Date();
    const rows = await this.readModel.listBanners();
    return rows.map((b) => ({
      ...b,
      live: isBannerLive({ status: String(b.status), startsAt: b.startsAt, endsAt: b.endsAt }, now)
    }));
  }
}

export class GetBannerAdminQuery extends Query {
  readonly bannerId: string;
  constructor(input?: { bannerId?: string }) {
    super();
    this.bannerId = input?.bannerId as string;
  }
}

/** Önizleme: taslak dahil tek banner (yalnız yönetim). */
export class GetBannerAdminHandler implements Handler<GetBannerAdminQuery, Row, UseCaseContext> {
  private readonly readModel: ContentReadModel;

  constructor({ contentReadModel }: { contentReadModel: ContentReadModel }) {
    this.readModel = contentReadModel;
  }

  async handle({ bannerId }: GetBannerAdminQuery, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "content:manage");
    requireUuid(bannerId, "Banner numarası");
    const row = await this.readModel.getBanner(bannerId);
    if (!row) throw new NotFoundError("Banner bulunamadı.");
    return row;
  }
}

export class ListBannerRevisionsQuery extends Query {
  readonly bannerId: string;
  constructor(input?: { bannerId?: string }) {
    super();
    this.bannerId = input?.bannerId as string;
  }
}

/** Yönetim: bir banner'ın sürüm geçmişi (en yeni önce, en fazla 50). Önceki hâli forma yüklemek için. */
export class ListBannerRevisionsHandler implements Handler<ListBannerRevisionsQuery, Row[], UseCaseContext> {
  private readonly readModel: ContentReadModel;

  constructor({ contentReadModel }: { contentReadModel: ContentReadModel }) {
    this.readModel = contentReadModel;
  }

  async handle({ bannerId }: ListBannerRevisionsQuery, context: UseCaseContext = {}): Promise<Row[]> {
    assertCan(context, "content:manage");
    requireUuid(bannerId, "Banner numarası");
    if (!(await this.readModel.getBanner(bannerId))) throw new NotFoundError("Banner bulunamadı.");
    return this.readModel.listBannerRevisions(bannerId);
  }
}

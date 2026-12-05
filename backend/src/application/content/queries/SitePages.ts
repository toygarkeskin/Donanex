"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { SITE_PAGE_SLUGS, requireSitePageSlug } from "../../../domain/content/SitePage";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, ContentReadModel, Row } from "../../shared/contracts";

/** Vitrin: yayındaki sayfa. Yoksa 404; istemci koddaki varsayılan metne döner. */
export class GetPublishedPageQuery extends Query {
  readonly slug: unknown;
  constructor(input?: { slug?: unknown }) {
    super();
    this.slug = input?.slug;
  }
}

export class GetPublishedPageHandler implements Handler<GetPublishedPageQuery, Row> {
  private readonly readModel: ContentReadModel;
  private readonly cache: Cache;

  constructor({ contentReadModel, cache }: { contentReadModel: ContentReadModel; cache: Cache }) {
    this.readModel = contentReadModel;
    this.cache = cache;
  }

  async handle({ slug: raw }: GetPublishedPageQuery): Promise<Row> {
    const slug = requireSitePageSlug(raw);
    const key = `content:page:${slug}`;
    let sayfa = await this.cache.get<Row | { yok: true }>(key);
    if (!sayfa) {
      const kayit = await this.readModel.getPage(slug);
      sayfa = kayit && kayit.status === "published" ? kayit : { yok: true };
      await this.cache.set(key, sayfa, 60);
    }
    if ("yok" in sayfa) throw new NotFoundError("Sayfa bulunamadı.");
    // Yönetim alanlarını (sürüm, kim) vitrine taşıma.
    return { slug: sayfa.slug, title: sayfa.title, description: sayfa.description, body: sayfa.body, updatedAt: sayfa.updatedAt };
  }
}

/** Yönetim: bütün yönetilebilir sayfalar; kayıt yoksa "varsayılan metin" olarak gelir. */
export class ListSitePagesAdminQuery extends Query {}

export class ListSitePagesAdminHandler implements Handler<ListSitePagesAdminQuery, Row[], UseCaseContext> {
  private readonly readModel: ContentReadModel;

  constructor({ contentReadModel }: { contentReadModel: ContentReadModel }) {
    this.readModel = contentReadModel;
  }

  async handle(_query: ListSitePagesAdminQuery, context: UseCaseContext = {}): Promise<Row[]> {
    assertCan(context, "content:manage");
    const kayitlar = new Map((await this.readModel.listPages()).map((p) => [String(p.slug), p]));
    return SITE_PAGE_SLUGS.map((slug) => {
      const k = kayitlar.get(slug);
      return k ? { ...k } : { slug, title: null, status: "default", version: 0, publishedAt: null, updatedAt: null };
    });
  }
}

/** Yönetim: tek sayfa + sürüm geçmişi. Kayıt yoksa gövde boş döner (varsayılan metin istemcide). */
export class GetSitePageAdminQuery extends Query {
  readonly slug: unknown;
  constructor(input?: { slug?: unknown }) {
    super();
    this.slug = input?.slug;
  }
}

export class GetSitePageAdminHandler implements Handler<GetSitePageAdminQuery, Row, UseCaseContext> {
  private readonly readModel: ContentReadModel;

  constructor({ contentReadModel }: { contentReadModel: ContentReadModel }) {
    this.readModel = contentReadModel;
  }

  async handle({ slug: raw }: GetSitePageAdminQuery, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "content:manage");
    const slug = requireSitePageSlug(raw);
    const sayfa = await this.readModel.getPage(slug);
    const gecmis = sayfa ? await this.readModel.listPageRevisions(slug) : [];
    return { page: sayfa ?? { slug, title: null, description: "", body: "", status: "default", version: 0 }, revisions: gecmis };
  }
}

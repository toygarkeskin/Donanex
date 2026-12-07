"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError } from "../../../domain/shared/errors";
import { SITE_PAGE_SLUGS, isCustomSitePageSlug, requireSitePageSlug, sitePagePath } from "../../../domain/content/SitePage";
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
    const tumu = await this.readModel.listPages();
    const kayitlar = new Map(tumu.map((p) => [String(p.slug), p]));
    const sabitler = SITE_PAGE_SLUGS.map((slug) => {
      const k = kayitlar.get(slug);
      const satir = k ? { ...k } : { slug, title: null, status: "default", version: 0, publishedAt: null, updatedAt: null };
      return { ...satir, custom: false, path: sitePagePath(slug) };
    });
    // Ek sayfalar (karar 95) sabitlerin ardından, adrese göre sıralı.
    const ekler = tumu
      .filter((p) => isCustomSitePageSlug(p.slug))
      .sort((a, b) => String(a.slug).localeCompare(String(b.slug)))
      .map((p) => ({ ...p, custom: true, path: sitePagePath(String(p.slug)) }));
    return [...sabitler, ...ekler];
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

/**
 * Vitrin: yayındaki EK sayfalar (karar 95). Site haritası ve "diğer sayfalar"
 * listesi bunu kullanır; taslaktaki sayfa hiçbir yerde görünmez.
 */
export class ListPublishedCustomPagesQuery extends Query {}

export class ListPublishedCustomPagesHandler implements Handler<ListPublishedCustomPagesQuery, Row[]> {
  private readonly readModel: ContentReadModel;
  private readonly cache: Cache;

  constructor({ contentReadModel, cache }: { contentReadModel: ContentReadModel; cache: Cache }) {
    this.readModel = contentReadModel;
    this.cache = cache;
  }

  async handle(): Promise<Row[]> {
    const key = "content:pages:custom";
    const onbellekte = await this.cache.get<Row[]>(key);
    if (onbellekte) return onbellekte;
    const liste = (await this.readModel.listPages())
      .filter((p) => p.status === "published" && isCustomSitePageSlug(p.slug))
      .sort((a, b) => String(a.title).localeCompare(String(b.title), "tr"))
      .map((p) => ({ slug: p.slug, title: p.title, path: sitePagePath(String(p.slug)), updatedAt: p.updatedAt }));
    await this.cache.set(key, liste, 60);
    return liste;
  }
}

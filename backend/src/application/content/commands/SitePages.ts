"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, ValidationError } from "../../../domain/shared/errors";
import {
  CUSTOM_PAGE_LIMIT,
  isCustomSitePageSlug,
  requireSitePageSlug,
  validateSitePage,
  type SitePageInput
} from "../../../domain/content/SitePage";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, Row, UnitOfWork } from "../../shared/contracts";

/*
 * Bilgilendirme sayfası kaydı (platform; content:manage). Kayıt yoksa ilk kayıt
 * "sürüm 0" ile açar; varsa sürüm eşleşmezse 409. Her kayıt değişmez geçmişe
 * ve denetim kaydına yazılır; vitrin önbelleği hemen temizlenir.
 *
 * Ek sayfa (karar 95): kurala uyan yeni bir adresle ilk kayıt sayfayı açar.
 * En çok CUSTOM_PAGE_LIMIT ek sayfa; silme yok (geçmiş korunur), taslağa
 * almak sayfayı vitrinden kaldırır.
 */
export class SaveSitePageCommand extends Command {
  readonly slug: unknown;
  readonly version: unknown;
  readonly data: SitePageInput | undefined;
  constructor(input?: { slug?: unknown; version?: unknown; data?: SitePageInput }) {
    super();
    this.slug = input?.slug;
    this.version = input?.version;
    this.data = input?.data;
  }
}

export class SaveSitePageHandler implements Handler<SaveSitePageCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;

  constructor({ unitOfWork, cache }: { unitOfWork: UnitOfWork; cache: Cache }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
  }

  async handle({ slug: rawSlug, version, data }: SaveSitePageCommand, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "content:manage");
    const slug = requireSitePageSlug(rawSlug);
    const expected = version === undefined || version === null || version === "" ? 0 : Number(version);
    if (!Number.isInteger(expected) || expected < 0) throw new ValidationError("Sürüm numarası geçersiz.");
    const details = validateSitePage(data);

    const saved = await this.unitOfWork.run(async ({ sitePages, audit }) => {
      const mevcut = await sitePages.findForUpdate(slug);
      if (mevcut && Number(mevcut.version) !== expected) {
        throw new ConflictError("Sayfa siz düzenlerken başkası tarafından değiştirildi. Sayfayı yenileyip tekrar deneyin.");
      }
      if (!mevcut && expected !== 0) throw new ConflictError("Sayfa kaydı bulunamadı; sayfayı yenileyin.");
      // Yayına almak da yayındaki sayfayı değiştirmek de vitrini değiştirir: ayrı yetki.
      if (details.status === "published" || mevcut?.status === "published") assertCan(context, "content:publish");
      if (!mevcut && isCustomSitePageSlug(slug)) {
        const ekler = (await sitePages.listSlugs()).filter((s) => isCustomSitePageSlug(s));
        if (ekler.length >= CUSTOM_PAGE_LIMIT) {
          throw new ValidationError(`En fazla ${CUSTOM_PAGE_LIMIT} ek sayfa açılabilir; kullanılmayanı taslağa alıp yeniden düzenleyin.`);
        }
      }
      const row = await sitePages.save({ slug, actorId: context.actorId ?? null, expectedVersion: expected, data: details });
      if (!row) throw new ConflictError("Sayfa siz düzenlerken başkası tarafından değiştirildi. Sayfayı yenileyip tekrar deneyin.");
      await audit.record({
        actorId: context.actorId ?? null,
        action: "content.page_saved",
        resourceType: "site_page",
        resourceId: slug,
        metadata: { version: row.version, status: details.status },
        context
      });
      return row;
    });
    await this.cache.deleteByPrefix("content:");
    return saved;
  }
}

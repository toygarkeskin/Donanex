"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, ValidationError } from "../../../domain/shared/errors";
import { requireSiteSettingKey, validateSiteSetting } from "../../../domain/content/SiteSettings";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, Row, UnitOfWork } from "../../shared/contracts";

/*
 * Site ayarı kaydı (footer, güven şeridi, iletişim, sosyal medya). Platform
 * içeriğidir: yetki content:manage (global), mağaza kullanıcısında yoktur.
 * Sayfa kalıbı: sürüm eşleşmezse 409, her kayıt değişmez geçmişe ve denetim
 * kaydına yazılır, vitrin önbelleği hemen temizlenir.
 */
export class SaveSiteSettingCommand extends Command {
  readonly key: unknown;
  readonly version: unknown;
  readonly status: unknown;
  readonly data: unknown;
  constructor(input?: { key?: unknown; version?: unknown; status?: unknown; data?: unknown }) {
    super();
    this.key = input?.key;
    this.version = input?.version;
    this.status = input?.status;
    this.data = input?.data;
  }
}

const CAKISMA = "Ayar siz düzenlerken başkası tarafından değiştirildi. Sayfayı yenileyip tekrar deneyin.";

export class SaveSiteSettingHandler implements Handler<SaveSiteSettingCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;

  constructor({ unitOfWork, cache }: { unitOfWork: UnitOfWork; cache: Cache }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
  }

  async handle({ key: rawKey, version, status, data }: SaveSiteSettingCommand, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, "content:manage");
    const key = requireSiteSettingKey(rawKey);
    // Bakım modu bütün müşterilere siparişi kapatır: içerik değil, sistem ayarıdır.
    if (key === "maintenance") assertCan(context, "system:settings");
    const expected = version === undefined || version === null || version === "" ? 0 : Number(version);
    if (!Number.isInteger(expected) || expected < 0) throw new ValidationError("Sürüm numarası geçersiz.");
    const details = validateSiteSetting(key, { data, status });

    const saved = await this.unitOfWork.run(async ({ siteSettings, audit }) => {
      const mevcut = await siteSettings.findForUpdate(key);
      if (mevcut && Number(mevcut.version) !== expected) throw new ConflictError(CAKISMA);
      if (!mevcut && expected !== 0) throw new ConflictError("Ayar kaydı bulunamadı; sayfayı yenileyin.");
      if (details.status === "published" || mevcut?.status === "published") assertCan(context, "content:publish");
      const row = await siteSettings.save({
        key,
        actorId: context.actorId ?? null,
        expectedVersion: expected,
        data: details.data,
        status: details.status
      });
      if (!row) throw new ConflictError(CAKISMA);
      await audit.record({
        actorId: context.actorId ?? null,
        action: "content.setting_saved",
        resourceType: "site_setting",
        resourceId: key,
        metadata: { version: row.version, status: details.status },
        context
      });
      return row;
    });
    await this.cache.deleteByPrefix("content:");
    return saved;
  }
}

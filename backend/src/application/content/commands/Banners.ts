"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import {
  createBanner,
  assertBannerTransition,
  BANNER_STATUSES,
  type BannerInput,
  type BannerStatus
} from "../../../domain/content/Banner";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import { assertPublishableImages } from "../../media/assertPublishable";
import type { Cache, IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

/*
 * Vitrin banner'ları (yönetim). Yetki: content:manage (yalnızca platform).
 * Mağaza kullanıcısı global vitrin içeriğini değiştiremez: izin global kapsamlı.
 * Her yazma denetim kaydına girer; vitrin önbelleği hemen temizlenir ki
 * "yayınlandı" denildiğinde değişiklik gerçekten vitrinde görünsün.
 */

const IZIN = "content:manage";
/** Yayına alma ve yayındaki banner'ı değiştirme: düzenleme yetkisinden ayrıdır. */
const YAYIN_IZNI = "content:publish";

function sürüm(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new ValidationError("Sürüm numarası gerekli (sayfayı yenileyin).");
  return n;
}

export class CreateBannerCommand extends Command {
  readonly data: BannerInput | undefined;
  constructor(input?: { data?: BannerInput }) {
    super();
    this.data = input?.data;
  }
}

export class CreateBannerHandler implements Handler<CreateBannerCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, cache, ids }: { unitOfWork: UnitOfWork; cache: Cache; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
    this.ids = ids;
  }

  async handle({ data }: CreateBannerCommand, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, IZIN);
    const banner = createBanner(data);
    const saved = await this.unitOfWork.run(async ({ banners, audit }) => {
      const row = await banners.create({ id: this.ids.uuid(), actorId: context.actorId ?? null, data: banner });
      await audit.record({
        actorId: context.actorId ?? null,
        action: "content.banner_created",
        resourceType: "banner",
        resourceId: row.id,
        metadata: { title: banner.title, placement: banner.placement },
        context
      });
      return row;
    });
    await this.cache.deleteByPrefix("content:");
    return saved;
  }
}

export class UpdateBannerCommand extends Command {
  readonly bannerId: string;
  readonly version: unknown;
  readonly data: BannerInput | undefined;
  constructor(input?: { bannerId?: string; version?: unknown; data?: BannerInput }) {
    super();
    this.bannerId = input?.bannerId as string;
    this.version = input?.version;
    this.data = input?.data;
  }
}

export class UpdateBannerHandler implements Handler<UpdateBannerCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;

  constructor({ unitOfWork, cache }: { unitOfWork: UnitOfWork; cache: Cache }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
  }

  async handle({ bannerId, version, data }: UpdateBannerCommand, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, IZIN);
    requireUuid(bannerId, "Banner numarası");
    const expectedVersion = sürüm(version);
    const banner = createBanner(data);

    const saved = await this.unitOfWork.run(async ({ banners, media, audit }) => {
      const mevcut = await banners.findForUpdate(bannerId);
      if (!mevcut) throw new NotFoundError("Banner bulunamadı.");
      if (mevcut.status === "archived") throw new ConflictError("Arşivdeki banner düzenlenemez; önce taslağa alın.");
      // Yayındaki banner vitrinde canlıdır; değiştirmek yayın sayılır ve ayrı yetki ister.
      if (mevcut.status === "published") {
        assertCan(context, YAYIN_IZNI);
        await assertPublishableImages({ media }, [banner.imageUrl, banner.imageMobileUrl], [mevcut.imageUrl, mevcut.imageMobileUrl]);
      }
      const row = await banners.update({ id: bannerId, actorId: context.actorId ?? null, expectedVersion, data: banner });
      if (!row) throw new ConflictError("Banner siz düzenlerken başkası tarafından değiştirildi. Sayfayı yenileyip tekrar deneyin.");
      await audit.record({
        actorId: context.actorId ?? null,
        action: "content.banner_updated",
        resourceType: "banner",
        resourceId: bannerId,
        metadata: { fromVersion: expectedVersion, status: row.status },
        context
      });
      return row;
    });
    await this.cache.deleteByPrefix("content:");
    return saved;
  }
}

export class SetBannerStatusCommand extends Command {
  readonly bannerId: string;
  readonly version: unknown;
  readonly status: unknown;
  constructor(input?: { bannerId?: string; version?: unknown; status?: unknown }) {
    super();
    this.bannerId = input?.bannerId as string;
    this.version = input?.version;
    this.status = input?.status;
  }
}

export class SetBannerStatusHandler implements Handler<SetBannerStatusCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;

  constructor({ unitOfWork, cache }: { unitOfWork: UnitOfWork; cache: Cache }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
  }

  async handle({ bannerId, version, status }: SetBannerStatusCommand, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, IZIN);
    requireUuid(bannerId, "Banner numarası");
    const expectedVersion = sürüm(version);
    if (!BANNER_STATUSES.includes(status as BannerStatus)) throw new ValidationError("Durum geçersiz.");
    const hedef = status as BannerStatus;

    const saved = await this.unitOfWork.run(async ({ banners, media, audit }) => {
      const mevcut = await banners.findForUpdate(bannerId);
      if (!mevcut) throw new NotFoundError("Banner bulunamadı.");
      assertBannerTransition(mevcut.status as BannerStatus, hedef);
      if (hedef === "published") {
        assertCan(context, YAYIN_IZNI);
        await assertPublishableImages({ media }, [mevcut.imageUrl, mevcut.imageMobileUrl]);
      }
      const row = await banners.setStatus({ id: bannerId, actorId: context.actorId ?? null, expectedVersion, status: hedef });
      if (!row) throw new ConflictError("Banner siz işlem yaparken başkası tarafından değiştirildi. Sayfayı yenileyip tekrar deneyin.");
      await audit.record({
        actorId: context.actorId ?? null,
        action: `content.banner_${hedef}`,
        resourceType: "banner",
        resourceId: bannerId,
        metadata: { from: mevcut.status, to: hedef },
        context
      });
      return row;
    });
    await this.cache.deleteByPrefix("content:");
    return saved;
  }
}

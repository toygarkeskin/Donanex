"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { createBrand, validateBrandDetails, type BrandDetailsInput } from "../../../domain/catalog/Brand";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import { assertPublishableImages } from "../../media/assertPublishable";
import type { Cache, IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

/*
 * Marka yönetimi (platform). Yeni marka eklemek, logo değiştirmek, gizlemek
 * artık kod ya da dağıtım gerektirmez. Yetki content:manage (global): mağaza
 * kullanıcısı global marka kaydını değiştiremez (mağaza yalnızca ürün
 * formundan "bul ya da oluştur" ile onaysız marka açabilir, AddStoreBrand).
 * Kısa ad (slug) ilk adıyla sabitlenir: ad değişse de marka adresleri
 * ve dış bağlantılar kırılmaz.
 */

const IZIN = "content:manage";

export class CreateBrandAdminCommand extends Command {
  readonly name: unknown;
  readonly details: BrandDetailsInput | undefined;
  constructor(input?: { name?: unknown; details?: BrandDetailsInput }) {
    super();
    this.name = input?.name;
    this.details = input?.details;
  }
}

export class CreateBrandAdminHandler implements Handler<CreateBrandAdminCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, cache, ids }: { unitOfWork: UnitOfWork; cache: Cache; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
    this.ids = ids;
  }

  async handle({ name, details }: CreateBrandAdminCommand, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, IZIN);
    const marka = createBrand({ name });
    const ayrinti = validateBrandDetails({ ...(details ?? {}), name: marka.name });

    const saved = await this.unitOfWork.run(async ({ brands, media, audit }) => {
      if (ayrinti.status === "active") await assertPublishableImages({ media }, [ayrinti.logoUrl]);
      const row = await brands.createManaged({ id: this.ids.uuid(), slug: marka.slug, ...ayrinti });
      if (!row) throw new ConflictError("Bu adla bir marka zaten var.");
      await audit.record({
        actorId: context.actorId ?? null,
        action: "content.brand_created",
        resourceType: "brand",
        resourceId: row.id,
        metadata: { name: marka.name, status: ayrinti.status },
        context
      });
      return row;
    });
    await this.cache.deleteByPrefix("catalog:");
    return saved;
  }
}

export class UpdateBrandCommand extends Command {
  readonly brandId: string;
  readonly version: unknown;
  readonly details: BrandDetailsInput | undefined;
  constructor(input?: { brandId?: string; version?: unknown; details?: BrandDetailsInput }) {
    super();
    this.brandId = input?.brandId as string;
    this.version = input?.version;
    this.details = input?.details;
  }
}

export class UpdateBrandHandler implements Handler<UpdateBrandCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;

  constructor({ unitOfWork, cache }: { unitOfWork: UnitOfWork; cache: Cache }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
  }

  async handle({ brandId, version, details }: UpdateBrandCommand, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, IZIN);
    requireUuid(brandId, "Marka numarası");
    const expectedVersion = Number(version);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new ValidationError("Sürüm numarası gerekli (sayfayı yenileyin).");
    }
    const ayrinti = validateBrandDetails(details);

    const saved = await this.unitOfWork.run(async ({ brands, media, audit }) => {
      const mevcut = await brands.findById(brandId);
      if (!mevcut) throw new NotFoundError("Marka bulunamadı.");
      if (ayrinti.status === "active") {
        await assertPublishableImages({ media }, [ayrinti.logoUrl], mevcut.status === "active" ? [mevcut.logoUrl] : []);
      }
      const row = await brands.update({ id: brandId, expectedVersion, ...ayrinti });
      if (!row) throw new ConflictError("Marka siz düzenlerken başkası tarafından değiştirildi. Sayfayı yenileyip tekrar deneyin.");
      await audit.record({
        actorId: context.actorId ?? null,
        action: "content.brand_updated",
        resourceType: "brand",
        resourceId: brandId,
        metadata: {
          fromVersion: expectedVersion,
          status: ayrinti.status,
          logoChanged: (mevcut.logoUrl ?? null) !== ayrinti.logoUrl
        },
        context
      });
      return row;
    });
    await this.cache.deleteByPrefix("catalog:");
    return saved;
  }
}

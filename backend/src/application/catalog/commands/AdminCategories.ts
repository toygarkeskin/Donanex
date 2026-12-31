"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { validateCategoryDetails, type CategoryDetailsInput } from "../../../domain/catalog/Category";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import { assertPublishableImages } from "../../media/assertPublishable";
import type { Cache, Row, UnitOfWork } from "../../shared/contracts";

/*
 * Kategori düzenleme ve silme (platform; catalog:category:manage, global).
 * Kısa ad (slug) açılışta sabitlenir ve değişmez: adres değişimi, yönlendirme
 * ve dış bağlantı kırılması yok. Silme yalnızca KULLANILMAYAN kategoride: ürünü
 * ya da alt kategorisi olan kategori silinmez (ürünler kategorisiz kalırdı);
 * bunun yerine gizlenir.
 */

const IZIN = "catalog:category:manage";

function surum(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new ValidationError("Sürüm numarası gerekli (sayfayı yenileyin).");
  return n;
}

export class UpdateCategoryCommand extends Command {
  readonly categoryId: string;
  readonly version: unknown;
  readonly details: CategoryDetailsInput | undefined;
  constructor(input?: { categoryId?: string; version?: unknown; details?: CategoryDetailsInput }) {
    super();
    this.categoryId = input?.categoryId as string;
    this.version = input?.version;
    this.details = input?.details;
  }
}

export class UpdateCategoryHandler implements Handler<UpdateCategoryCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;

  constructor({ unitOfWork, cache }: { unitOfWork: UnitOfWork; cache: Cache }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
  }

  async handle({ categoryId, version, details }: UpdateCategoryCommand, context: UseCaseContext = {}): Promise<Row> {
    assertCan(context, IZIN);
    requireUuid(categoryId, "Kategori numarası");
    const expectedVersion = surum(version);
    const ayrinti = validateCategoryDetails(details);

    const saved = await this.unitOfWork.run(async ({ categories, media, audit }) => {
      const mevcut = await categories.findById(categoryId);
      if (!mevcut) throw new NotFoundError("Kategori bulunamadı.");
      if (ayrinti.status === "active") {
        await assertPublishableImages({ media }, [ayrinti.imageUrl], mevcut.status === "active" ? [mevcut.imageUrl] : []);
      }

      if (ayrinti.parentId) {
        if (ayrinti.parentId === categoryId) throw new ValidationError("Kategori kendi üst kategorisi olamaz.");
        if (!(await categories.findById(ayrinti.parentId))) throw new NotFoundError("Üst kategori bulunamadı.");
        // Döngü: üst kategori, bu kategorinin kendi alt dallarından biri olamaz.
        if ((await categories.descendantIds(categoryId)).includes(ayrinti.parentId)) {
          throw new ValidationError("Üst kategori, bu kategorinin alt kategorilerinden biri olamaz.");
        }
      }

      const row = await categories.update({ id: categoryId, expectedVersion, ...ayrinti });
      if (!row) throw new ConflictError("Kategori siz düzenlerken başkası tarafından değiştirildi. Sayfayı yenileyip tekrar deneyin.");
      await audit.record({
        actorId: context.actorId ?? null,
        action: "content.category_updated",
        resourceType: "category",
        resourceId: categoryId,
        metadata: { fromVersion: expectedVersion, status: ayrinti.status, imageChanged: (mevcut.imageUrl ?? null) !== ayrinti.imageUrl },
        context
      });
      return row;
    });
    await this.cache.deleteByPrefix("catalog:");
    return saved;
  }
}

export class DeleteCategoryCommand extends Command {
  readonly categoryId: string;
  constructor(input?: { categoryId?: string }) {
    super();
    this.categoryId = input?.categoryId as string;
  }
}

export class DeleteCategoryHandler implements Handler<DeleteCategoryCommand, { deleted: true }, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;

  constructor({ unitOfWork, cache }: { unitOfWork: UnitOfWork; cache: Cache }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
  }

  async handle({ categoryId }: DeleteCategoryCommand, context: UseCaseContext = {}): Promise<{ deleted: true }> {
    assertCan(context, IZIN);
    requireUuid(categoryId, "Kategori numarası");

    await this.unitOfWork.run(async ({ categories, audit }) => {
      const mevcut = await categories.findById(categoryId);
      if (!mevcut) throw new NotFoundError("Kategori bulunamadı.");
      const urun = await categories.countProducts(categoryId);
      if (urun > 0) {
        throw new ConflictError(`Bu kategoride ${urun} ürün var; silinemez. Vitrinden kaldırmak için gizleyin.`);
      }
      const alt = await categories.countChildren(categoryId);
      if (alt > 0) {
        throw new ConflictError(`Bu kategorinin ${alt} alt kategorisi var; önce onları taşıyın ya da silin.`);
      }
      await categories.delete(categoryId);
      await audit.record({
        actorId: context.actorId ?? null,
        action: "content.category_deleted",
        resourceType: "category",
        resourceId: categoryId,
        metadata: { name: mevcut.name, slug: mevcut.slug },
        context
      });
    });
    await this.cache.deleteByPrefix("catalog:");
    return { deleted: true };
  }
}

"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid, slugify } from "../../../domain/shared/guards";
import { Product } from "../../../domain/catalog/Product";
import { validateVariantGroup, validateVariantOptions, type VariantSelection } from "../../../domain/catalog/Variant";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { Cache, IdGenerator, Repositories, Row, UnitOfWork } from "../../shared/contracts";

/*
 * Ürün varyantları. Her varyant ayrı bir ürün satırıdır (kendi SKU'su, stoğu,
 * fiyatı); grup onları bağlar. Varyantta stok kodu zorunlu ve mağaza içinde
 * tekildir: depo, sipariş ve iade hangi varyantın hareket ettiğini SKU'dan
 * ayırt eder.
 */

type Veri = Record<string, unknown>;

/** Seçenek ve SKU çakışmasını anlamlı hatayla reddeder. */
async function cakismaDenetle(
  repos: Repositories,
  storeId: string,
  { groupId, secim, sku, haric }: { groupId: string; secim: VariantSelection; sku: string; haric: string | null }
): Promise<void> {
  const c = await repos.variants.conflicts(storeId, { groupId, key: secim.key, sku, exceptProductId: haric });
  if (c.option) throw new ConflictError(`Bu grupta "${secim.label}" seçeneği zaten var.`);
  if (c.sku) throw new ConflictError(`"${sku}" stok kodu mağazanızda başka bir üründe kullanılıyor; varyantın stok kodu tekil olmalı.`);
}

abstract class VariantHandler {
  protected readonly unitOfWork: UnitOfWork;
  protected readonly cache: Cache;
  protected readonly ids: IdGenerator;

  constructor({ unitOfWork, cache, ids }: { unitOfWork: UnitOfWork; cache: Cache; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
    this.ids = ids;
  }
}

/* ------------------------------------------------ grup oluştur */

export class CreateVariantGroupCommand extends Command {
  readonly storeId: string;
  readonly productId: string;
  readonly data: Veri;

  constructor(input?: { storeId?: string; productId?: string; data?: Veri }) {
    super();
    this.storeId = input?.storeId as string;
    this.productId = input?.productId as string;
    this.data = input?.data ?? {};
  }
}

/** Var olan ürünü varyantlı yapar: grubu açar, ürünü ilk varyant olarak yerleştirir. */
export class CreateVariantGroupHandler extends VariantHandler implements Handler<CreateVariantGroupCommand, Row, UseCaseContext> {
  async handle({ storeId, productId, data }: CreateVariantGroupCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(productId, "Ürün numarası");
    assertCan(context, "catalog:product:write", { storeId });
    const grup = validateVariantGroup(data);
    const secim = validateVariantOptions(grup.axes, data.options);

    const sonuc = await this.unitOfWork.run(async (repos) => {
      const urun = await repos.variants.lockProduct(storeId, productId);
      if (!urun) throw new NotFoundError("Ürün bulunamadı.");
      if (urun.variantGroupId) throw new ConflictError("Bu ürün zaten bir varyant grubunda.");
      if (!urun.sku) throw new ValidationError("Varyantlı üründe stok kodu zorunlu. Önce ürüne stok kodu girin.");
      if (await repos.variants.skuTaken(storeId, urun.sku as string, productId)) {
        throw new ConflictError(`"${urun.sku}" stok kodu mağazanızda başka bir üründe kullanılıyor; varyantın stok kodu tekil olmalı.`);
      }
      const kayit = await repos.variants.createGroup({ ...grup, id: this.ids.uuid(), storeId });
      await repos.variants.setProductVariant(storeId, productId, { groupId: kayit.id, options: { ...secim.options }, key: secim.key });
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "variant_group.created",
        resourceType: "variant_group",
        resourceId: kayit.id,
        context
      });
      return { ...kayit, productId, options: secim.options, label: secim.label };
    });
    await this.cache.deleteByPrefix("catalog:");
    return sonuc;
  }
}

/* ------------------------------------------------ varyant ekle */

export class AddVariantCommand extends Command {
  readonly storeId: string;
  readonly productId: string;
  readonly data: Veri;

  constructor(input?: { storeId?: string; productId?: string; data?: Veri }) {
    super();
    this.storeId = input?.storeId as string;
    this.productId = input?.productId as string;
    this.data = input?.data ?? {};
  }
}

/**
 * Gruptaki bir üründen yeni varyant: ad, açıklama, görseller, kategori ve
 * marka kopyalanır; seçenek, stok kodu, fiyat ve stok yenisine aittir.
 */
export class AddVariantHandler extends VariantHandler implements Handler<AddVariantCommand, Row, UseCaseContext> {
  async handle({ storeId, productId, data }: AddVariantCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(productId, "Ürün numarası");
    assertCan(context, "catalog:product:write", { storeId });
    if (typeof data.sku !== "string" || !data.sku.trim()) throw new ValidationError("Yeni varyantın stok kodunu girin.");

    const sonuc = await this.unitOfWork.run(async (repos) => {
      const kaynak = await repos.variants.lockProduct(storeId, productId);
      if (!kaynak) throw new NotFoundError("Ürün bulunamadı.");
      if (!kaynak.variantGroupId) throw new ConflictError("Önce bu ürün için varyant grubu oluşturun.");
      const grup = await repos.variants.findGroup(storeId, kaynak.variantGroupId as string);
      if (!grup) throw new NotFoundError("Varyant grubu bulunamadı.");
      const secim = validateVariantOptions(grup.axes as string[], data.options);

      const ad = `${grup.name} (${Object.values(secim.options).join(", ")})`.slice(0, 250);
      const urun = Product.create({
        id: this.ids.uuid(),
        storeId,
        categoryId: kaynak.categoryId as string | null,
        brandId: kaynak.brandId as string | null,
        name: ad,
        sku: data.sku,
        description: kaynak.description,
        price: data.price ?? (Number(kaynak.priceCents) / 100).toFixed(2),
        stock: data.stock ?? 0,
        imageUrl: kaynak.imageUrl,
        galleryUrls: kaynak.galleryUrls,
        status: kaynak.status === "archived" ? "draft" : kaynak.status
      });
      await cakismaDenetle(repos, storeId, { groupId: grup.id as string, secim, sku: urun.sku as string, haric: null });

      const slug = await repos.products.reserveSlug(storeId, slugify(ad));
      await repos.stockMovements.setContext({ reason: "product_created", referenceType: "product", actorId: context.actorId ?? null });
      const yeni = await repos.products.create({ ...urun, slug });
      await repos.variants.setProductVariant(storeId, yeni.id as string, {
        groupId: grup.id as string,
        options: { ...secim.options },
        key: secim.key
      });
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "product.created",
        resourceType: "product",
        resourceId: yeni.id,
        context
      });
      return { ...yeni, variantGroupId: grup.id, options: secim.options, label: secim.label };
    });
    await this.cache.deleteByPrefix("catalog:");
    return sonuc;
  }
}

/* ------------------------------------------------ gruba al / seçenek değiştir / çıkar */

export class SetProductVariantCommand extends Command {
  readonly storeId: string;
  readonly productId: string;
  readonly data: Veri;

  constructor(input?: { storeId?: string; productId?: string; data?: Veri }) {
    super();
    this.storeId = input?.storeId as string;
    this.productId = input?.productId as string;
    this.data = input?.data ?? {};
  }
}

/**
 * `{ groupId, options }`: ürünü (var olan) bir gruba alır ya da seçeneklerini
 * değiştirir. `{ groupId: null }`: gruptan çıkarır; grup boşalırsa silinir.
 */
export class SetProductVariantHandler extends VariantHandler implements Handler<SetProductVariantCommand, Row, UseCaseContext> {
  async handle({ storeId, productId, data }: SetProductVariantCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(productId, "Ürün numarası");
    assertCan(context, "catalog:product:write", { storeId });
    const groupId = data.groupId === null ? null : requireUuid(data.groupId, "Varyant grubu");

    const sonuc = await this.unitOfWork.run(async (repos) => {
      const urun = await repos.variants.lockProduct(storeId, productId);
      if (!urun) throw new NotFoundError("Ürün bulunamadı.");

      if (groupId === null) {
        await repos.variants.setProductVariant(storeId, productId, null);
        if (urun.variantGroupId) await repos.variants.removeGroupIfEmpty(storeId, urun.variantGroupId as string);
        return { id: productId, variantGroupId: null };
      }

      // Grup bu mağazanın değilse bulunamaz (başka mağazanın grubu görünmez).
      const grup = await repos.variants.findGroup(storeId, groupId);
      if (!grup) throw new NotFoundError("Varyant grubu bulunamadı.");
      if (!urun.sku) throw new ValidationError("Varyantlı üründe stok kodu zorunlu. Önce ürüne stok kodu girin.");
      const secim = validateVariantOptions(grup.axes as string[], data.options);
      await cakismaDenetle(repos, storeId, { groupId, secim, sku: urun.sku as string, haric: productId });

      await repos.variants.setProductVariant(storeId, productId, { groupId, options: { ...secim.options }, key: secim.key });
      if (urun.variantGroupId && urun.variantGroupId !== groupId) {
        await repos.variants.removeGroupIfEmpty(storeId, urun.variantGroupId as string);
      }
      return { id: productId, variantGroupId: groupId, options: secim.options, label: secim.label };
    });
    await this.cache.deleteByPrefix("catalog:");
    return sonuc;
  }
}

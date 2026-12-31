"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { Product, assertStock, type ProductInput } from "../../../domain/catalog/Product";
import { assertCatalogRefs } from "../catalogRefs";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import { assertPublishableImages } from "../../media/assertPublishable";
import type { Cache, Row, UnitOfWork } from "../../shared/contracts";

export class UpdateProductCommand extends Command {
  readonly storeId: string;
  readonly productId: string;
  /** expectedStock: form açıldığında görünen stok; arada satış olduysa ezilmesin. */
  readonly data: (ProductInput & { expectedStock?: unknown }) | undefined;

  constructor(input?: { storeId?: string; productId?: string; data?: ProductInput & { expectedStock?: unknown } }) {
    super();
    this.storeId = input?.storeId as string;
    this.productId = input?.productId as string;
    this.data = input?.data;
  }
}

export class UpdateProductHandler implements Handler<UpdateProductCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;

  constructor({ unitOfWork, cache }: { unitOfWork: UnitOfWork; cache: Cache }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
  }

  async handle({ storeId, productId, data }: UpdateProductCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    requireUuid(productId, "Ürün numarası");
    assertCan(context, "catalog:product:write", { storeId });

    const product = Product.create({ ...data, id: productId, storeId });
    const beklenenStok = data?.expectedStock === undefined || data.expectedStock === null ? null : assertStock(data.expectedStock);

    const saved = await this.unitOfWork.run(async (repos) => {
      await assertCatalogRefs(repos, product);
      const mevcut = await repos.variants.lockProduct(storeId, productId);
      if (product.status === "active") {
        const yayinda = mevcut?.status === "active" ? [mevcut.imageUrl, ...((mevcut.galleryUrls as string[] | null) ?? [])] : [];
        await assertPublishableImages(repos, [product.imageUrl, ...product.galleryUrls], yayinda);
      }
      if (mevcut?.variantGroupId) {
        if (!product.sku) throw new ValidationError("Bu ürün bir varyant; stok kodu boş bırakılamaz.");
        if (await repos.variants.skuTaken(storeId, product.sku, productId)) {
          throw new ConflictError(`"${product.sku}" stok kodu mağazanızda başka bir üründe kullanılıyor; varyantın stok kodu tekil olmalı.`);
        }
      }
      /*
       * Ürün satırı kilitli. Mağaza stok alanına dokunmadıysa güncel stok korunur; dokunduysa ve stok
       * arada değiştiyse yazılmaz. Yoksa form açıkken satılan adet geri gelir ve ürün fazla satılır.
       */
      let stock = product.stock;
      if (mevcut && beklenenStok !== null) {
        const guncel = Number(mevcut.stock);
        if (product.stock === beklenenStok) stock = guncel;
        else if (guncel !== beklenenStok) {
          throw new ConflictError(`Siz düzenlerken stok değişti: şu an ${guncel}. Stok adedini denetleyip yeniden kaydedin.`, {
            reason: "stock_changed",
            currentStock: guncel
          });
        }
      }
      // storeId sorgunun parçası: başka mağazanın ürünü güncellenemez.
      // Formdaki stok elle değiştirildiyse defter "elle düzeltme" yazar.
      await repos.stockMovements.setContext({ reason: "manual_adjustment", referenceType: "product", actorId: context.actorId ?? null });
      const updated = await repos.products.update(storeId, { ...product, stock } as unknown as Row);
      if (!updated) throw new NotFoundError("Ürün bulunamadı.");
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "product.updated",
        resourceType: "product",
        resourceId: productId,
        context
      });
      return updated;
    });

    await this.cache.deleteByPrefix("catalog:");
    return saved;
  }
}

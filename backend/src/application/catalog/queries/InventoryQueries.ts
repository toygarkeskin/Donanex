"use strict";

import { Query, type Handler } from "../../shared/cqrs/Message";
import { NotFoundError, ValidationError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { receiptReference } from "../../../domain/catalog/GoodsReceipt";
import { PURCHASE_ORDER_STATUSES, purchaseOrderReference } from "../../../domain/catalog/PurchaseOrder";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { InventoryReadModel, PurchaseOrderPdf, Row } from "../../shared/contracts";

/*
 * Tedarik sorguları. Alış fiyatı ticari bilgi: ürünü düzenleyebilenler
 * (`catalog:product:write`) görür, yalnızca okuma yetkisi olan görmez.
 */

type Filtre = { page?: unknown; pageSize?: unknown; q?: unknown; supplierId?: unknown };

function sayfa(filters: Filtre) {
  const page = Math.max(1, Number(filters.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(filters.pageSize) || 20));
  return { limit: pageSize, offset: (page - 1) * pageSize, page, pageSize };
}

abstract class StoreQuery extends Query {
  readonly storeId: string;
  readonly filters: Filtre;

  constructor(input?: { storeId?: string; filters?: Filtre }) {
    super();
    this.storeId = input?.storeId as string;
    this.filters = input?.filters ?? {};
  }
}

abstract class InventoryHandler {
  protected readonly readModel: InventoryReadModel;

  constructor({ inventoryReadModel }: { inventoryReadModel: InventoryReadModel }) {
    this.readModel = inventoryReadModel;
  }

  protected yetki(storeId: string, context: UseCaseContext): void {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "catalog:product:write", { storeId });
  }
}

export class ListSuppliersQuery extends StoreQuery {}

export class ListSuppliersHandler extends InventoryHandler implements Handler<ListSuppliersQuery, Row, UseCaseContext> {
  async handle({ storeId }: ListSuppliersQuery, context: UseCaseContext = {}): Promise<Row> {
    this.yetki(storeId, context);
    return { items: await this.readModel.listSuppliers(storeId) };
  }
}

export class ListGoodsReceiptsQuery extends StoreQuery {}

export class ListGoodsReceiptsHandler extends InventoryHandler implements Handler<ListGoodsReceiptsQuery, Row, UseCaseContext> {
  handle({ storeId, filters }: ListGoodsReceiptsQuery, context: UseCaseContext = {}): Promise<Row> {
    this.yetki(storeId, context);
    const q = typeof filters.q === "string" && filters.q.trim() ? filters.q.trim().slice(0, 100) : undefined;
    const supplierId =
      typeof filters.supplierId === "string" && filters.supplierId ? requireUuid(filters.supplierId, "Tedarikçi") : undefined;
    return this.readModel.listReceipts(storeId, { ...sayfa(filters), q, supplierId });
  }
}

export class GetGoodsReceiptQuery extends Query {
  readonly storeId: string;
  readonly receiptRef: unknown;

  constructor(input?: { storeId?: string; receiptRef?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.receiptRef = input?.receiptRef;
  }
}

export class GetGoodsReceiptHandler extends InventoryHandler implements Handler<GetGoodsReceiptQuery, Row, UseCaseContext> {
  async handle({ storeId, receiptRef }: GetGoodsReceiptQuery, context: UseCaseContext = {}): Promise<Row> {
    this.yetki(storeId, context);
    const kayit = await this.readModel.getReceipt(storeId, receiptReference(receiptRef));
    if (!kayit) throw new NotFoundError("Mal kabul kaydı bulunamadı.");
    return kayit;
  }
}

export class GetProductCostHistoryQuery extends Query {
  readonly storeId: string;
  readonly productId: string;
  readonly filters: Filtre;

  constructor(input?: { storeId?: string; productId?: string; filters?: Filtre }) {
    super();
    this.storeId = input?.storeId as string;
    this.productId = input?.productId as string;
    this.filters = input?.filters ?? {};
  }
}

export class GetProductCostHistoryHandler
  extends InventoryHandler
  implements Handler<GetProductCostHistoryQuery, Row, UseCaseContext>
{
  async handle({ storeId, productId, filters }: GetProductCostHistoryQuery, context: UseCaseContext = {}): Promise<Row> {
    this.yetki(storeId, context);
    requireUuid(productId, "Ürün numarası");
    const sonuc = await this.readModel.productCostHistory(storeId, productId, sayfa(filters));
    if (!sonuc) throw new NotFoundError("Ürün bulunamadı.");
    return sonuc;
  }
}

export class GetProductPriceHistoryQuery extends Query {
  readonly storeId: string;
  readonly productId: string;
  readonly filters: Filtre;

  constructor(input?: { storeId?: string; productId?: string; filters?: Filtre }) {
    super();
    this.storeId = input?.storeId as string;
    this.productId = input?.productId as string;
    this.filters = input?.filters ?? {};
  }
}

/** Satış fiyatı geçmişi: yalnızca kendi mağazanın ürünü (yetki + storeId sorgunun parçası). */
export class GetProductPriceHistoryHandler
  extends InventoryHandler
  implements Handler<GetProductPriceHistoryQuery, Row, UseCaseContext>
{
  async handle({ storeId, productId, filters }: GetProductPriceHistoryQuery, context: UseCaseContext = {}): Promise<Row> {
    this.yetki(storeId, context);
    requireUuid(productId, "Ürün numarası");
    const sonuc = await this.readModel.productPriceHistory(storeId, productId, sayfa(filters));
    if (!sonuc) throw new NotFoundError("Ürün bulunamadı.");
    return sonuc;
  }
}

export class ListReorderSuggestionsQuery extends Query {
  readonly storeId: string;
  readonly threshold: unknown;
  constructor(input?: { storeId?: string; threshold?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.threshold = input?.threshold;
  }
}

/** Kritik stok satın alma önerisi. Eşik verilmezse 5; 0–1000 arası tam sayı. Maliyet içerdiği için yazma yetkisi ister. */
export class ListReorderSuggestionsHandler
  extends InventoryHandler
  implements Handler<ListReorderSuggestionsQuery, Row, UseCaseContext>
{
  async handle({ storeId, threshold }: ListReorderSuggestionsQuery, context: UseCaseContext = {}): Promise<Row> {
    this.yetki(storeId, context);
    const ham = threshold === undefined || threshold === "" ? 5 : Number(threshold);
    if (!Number.isInteger(ham) || ham < 0 || ham > 1000) throw new ValidationError("Eşik 0 ile 1000 arasında tam sayı olmalı.");
    return { threshold: ham, items: await this.readModel.reorderSuggestions(storeId, ham) };
  }
}

export class GetSupplierPerformanceQuery extends StoreQuery {}

export class GetSupplierPerformanceHandler
  extends InventoryHandler
  implements Handler<GetSupplierPerformanceQuery, Row, UseCaseContext>
{
  async handle({ storeId }: GetSupplierPerformanceQuery, context: UseCaseContext = {}): Promise<Row> {
    this.yetki(storeId, context);
    return { items: await this.readModel.supplierPerformance(storeId) };
  }
}

export class ListPurchaseOrdersQuery extends StoreQuery {}

export class ListPurchaseOrdersHandler extends InventoryHandler implements Handler<ListPurchaseOrdersQuery, Row, UseCaseContext> {
  handle({ storeId, filters }: ListPurchaseOrdersQuery, context: UseCaseContext = {}): Promise<Row> {
    this.yetki(storeId, context);
    const durum = typeof (filters as { status?: unknown }).status === "string" ? String((filters as { status?: unknown }).status) : undefined;
    if (durum && !(PURCHASE_ORDER_STATUSES as readonly string[]).includes(durum)) throw new ValidationError("Durum geçersiz.");
    const supplierId =
      typeof filters.supplierId === "string" && filters.supplierId ? requireUuid(filters.supplierId, "Tedarikçi") : undefined;
    return this.readModel.listPurchaseOrders(storeId, { ...sayfa(filters), status: durum, supplierId });
  }
}

export class GetPurchaseOrderQuery extends Query {
  readonly storeId: string;
  readonly orderRef: unknown;
  constructor(input?: { storeId?: string; orderRef?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.orderRef = input?.orderRef;
  }
}

export class GetPurchaseOrderPdfQuery extends Query {
  readonly storeId: string;
  readonly orderId: unknown;
  constructor(input?: { storeId?: string; orderId?: unknown }) {
    super();
    this.storeId = input?.storeId as string;
    this.orderId = input?.orderId;
  }
}

/** Siparişin PDF'i (indirme). Gönderilen e-postadaki ekle aynı çıktı. */
export class GetPurchaseOrderPdfHandler extends InventoryHandler implements Handler<GetPurchaseOrderPdfQuery, { reference: string; pdf: Buffer }, UseCaseContext> {
  private readonly pdf: PurchaseOrderPdf;
  constructor(deps: { inventoryReadModel: InventoryReadModel; purchaseOrderPdf: PurchaseOrderPdf }) {
    super(deps);
    this.pdf = deps.purchaseOrderPdf;
  }

  async handle({ storeId, orderId }: GetPurchaseOrderPdfQuery, context: UseCaseContext = {}) {
    this.yetki(storeId, context);
    const id = requireUuid(String(orderId ?? ""), "Sipariş numarası");
    const siparis = await this.readModel.purchaseOrderForMail(storeId, id);
    if (!siparis) throw new NotFoundError("Satın alma siparişi bulunamadı.");
    return { reference: siparis.reference as string, pdf: await this.pdf.render(siparis as never) };
  }
}

export class GetPurchaseOrderHandler extends InventoryHandler implements Handler<GetPurchaseOrderQuery, Row, UseCaseContext> {
  async handle({ storeId, orderRef }: GetPurchaseOrderQuery, context: UseCaseContext = {}): Promise<Row> {
    this.yetki(storeId, context);
    const siparis = await this.readModel.getPurchaseOrder(storeId, purchaseOrderReference(orderRef));
    if (!siparis) throw new NotFoundError("Satın alma siparişi bulunamadı.");
    return siparis;
  }
}

"use strict";

import type { RouteContext } from "../types";
import type { ProductDeleteResult, ProductImportResult, Sonuc, StoreMemberResult } from "../support/results";

import { yol } from "../support/params";
import { Router, raw, type Request } from "express";
import {
  CreateProductCommand,
  UpdateProductCommand,
  SetProductStatusCommand,
  DeleteProductCommand,
  ImportProductsCommand,
  UploadProductImageCommand,
  AddStoreCategoryCommand,
  AddStoreBrandCommand,
  ListStoreProductsQuery,
  GetStoreProductQuery,
  ListStockMovementsQuery,
  CreateSupplierCommand,
  SetSupplierActiveCommand,
  RecordGoodsReceiptCommand,
  ListSuppliersQuery,
  ListGoodsReceiptsQuery,
  GetGoodsReceiptQuery,
  GetProductCostHistoryQuery,
  GetProductPriceHistoryQuery,
  ListReorderSuggestionsQuery,
  GetSupplierPerformanceQuery,
  ListPurchaseOrdersQuery,
  GetPurchaseOrderQuery,
  GetPurchaseOrderPdfQuery,
  CreatePurchaseOrderCommand,
  ApprovePurchaseOrderCommand,
  SetPurchaseOrderApprovalThresholdCommand,
  SendPurchaseOrderCommand,
  UpdatePurchaseOrderCommand,
  SetPurchaseOrderStatusCommand,
  GetProductVariantsQuery,
  BulkUpdatePricesCommand,
  CreateVariantGroupCommand,
  AddVariantCommand,
  SetProductVariantCommand
} from "../../../application/catalog";
import {
  ListStoreOrdersQuery,
  GetStoreOrderQuery,
  UpdatePackageStatusCommand,
  UpdatePackageShippingCommand,
  ListStoreReturnsQuery,
  GetStoreReturnQuery,
  DecideReturnCommand,
  CompleteReturnCommand,
  ListStoreWarrantyClaimsQuery,
  GetStoreWarrantyClaimQuery,
  DecideWarrantyClaimCommand,
  ResolveWarrantyClaimCommand,
  CreateCouponCommand,
  SetCouponActiveCommand,
  ListStoreCouponsQuery,
  GetStoreReconciliationQuery,
  GetStoreAnalyticsQuery
} from "../../../application/ordering";
import {
  GetStoreForMemberQuery,
  UpdateStoreCommand,
  RegisterSubMerchantCommand,
  ListStoreMembersQuery,
  ManageStoreMemberCommand
} from "../../../application/stores";
import {
  ListTicketsQuery,
  GetTicketQuery,
  ReplyToTicketCommand,
  AddTicketAttachmentCommand,
  GetTicketAttachmentQuery
} from "../../../application/support";
import { ekGovdesi, ekGovdesiYoksa, dosyaAdi, ekiGonder } from "../support/ekler";
import {
  ListNotificationsQuery,
  CountUnreadNotificationsQuery,
  MarkNotificationReadCommand,
  MarkAllNotificationsReadCommand
} from "../../../application/notifications";
import { GetDashboardQuery } from "../../../application/system";
import { ListStoreReviewsQuery, ReplyToReviewCommand } from "../../../application/feedback";
import { requireAuth, requirePermission } from "../middleware/authenticate";
import { registerMediaRoutes } from "./media.routes";

const PO_MESAJ: Record<string, string> = {
  ordered: "Sipariş tedarikçiye verildi olarak işaretlendi.",
  cancelled: "Sipariş iptal edildi.",
  received: "Sipariş kapatıldı; gelmeyen adetler beklenmiyor."
};

/**
 * Mağaza paneli. Her uç mağazaya göre kapsamlıdır: yetki denetimi
 * "bu kişi BU mağazada şunu yapabilir mi?" sorusunu sorar, böylece bir mağaza
 * sahibi başka bir mağazanın verisine hiçbir yoldan erişemez.
 */
export function storePanelRoutes({
  commands,
  queries,
  limiters
}: Pick<RouteContext, "commands" | "queries" | "limiters">): Router {
  const router = Router();
  /** Yetki hep MAĞAZA kapsamında sorulur: başka mağazanın verisine yol yok. */
  const inStore = (req: Request) => ({ storeId: yol(req, "storeId") });
  const may = (permission: string) => requirePermission(permission, inStore);

  router.use(requireAuth);

  // Medya kütüphanesi: mağaza kapsamı (yalnız kendi mağazasının medyası).
  registerMediaRoutes(
    router,
    { commands, queries },
    { storeIdOf: (req) => yol(req, "storeId"), may, uploadLimiter: limiters.mediaUpload },
    "/:storeId/media"
  );

  // Ürün yorumları: yalnız kendi ürünlerinin yorumu; yanıt verir, silemez.
  router.get("/:storeId/reviews", may("review:read"), async (req, res) => {
    res.json(await queries.ask(new ListStoreReviewsQuery({ storeId: yol(req, "storeId"), filters: req.query }), req.context()));
  });

  router.post("/:storeId/reviews/:reviewId/reply", may("review:reply"), async (req, res) => {
    const yanit = await commands.execute<Sonuc>(
      new ReplyToReviewCommand({ storeId: yol(req, "storeId"), reviewId: yol(req, "reviewId"), body: req.body?.body }),
      req.context()
    );
    res.status(201).json(yanit);
  });

  router.get("/:storeId", may("store:read"), async (req, res) => {
    res.json(await queries.ask(new GetStoreForMemberQuery({ storeId: yol(req, "storeId") }), req.context()));
  });

  router.put("/:storeId", may("store:write"), async (req, res) => {
    const store = await commands.execute<Sonuc>(
      new UpdateStoreCommand({ storeId: yol(req, "storeId"), data: req.body }),
      req.context()
    );
    res.json({ ...store, message: "Mağaza bilgileri güncellendi." });
  });

  /**
   * Ödeme hesabı (iyzico pazaryeri alt üye işyeri). IBAN ve kimlik/vergi
   * numarası yalnızca sağlayıcıya gider, saklanmaz. Mağaza sahibi yapar.
   */
  router.post("/:storeId/payout-account", may("store:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new RegisterSubMerchantCommand({ storeId: yol(req, "storeId"), data: req.body }),
      req.context()
    );
    res.status(201).json({ ...sonuc, message: "Ödeme hesabı kaydedildi." });
  });

  router.get("/:storeId/dashboard", may("order:read"), async (req, res) => {
    res.json(await queries.ask(new GetDashboardQuery({ scope: "store", storeId: yol(req, "storeId") }), req.context()));
  });

  /* ----- ürünler ----- */

  // Ürünün stok hareket defteri (en yenisi önce) ve mutabakat toplamı.
  router.get("/:storeId/products/:productId/stock-movements", may("catalog:product:read"), async (req, res) => {
    res.json(
      await queries.ask(
        new ListStockMovementsQuery({ storeId: yol(req, "storeId"), productId: yol(req, "productId"), filters: req.query }),
        req.context()
      )
    );
  });

  router.get("/:storeId/products", may("catalog:product:read"), async (req, res) => {
    res.json(
      await queries.ask(
        new ListStoreProductsQuery({ storeId: yol(req, "storeId"), filters: req.query }),
        req.context()
      )
    );
  });

  // Düzenleme formu tek ürünü doğrudan ister: liste en çok 100 kayıt döndürdüğü için
  // 100'den fazla ürünü olan mağazada eski ürünler listeden bulunamıyordu.
  router.get("/:storeId/products/:productId", may("catalog:product:read"), async (req, res) => {
    res.json(
      await queries.ask(
        new GetStoreProductQuery({ storeId: yol(req, "storeId"), productId: yol(req, "productId") }),
        req.context()
      )
    );
  });

  router.post("/:storeId/products", may("catalog:product:write"), async (req, res) => {
    const product = await commands.execute<Sonuc>(
      new CreateProductCommand({ storeId: yol(req, "storeId"), data: req.body }),
      req.context()
    );
    res.status(201).json({ ...product, message: "Ürün eklendi." });
  });

  router.post("/:storeId/products/bulk", may("catalog:product:write"), async (req, res) => {
    const result = await commands.execute<ProductImportResult>(
      new ImportProductsCommand({ storeId: yol(req, "storeId"), rows: req.body?.products }),
      req.context()
    );
    res.status(201).json({
      ...result,
      message: `${result.count} ürün taslak olarak içe aktarıldı. Gözden geçirip yayınlayabilirsiniz.`
    });
  });

  /*
   * Ürün görseli yükleme.
   *
   * Gövde HAM ikili veridir, multipart değil: tek dosya için multipart hem
   * fazladan bir ayrıştırıcı bağımlılığı hem de fazladan bir saldırı yüzeyi
   * demekti. Tarayıcı File nesnesini doğrudan gövdeye koyar.
   *
   * Content-Type allowlist'i burada yalnızca kapıyı daraltır; dosyanın
   * gerçekte ne olduğuna LocalFileStorage baytlara bakarak karar verir.
   */
  router.post(
    "/:storeId/gorseller",
    may("catalog:product:write"),
    limiters.mediaUpload,
    raw({ type: ["image/png", "image/jpeg", "image/webp"], limit: "2mb" }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body)) {
        return res.status(415).json({
          error: "unsupported_media_type",
          message: "Görsel PNG, JPEG ya da WebP olmalı ve ham veri olarak gönderilmeli."
        });
      }
      const result = await commands.execute(
        new UploadProductImageCommand({ storeId: yol(req, "storeId"), content: req.body }),
        req.context()
      );
      res.status(201).json(result);
    }
  );

  /*
   * Ürün formundan yeni kategori ("RAM" listede yoksa). Aynı adla kategori
   * varsa yenisi açılmaz, mevcut olan döner: 200. Yeni açıldıysa 201.
   */
  router.post("/:storeId/categories", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<{ category: unknown; created: boolean }>(
      new AddStoreCategoryCommand({ storeId: yol(req, "storeId"), name: req.body?.name }),
      req.context()
    );
    res.status(sonuc.created ? 201 : 200).json(sonuc);
  });

  /* Ürün formundan yeni marka ("Kingston" listede yoksa); kategorideki gibi bul ya da oluştur. */
  router.post("/:storeId/brands", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<{ brand: unknown; created: boolean }>(
      new AddStoreBrandCommand({ storeId: yol(req, "storeId"), name: req.body?.name }),
      req.context()
    );
    res.status(sonuc.created ? 201 : 200).json(sonuc);
  });

  // Seçilen ürünlerin fiyatını yüzdeyle değiştirir: { productIds: [...], percent: -10 }. Hepsi ya da hiçbiri.
  router.post("/:storeId/products/bulk-price", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new BulkUpdatePricesCommand({ storeId: yol(req, "storeId"), productIds: req.body?.productIds, percent: req.body?.percent }),
      req.context()
    );
    res.json({ ...sonuc, message: `${sonuc.count} ürünün fiyatı güncellendi.` });
  });

  router.put("/:storeId/products/:productId", may("catalog:product:write"), async (req, res) => {
    const product = await commands.execute<Sonuc>(
      new UpdateProductCommand({
        storeId: yol(req, "storeId"),
        productId: yol(req, "productId"),
        data: req.body
      }),
      req.context()
    );
    res.json({ ...product, message: "Ürün güncellendi." });
  });

  router.patch("/:storeId/products/:productId/status", may("catalog:product:write"), async (req, res) => {
    const product = await commands.execute(
      new SetProductStatusCommand({
        storeId: yol(req, "storeId"),
        productId: yol(req, "productId"),
        status: req.body?.status
      }),
      req.context()
    );
    res.json(product);
  });

  router.delete("/:storeId/products/:productId", may("catalog:product:delete"), async (req, res) => {
    const result = await commands.execute<ProductDeleteResult>(
      new DeleteProductCommand({ storeId: yol(req, "storeId"), productId: yol(req, "productId") }),
      req.context()
    );
    res.json({
      ...result,
      message: result.archived
        ? "Ürün geçmiş siparişlerde ya da mal kabulde geçtiği için silinmedi, arşive alındı."
        : "Ürün silindi."
    });
  });

  /* ----- siparişler ----- */

  router.get("/:storeId/orders", may("order:read"), async (req, res) => {
    res.json(
      await queries.ask(
        new ListStoreOrdersQuery({ storeId: yol(req, "storeId"), filters: req.query }),
        req.context()
      )
    );
  });

  router.get("/:storeId/orders/:packageId", may("order:read"), async (req, res) => {
    res.json(
      await queries.ask(
        new GetStoreOrderQuery({ storeId: yol(req, "storeId"), packageId: yol(req, "packageId") }),
        req.context()
      )
    );
  });

  router.patch("/:storeId/orders/:packageId/status", may("order:fulfil"), async (req, res) => {
    const result = await commands.execute<Sonuc>(
      new UpdatePackageStatusCommand({
        storeId: yol(req, "storeId"),
        packageId: yol(req, "packageId"),
        status: req.body?.status
      }),
      req.context()
    );
    res.json({ ...result, message: "Paket durumu güncellendi." });
  });

  router.patch("/:storeId/orders/:packageId/shipping", may("order:fulfil"), async (req, res) => {
    const result = await commands.execute<Sonuc>(
      new UpdatePackageShippingCommand({
        storeId: yol(req, "storeId"),
        packageId: yol(req, "packageId"),
        data: req.body
      }),
      req.context()
    );
    res.json({ ...result, message: "Kargo bilgileri kaydedildi." });
  });

  /* ----- varyantlar ----- */

  router.get("/:storeId/products/:productId/variants", may("catalog:product:read"), async (req, res) => {
    res.json(
      await queries.ask(new GetProductVariantsQuery({ storeId: yol(req, "storeId"), productId: yol(req, "productId") }), req.context())
    );
  });

  // Ürünü varyantlı yapar: { name, axes: ["Kapasite"], options: { Kapasite: "16 GB" } }
  router.post("/:storeId/products/:productId/variant-group", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new CreateVariantGroupCommand({ storeId: yol(req, "storeId"), productId: yol(req, "productId"), data: req.body }),
      req.context()
    );
    res.status(201).json({ ...sonuc, message: "Varyant grubu oluşturuldu." });
  });

  // Gruptaki üründen yeni varyant: { options, sku, price?, stock? }
  router.post("/:storeId/products/:productId/variants", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new AddVariantCommand({ storeId: yol(req, "storeId"), productId: yol(req, "productId"), data: req.body }),
      req.context()
    );
    res.status(201).json({ ...sonuc, message: "Varyant eklendi." });
  });

  // Gruba al / seçeneği değiştir: { groupId, options }; gruptan çıkar: { groupId: null }
  router.put("/:storeId/products/:productId/variant", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new SetProductVariantCommand({ storeId: yol(req, "storeId"), productId: yol(req, "productId"), data: req.body }),
      req.context()
    );
    res.json({ ...sonuc, message: sonuc.variantGroupId ? "Varyant güncellendi." : "Ürün varyant grubundan çıkarıldı." });
  });

  /* ----- tedarik: tedarikçiler, mal kabul, alış fiyatı ----- */

  router.get("/:storeId/suppliers", may("catalog:product:write"), async (req, res) => {
    res.json(await queries.ask(new ListSuppliersQuery({ storeId: yol(req, "storeId") }), req.context()));
  });

  router.post("/:storeId/suppliers", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(new CreateSupplierCommand({ storeId: yol(req, "storeId"), data: req.body }), req.context());
    res.status(201).json({ ...sonuc, message: "Tedarikçi eklendi." });
  });

  router.patch("/:storeId/suppliers/:supplierId", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new SetSupplierActiveCommand({ storeId: yol(req, "storeId"), supplierId: yol(req, "supplierId"), active: req.body?.active }),
      req.context()
    );
    res.json({ ...sonuc, message: sonuc.active ? "Tedarikçi etkinleştirildi." : "Tedarikçi pasife alındı." });
  });

  router.get("/:storeId/goods-receipts", may("catalog:product:write"), async (req, res) => {
    res.json(await queries.ask(new ListGoodsReceiptsQuery({ storeId: yol(req, "storeId"), filters: req.query }), req.context()));
  });

  router.post("/:storeId/goods-receipts", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new RecordGoodsReceiptCommand({ storeId: yol(req, "storeId"), data: req.body }),
      req.context()
    );
    res.status(201).json({ ...sonuc, message: "Mal kabul kaydedildi; stok güncellendi." });
  });

  router.get("/:storeId/goods-receipts/:receiptRef", may("catalog:product:write"), async (req, res) => {
    res.json(
      await queries.ask(new GetGoodsReceiptQuery({ storeId: yol(req, "storeId"), receiptRef: yol(req, "receiptRef") }), req.context())
    );
  });

  /* ----- satın alma siparişi: taslak → verildi → alındı (mal kabulle) ----- */

  router.get("/:storeId/purchase-orders", may("catalog:product:write"), async (req, res) => {
    res.json(await queries.ask(new ListPurchaseOrdersQuery({ storeId: yol(req, "storeId"), filters: req.query }), req.context()));
  });

  router.post("/:storeId/purchase-orders", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(new CreatePurchaseOrderCommand({ storeId: yol(req, "storeId"), data: req.body }), req.context());
    res.status(201).json({ ...sonuc, message: "Satın alma siparişi taslak olarak kaydedildi." });
  });

  router.get("/:storeId/purchase-orders/:orderRef", may("catalog:product:write"), async (req, res) => {
    res.json(await queries.ask(new GetPurchaseOrderQuery({ storeId: yol(req, "storeId"), orderRef: yol(req, "orderRef") }), req.context()));
  });

  router.get("/:storeId/purchase-orders/:orderId/pdf", may("catalog:product:write"), async (req, res) => {
    const sonuc = await queries.ask<{ reference: string; pdf: Buffer }>(
      new GetPurchaseOrderPdfQuery({ storeId: yol(req, "storeId"), orderId: yol(req, "orderId") }),
      req.context()
    );
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${sonuc.reference}.pdf"`);
    res.send(sonuc.pdf);
  });

  router.put("/:storeId/purchase-orders/:orderId", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new UpdatePurchaseOrderCommand({ storeId: yol(req, "storeId"), orderId: yol(req, "orderId"), data: req.body }),
      req.context()
    );
    res.json({ ...sonuc, message: "Taslak sipariş güncellendi." });
  });

  router.post("/:storeId/purchase-orders/:orderId/status", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new SetPurchaseOrderStatusCommand({ storeId: yol(req, "storeId"), orderId: yol(req, "orderId"), status: req.body?.status }),
      req.context()
    );
    res.json({ ...sonuc, message: PO_MESAJ[sonuc.status as string] });
  });

  router.post("/:storeId/purchase-orders/:orderId/approve", may("catalog:product:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(new ApprovePurchaseOrderCommand({ storeId: yol(req, "storeId"), orderId: yol(req, "orderId") }), req.context());
    res.json({ ...sonuc, message: "Sipariş onaylandı." });
  });

  router.post("/:storeId/purchase-orders/:orderId/send", may("catalog:product:write"), limiters.supplierMail, async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new SendPurchaseOrderCommand({ storeId: yol(req, "storeId"), orderId: yol(req, "orderId"), email: req.body?.email }),
      req.context()
    );
    res.json({ ...sonuc, message: "Sipariş tedarikçiye e-postayla gönderildi." });
  });

  router.put("/:storeId/purchase-order-approval-threshold", may("store:write"), async (req, res) => {
    res.json(
      await commands.execute<Sonuc>(
        new SetPurchaseOrderApprovalThresholdCommand({ storeId: yol(req, "storeId"), threshold: req.body?.threshold }),
        req.context()
      )
    );
  });

  router.get("/:storeId/reorder-suggestions", may("catalog:product:write"), async (req, res) => {
    res.json(await queries.ask(new ListReorderSuggestionsQuery({ storeId: yol(req, "storeId"), threshold: req.query.esik }), req.context()));
  });

  router.get("/:storeId/supplier-performance", may("catalog:product:write"), async (req, res) => {
    res.json(await queries.ask(new GetSupplierPerformanceQuery({ storeId: yol(req, "storeId") }), req.context()));
  });

  router.get("/:storeId/products/:productId/price-history", may("catalog:product:write"), async (req, res) => {
    res.json(
      await queries.ask(
        new GetProductPriceHistoryQuery({ storeId: yol(req, "storeId"), productId: yol(req, "productId"), filters: req.query }),
        req.context()
      )
    );
  });

  router.get("/:storeId/products/:productId/cost-history", may("catalog:product:write"), async (req, res) => {
    res.json(
      await queries.ask(
        new GetProductCostHistoryQuery({ storeId: yol(req, "storeId"), productId: yol(req, "productId"), filters: req.query }),
        req.context()
      )
    );
  });

  /* ----- analitik ----- */

  router.get("/:storeId/analytics", may("order:read"), async (req, res) => {
    res.json(await queries.ask(new GetStoreAnalyticsQuery({ storeId: yol(req, "storeId"), days: req.query.days }), req.context()));
  });

  /* ----- mutabakat ----- */

  router.get("/:storeId/reconciliation", may("order:refund"), async (req, res) => {
    res.json(
      await queries.ask(new GetStoreReconciliationQuery({ storeId: yol(req, "storeId"), filters: req.query }), req.context())
    );
  });

  /* ----- kuponlar ----- */

  router.get("/:storeId/coupons", may("store:read"), async (req, res) => {
    res.json(await queries.ask(new ListStoreCouponsQuery({ storeId: yol(req, "storeId"), filters: req.query }), req.context()));
  });

  router.post("/:storeId/coupons", may("store:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new CreateCouponCommand({ storeId: yol(req, "storeId"), data: req.body }),
      req.context()
    );
    res.status(201).json({ ...sonuc, message: "Kupon oluşturuldu." });
  });

  router.patch("/:storeId/coupons/:couponId", may("store:write"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new SetCouponActiveCommand({ storeId: yol(req, "storeId"), couponId: yol(req, "couponId"), active: req.body?.active }),
      req.context()
    );
    res.json({ ...sonuc, message: sonuc.active ? "Kupon açıldı." : "Kupon kapatıldı." });
  });

  /* ----- iadeler ----- */

  router.get("/:storeId/returns", may("order:read"), async (req, res) => {
    res.json(
      await queries.ask(new ListStoreReturnsQuery({ storeId: yol(req, "storeId"), filters: req.query }), req.context())
    );
  });

  router.get("/:storeId/returns/:returnRef", may("order:read"), async (req, res) => {
    res.json(
      await queries.ask(
        new GetStoreReturnQuery({ storeId: yol(req, "storeId"), returnRef: yol(req, "returnRef") }),
        req.context()
      )
    );
  });

  router.post("/:storeId/returns/:returnRef/decision", may("order:refund"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new DecideReturnCommand({
        storeId: yol(req, "storeId"),
        returnRef: yol(req, "returnRef"),
        decision: req.body?.decision,
        note: req.body?.note
      }),
      req.context()
    );
    res.json({ ...sonuc, message: sonuc.status === "approved" ? "İade onaylandı." : "İade reddedildi." });
  });

  router.post("/:storeId/returns/:returnRef/complete", may("order:refund"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new CompleteReturnCommand({ storeId: yol(req, "storeId"), returnRef: yol(req, "returnRef"), items: req.body?.items }),
      req.context()
    );
    res.json({ ...sonuc, message: "İade tamamlandı; para iadesi kaydedildi." });
  });

  /* ----- garanti ----- */

  router.get("/:storeId/warranty-claims", may("order:read"), async (req, res) => {
    res.json(
      await queries.ask(new ListStoreWarrantyClaimsQuery({ storeId: yol(req, "storeId"), filters: req.query }), req.context())
    );
  });

  router.get("/:storeId/warranty-claims/:claimRef", may("order:read"), async (req, res) => {
    res.json(
      await queries.ask(
        new GetStoreWarrantyClaimQuery({ storeId: yol(req, "storeId"), claimRef: yol(req, "claimRef") }),
        req.context()
      )
    );
  });

  router.post("/:storeId/warranty-claims/:claimRef/decision", may("order:refund"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new DecideWarrantyClaimCommand({
        storeId: yol(req, "storeId"),
        claimRef: yol(req, "claimRef"),
        decision: req.body?.decision,
        note: req.body?.note
      }),
      req.context()
    );
    res.json({ ...sonuc, message: sonuc.status === "approved" ? "Garanti talebi kabul edildi." : "Garanti talebi reddedildi." });
  });

  router.post("/:storeId/warranty-claims/:claimRef/resolve", may("order:refund"), async (req, res) => {
    const sonuc = await commands.execute<Sonuc>(
      new ResolveWarrantyClaimCommand({ storeId: yol(req, "storeId"), claimRef: yol(req, "claimRef"), data: req.body }),
      req.context()
    );
    res.json({ ...sonuc, message: "Garanti talebi sonuçlandı." });
  });

  /* ----- çalışanlar ----- */

  router.get("/:storeId/members", may("store:member:manage"), async (req, res) => {
    res.json({
      items: await queries.ask(new ListStoreMembersQuery({ storeId: yol(req, "storeId") }), req.context())
    });
  });

  router.post("/:storeId/members", may("store:member:manage"), async (req, res) => {
    const result = await commands.execute<StoreMemberResult>(
      new ManageStoreMemberCommand({
        storeId: yol(req, "storeId"),
        email: req.body?.email,
        roleCode: req.body?.roleCode,
        remove: req.body?.remove === true
      }),
      req.context()
    );
    res.json({ ...result, message: result.removed ? "Çalışan çıkarıldı." : "Çalışan eklendi." });
  });

  /* ----- destek ----- */

  router.get("/:storeId/tickets", may("support:read"), async (req, res) => {
    res.json(
      await queries.ask(
        new ListTicketsQuery({ scope: "store", storeId: yol(req, "storeId"), filters: req.query }),
        req.context()
      )
    );
  });

  router.get("/:storeId/tickets/:ticketId", may("support:read"), async (req, res) => {
    res.json(
      await queries.ask(
        new GetTicketQuery({ scope: "store", storeId: yol(req, "storeId"), ticketId: yol(req, "ticketId") }),
        req.context()
      )
    );
  });

  router.put("/:storeId/tickets/:ticketId", may("support:respond"), async (req, res) => {
    const result = await commands.execute<Sonuc>(
      new ReplyToTicketCommand({
        ticketId: yol(req, "ticketId"),
        storeId: yol(req, "storeId"),
        data: req.body
      }),
      req.context()
    );
    res.json({ ...result, message: "Talep güncellendi." });
  });

  router.post("/:storeId/tickets/:ticketId/ekler", may("support:respond"), ekGovdesi, async (req, res) => {
    if (ekGovdesiYoksa(req, res)) return;
    const ek = await commands.execute(
      new AddTicketAttachmentCommand({
        scope: "store",
        storeId: yol(req, "storeId"),
        ticketId: yol(req, "ticketId"),
        originalName: dosyaAdi(req),
        content: req.body
      }),
      req.context()
    );
    res.status(201).json(ek);
  });

  router.get("/:storeId/tickets/:ticketId/ekler/:ekId", may("support:read"), async (req, res) => {
    ekiGonder(
      res,
      await queries.ask(
        new GetTicketAttachmentQuery({
          scope: "store",
          storeId: yol(req, "storeId"),
          ticketId: yol(req, "ticketId"),
          attachmentId: yol(req, "ekId")
        }),
        req.context()
      )
    );
  });

  /* ----- bildirimler -----
     Mağazanın kutusu; o mağazanın paneline erişen herkes aynı kutuyu görür
     ve okundu işareti de ortaktır. Bilinçli: iki çalışan aynı siparişi iki
     kez hazırlamaya başlamasın diye bildirim "biri ilgilendi" bilgisini
     taşıyor. */

  router.get("/:storeId/notifications", may("notification:read"), async (req, res) => {
    res.json(
      await queries.ask(
        new ListNotificationsQuery({ feed: "store", storeId: yol(req, "storeId"), filters: req.query }),
        req.context()
      )
    );
  });

  router.get("/:storeId/notifications/unread-count", may("notification:read"), async (req, res) => {
    res.json(
      await queries.ask(
        new CountUnreadNotificationsQuery({ feed: "store", storeId: yol(req, "storeId") }),
        req.context()
      )
    );
  });

  router.post("/:storeId/notifications/:notificationId/read", may("notification:read"), async (req, res) => {
    res.json(
      await commands.execute(
        new MarkNotificationReadCommand({
          feed: "store",
          storeId: yol(req, "storeId"),
          notificationId: yol(req, "notificationId")
        }),
        req.context()
      )
    );
  });

  router.post("/:storeId/notifications/read-all", may("notification:read"), async (req, res) => {
    res.json(
      await commands.execute(
        new MarkAllNotificationsReadCommand({ feed: "store", storeId: yol(req, "storeId") }),
        req.context()
      )
    );
  });

  return router;
}

module.exports = { storePanelRoutes };

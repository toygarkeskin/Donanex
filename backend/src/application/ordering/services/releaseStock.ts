"use strict";

import {
  OrderStatus,
  PackageStatus,
  releasesStock,
  assertPackageTransition,
  deriveOrderStatus,
  type OrderStatusKind,
  type PackageStatusKind
} from "../../../domain/ordering/OrderStatus";
import type { Repositories, Row } from "../../shared/contracts";
import { setOrderStatus } from "./setOrderStatus";

/**
 * Paket durumunu değiştirir ve gerekiyorsa ayrılan stoğu AYNI transaction
 * içinde iade eder.
 *
 * Kurallar:
 *  - Stok yalnızca bir kez iade edilir (paketin stock_released işareti).
 *  - Stoğu iade edilmiş paket yeniden aktif bir duruma alınamaz; aksi halde
 *    aynı stok ikinci kez satılabilirdi.
 *  - Ödemesi alınmış siparişte iptal edilen paketin ödenen tutarının kalanı
 *    için "cancellation" türünde para iadesi kaydı yazılır (önceden yazılmıyor,
 *    para alınmış ama defterde iadesi görünmüyordu).
 *  - Siparişin genel durumu paketlerden türetilir.
 */
export async function changePackageStatus(
  repos: Repositories,
  { order, pkg, status }: { order: Row; pkg: Row; status: PackageStatusKind }
): Promise<Row> {
  if (pkg.status === status) return pkg;

  assertPackageTransition(pkg.status, status);
  const updated = await repos.orders.setPackageStatus(pkg.id, status);

  if (status === PackageStatus.CANCELLED && order.status === OrderStatus.PAID) {
    const odenen = Number(pkg.subtotalCents) - Number(pkg.discountCents ?? 0);
    const kalan = odenen - (await repos.returns.refundedCents(pkg.id));
    if (kalan > 0) {
      await repos.returns.recordRefund({
        orderId: order.id,
        packageId: pkg.id,
        returnId: null,
        amountCents: kalan,
        kind: "cancellation"
      });
    }
  }

  if (releasesStock(status) && !pkg.stockReleased) {
    await repos.stockMovements.setContext({ reason: "order_cancelled", referenceType: "order", reference: order.orderNumber ?? order.id });
    const items = await repos.orders.listPackageItems(pkg.id);
    for (const item of items) {
      await repos.products.increaseStock(item.productId, item.quantity);
    }
    await repos.orders.markPackageStockReleased(pkg.id);
  }

  const statuses = (await repos.orders.listPackageStatuses(order.id)) as PackageStatusKind[];
  const nextOrderStatus = deriveOrderStatus(order.status as OrderStatusKind, statuses);
  if (nextOrderStatus !== order.status) {
    await setOrderStatus(repos, order, nextOrderStatus);
  }

  return { ...updated, orderStatus: nextOrderStatus };
}

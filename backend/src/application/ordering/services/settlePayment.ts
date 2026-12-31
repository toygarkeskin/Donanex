"use strict";

import { OrderStatus } from "../../../domain/ordering/OrderStatus";
import { EventTypes, domainEvent } from "../../../domain/shared/DomainEvent";
import type { Repositories, Row } from "../../shared/contracts";
import { setOrderStatus } from "./setOrderStatus";

/**
 * Siparişi "ödendi" yapar ve mağazalara haber verir. Benzetim ve gerçek
 * sağlayıcı AYNI yoldan geçer: ödeme kaydını çağıran yazar, bu işlev yalnızca
 * durum ve olaydan sorumludur.
 *
 * Mağazalar "yeni sipariş" bildirimini burada alır, sipariş verildiğinde
 * değil: ödemesi gelmeyen sipariş kendiliğinden iptal olur.
 */
export async function markOrderPaid(repos: Repositories, order: Row): Promise<void> {
  await setOrderStatus(repos, order, OrderStatus.PAID);
  const paketler = await repos.orders.listPackages(order.id as string);
  await repos.outbox.add(
    domainEvent(EventTypes.ORDER_PAID, "order", order.id as string, {
      orderNumber: order.orderNumber,
      userId: order.userId,
      email: order.contactEmail,
      fullName: order.contactFullName,
      total: order.total,
      packages: paketler.map((pkg) => ({ storeId: pkg.storeId, packageId: pkg.id }))
    })
  );
}

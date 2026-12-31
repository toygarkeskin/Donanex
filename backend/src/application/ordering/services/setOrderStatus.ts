"use strict";

import { assertOrderTransition, type OrderStatusKind } from "../../../domain/ordering/OrderStatus";
import type { Repositories, Row } from "../../shared/contracts";

/**
 * Siparişin durumunu değiştirmenin tek yolu: geçiş kuralını denetler, sonra yazar.
 * `order` bu işlemde kilitlenerek okunmuş satır olmalı; kural onun durumuna bakar.
 */
export async function setOrderStatus(repos: Repositories, order: Row, status: OrderStatusKind): Promise<void> {
  assertOrderTransition(order.status as OrderStatusKind, status);
  await repos.orders.setStatus(order.id as string, status);
}

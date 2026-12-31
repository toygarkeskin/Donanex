"use strict";

/**
 * Fazla ödeme (iadesi doğrudan ödemeye bağlı olan) satış sayılmaz. Satış, tahsilat ve
 * hakediş sorguları `payments` satırını bu koşulla süzer.
 */
export const satisOdemesi = (odeme: string): string =>
  `NOT EXISTS (SELECT 1 FROM provider_refunds fo WHERE fo.payment_id = ${odeme}.id)`;

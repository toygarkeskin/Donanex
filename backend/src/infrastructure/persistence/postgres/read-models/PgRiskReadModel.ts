"use strict";

import type { Pool } from "pg";
import type { RiskReadModel, Row } from "../../../../application/shared/contracts";
import type { RiskFacts } from "../../../../domain/ordering/RiskScore";

/**
 * Risk sinyalleri: her sayım siparişin verildiği ana göre (o andan önceki
 * kayıtlar). Puanın kendisi domain'de hesaplanır (RiskScore.assessRisk).
 */
const OLGULAR = `
  SELECT o.id AS "orderId", o.order_number AS "orderNumber", o.placed_at AS "placedAt", o.status,
         o.total_cents::bigint AS "totalCents", o.contact_email AS "contactEmail", o.contact_full_name AS "contactFullName",
         (o.user_id IS NULL) AS "isGuest",
         CASE WHEN u.id IS NULL THEN NULL ELSE EXTRACT(EPOCH FROM (o.placed_at - u.created_at)) / 3600 END AS "accountAgeHours",
         COALESCE((SELECT MAX(oi.quantity) FROM order_items oi JOIN order_packages op ON op.id = oi.package_id
                   WHERE op.order_id = o.id), 0)::int AS "maxLineQuantity",
         (SELECT COUNT(*) FROM orders o2
           WHERE lower(o2.contact_email) = lower(o.contact_email) AND o2.id <> o.id
             AND o2.placed_at BETWEEN o.placed_at - INTERVAL '24 hours' AND o.placed_at)::int AS "recentOrders",
         (SELECT COUNT(*) FROM payments p JOIN orders o3 ON o3.id = p.order_id
           WHERE lower(o3.contact_email) = lower(o.contact_email) AND p.status = 'failed'
             AND p.created_at BETWEEN o.placed_at - INTERVAL '7 days' AND o.placed_at)::int AS "failedPayments",
         (SELECT COUNT(*) FROM audit_log a
           WHERE o.user_id IS NOT NULL AND a.resource_type = 'user' AND a.resource_id = o.user_id::text
             AND a.action = 'user.signin_failed'
             AND a.created_at BETWEEN o.placed_at - INTERVAL '24 hours' AND o.placed_at)::int AS "failedSignins",
         (SELECT COUNT(*) FROM audit_log a
           WHERE o.user_id IS NOT NULL AND a.actor_user_id = o.user_id
             AND a.action IN ('user.password_reset', 'user.recovery_code_used', 'user.device_pairing_approved')
             AND a.created_at BETWEEN o.placed_at - INTERVAL '24 hours' AND o.placed_at)::int AS "recoveryEvents",
         COALESCE(gecmis.adet, 0)::int AS "previousPaidOrders",
         gecmis.ortalama::bigint AS "previousAverageCents",
         (u.id IS NOT NULL AND lower(u.email) <> lower(o.contact_email)) AS "contactMismatch",
         inc.decision AS "reviewDecision", inc.note AS "reviewNote", inc.created_at AS "reviewedAt",
         rv.full_name AS "reviewerName"
  FROM orders o
  LEFT JOIN users u ON u.id = o.user_id
  LEFT JOIN LATERAL (
    SELECT COUNT(*) AS adet, ROUND(AVG(o4.total_cents)) AS ortalama FROM orders o4
    WHERE o.user_id IS NOT NULL AND o4.user_id = o.user_id AND o4.placed_at < o.placed_at
      AND o4.status IN ('paid', 'completed')
  ) gecmis ON TRUE
  LEFT JOIN LATERAL (
    SELECT decision, note, created_at, reviewer_id FROM order_risk_reviews
    WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1
  ) inc ON TRUE
  LEFT JOIN users rv ON rv.id = inc.reviewer_id`;

function olgu(r: Row): Row & RiskFacts {
  return {
    ...r,
    totalCents: Number(r.totalCents),
    accountAgeHours: r.accountAgeHours === null ? null : Number(r.accountAgeHours),
    previousAverageCents: r.previousAverageCents === null ? null : Number(r.previousAverageCents)
  } as Row & RiskFacts;
}

export class PgRiskReadModel implements RiskReadModel {
  private readonly db: Pool;

  constructor(pool: Pool) {
    this.db = pool;
  }

  async factsForOrder(orderId: string): Promise<(Row & RiskFacts) | null> {
    const { rows } = await this.db.query(`${OLGULAR} WHERE o.id = $1`, [orderId]);
    return rows[0] ? olgu(rows[0]) : null;
  }

  async factsByReference(ref: { id: string | null; number: string | null }): Promise<(Row & RiskFacts) | null> {
    const { rows } = await this.db.query(
      `${OLGULAR} WHERE ($1::uuid IS NOT NULL AND o.id = $1::uuid) OR ($2::text IS NOT NULL AND o.order_number = $2)`,
      [ref.id, ref.number]
    );
    return rows[0] ? olgu(rows[0]) : null;
  }

  /** Son N gündeki siparişler (en yeni önce, en fazla `limit`); puanlama çağıranda. */
  async recentFacts(days: number, limit: number): Promise<(Row & RiskFacts)[]> {
    const { rows } = await this.db.query(
      `${OLGULAR} WHERE o.placed_at >= NOW() - make_interval(days => $1) ORDER BY o.placed_at DESC LIMIT $2`,
      [days, limit]
    );
    return rows.map(olgu);
  }
}

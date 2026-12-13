-- Puan kullanılan siparişin iadesi: amount_cents müşteriye geri dönen NAKİT, points_cents
-- aynı iadenin puanla (platformca) karşılanmış kısmı. Satışın geri alınan tutarı ikisinin
-- toplamıdır; mağaza mutabakatı ve puan hesabı bu toplamı kullanır.
-- Eski kayıtlar değiştirilmez (defter yalnızca eklenebilir); onlarda points_cents = 0'dır ve
-- amount_cents brüt tutardır.
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS points_cents BIGINT NOT NULL DEFAULT 0 CHECK (points_cents >= 0);

CREATE OR REPLACE FUNCTION sadakat_esitle(p_package UUID) RETURNS VOID AS $$
DECLARE
  v_user    UUID;
  v_status  VARCHAR(20);
  v_net     BIGINT;
  v_iade    BIGINT;
  v_puanli  BIGINT;
  v_harcanan INTEGER;
  v_nakit   BIGINT;
  v_hedef   INTEGER;
  v_mevcut  INTEGER;
  v_geri_hedef  INTEGER;
  v_geri_mevcut INTEGER;
BEGIN
  SELECT o.user_id, op.status, op.subtotal_cents - op.discount_cents,
         COALESCE((SELECT SUM(r.amount_cents + r.points_cents) FROM refunds r WHERE r.package_id = op.id), 0),
         op.loyalty_discount_cents, op.loyalty_points_used
    INTO v_user, v_status, v_net, v_iade, v_puanli, v_harcanan
    FROM order_packages op JOIN orders o ON o.id = op.order_id
   WHERE op.id = p_package;
  IF NOT FOUND OR v_user IS NULL THEN RETURN; END IF;

  v_nakit := CASE WHEN v_net > 0 THEN GREATEST(0, v_net - v_iade) * (v_net - v_puanli) / v_net ELSE 0 END;
  v_hedef := CASE WHEN v_status = 'delivered' THEN GREATEST(0, (v_nakit / 1000)::INTEGER) ELSE 0 END;
  SELECT COALESCE(SUM(points), 0)::INTEGER INTO v_mevcut
    FROM loyalty_ledger WHERE package_id = p_package AND reason IN ('earned', 'reversed');
  IF v_hedef <> v_mevcut THEN
    INSERT INTO loyalty_ledger (user_id, package_id, points, reason)
    VALUES (v_user, p_package, v_hedef - v_mevcut, CASE WHEN v_hedef > v_mevcut THEN 'earned' ELSE 'reversed' END);
  END IF;

  IF v_harcanan > 0 THEN
    v_geri_hedef := CASE
      WHEN v_status = 'cancelled' THEN v_harcanan
      WHEN v_net > 0 THEN LEAST(v_harcanan, (v_harcanan::BIGINT * v_iade / v_net)::INTEGER)
      ELSE 0 END;
    SELECT COALESCE(SUM(points), 0)::INTEGER INTO v_geri_mevcut
      FROM loyalty_ledger WHERE package_id = p_package AND reason = 'restored';
    IF v_geri_hedef > v_geri_mevcut THEN
      INSERT INTO loyalty_ledger (user_id, package_id, points, reason)
      VALUES (v_user, p_package, v_geri_hedef - v_geri_mevcut, 'restored');
    END IF;
  END IF;
END;
$$ LANGUAGE plpgsql;

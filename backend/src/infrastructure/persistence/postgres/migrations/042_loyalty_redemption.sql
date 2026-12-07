-- Sadakat puanının ödemede kullanılması. İndirimi PLATFORM karşılar: mağazanın hakedişi (alt toplam - kupon)
-- değişmez; müşteri yalnızca daha az öder. Sipariş toplamı (total_cents) ödenen tutardır;
-- paket net toplamlarının toplamı = total_cents + loyalty_discount_cents.
-- Harcama ve geri verme de deftere TETİKLEYİCİYLE yazılır; bakiye hiçbir yoldan negatife inemez.

ALTER TABLE orders ADD COLUMN IF NOT EXISTS loyalty_points_used INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points_used >= 0);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS loyalty_discount_cents BIGINT NOT NULL DEFAULT 0 CHECK (loyalty_discount_cents >= 0);
ALTER TABLE order_packages ADD COLUMN IF NOT EXISTS loyalty_points_used INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points_used >= 0);
ALTER TABLE order_packages ADD COLUMN IF NOT EXISTS loyalty_discount_cents BIGINT NOT NULL DEFAULT 0 CHECK (loyalty_discount_cents >= 0);
ALTER TABLE order_packages DROP CONSTRAINT IF EXISTS order_packages_loyalty_sinir;
ALTER TABLE order_packages ADD CONSTRAINT order_packages_loyalty_sinir
  CHECK (loyalty_discount_cents <= subtotal_cents - discount_cents);

ALTER TABLE loyalty_ledger DROP CONSTRAINT IF EXISTS loyalty_ledger_reason_check;
ALTER TABLE loyalty_ledger ADD CONSTRAINT loyalty_ledger_reason_check
  CHECK (reason IN ('earned', 'reversed', 'spent', 'restored'));

-- Paket kaydedilince kullanılan puan deftere düşülür (kullanıcı satırı kilitlenir: eşzamanlı iki sipariş aynı puanı harcayamaz).
CREATE OR REPLACE FUNCTION sadakat_harca() RETURNS trigger AS $$
DECLARE
  v_user    UUID;
  v_bakiye  BIGINT;
BEGIN
  SELECT user_id INTO v_user FROM orders WHERE id = NEW.order_id;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Üyeliksiz siparişte puan kullanılamaz' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM 1 FROM users WHERE id = v_user FOR UPDATE;
  SELECT COALESCE(SUM(points), 0) INTO v_bakiye FROM loyalty_ledger WHERE user_id = v_user;
  IF v_bakiye < NEW.loyalty_points_used THEN
    RAISE EXCEPTION 'Yetersiz sadakat puanı' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO loyalty_ledger (user_id, package_id, points, reason)
  VALUES (v_user, NEW.id, -NEW.loyalty_points_used, 'spent');
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sadakat_harca ON order_packages;
CREATE TRIGGER trg_sadakat_harca AFTER INSERT ON order_packages
  FOR EACH ROW WHEN (NEW.loyalty_points_used > 0) EXECUTE FUNCTION sadakat_harca();

-- Kazanma/geri alma + harcanan puanın geri verilmesi tek fonksiyonda.
--  * Kazanma: teslim edilen paketin ÖDENEN net tutarı (puanla ödenen kısım hariç, iade düşülmüş) / 10 TL.
--  * Geri verme: paket iptal edildiyse harcanan puanın tamamı, değilse iade oranında.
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
         COALESCE((SELECT SUM(r.amount_cents) FROM refunds r WHERE r.package_id = op.id), 0),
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

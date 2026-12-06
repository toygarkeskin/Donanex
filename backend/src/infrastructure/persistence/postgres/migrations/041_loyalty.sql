-- Sadakat puanı: teslim edilen paketin ödenen net tutarının her 10 TL'si 1 puan.
-- Puan, uygulama koduna güvenmeden TETİKLEYİCİYLE yazılır: paket durumu ya da iade kaydı hangi yoldan
-- değişirse değişsin, paketin puanı "olması gereken" değere eşitlenir (kazanma ve geri alma aynı fonksiyon).
-- Defter yalnızca eklenir; bakiye toplamdır. Harcama (ödemede kullanma) bu sürümde yoktur.

CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id         BIGSERIAL PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package_id UUID NOT NULL REFERENCES order_packages(id) ON DELETE CASCADE,
  points     INTEGER NOT NULL CHECK (points <> 0),
  reason     VARCHAR(20) NOT NULL CHECK (reason IN ('earned', 'reversed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_loyalty_user ON loyalty_ledger (user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_loyalty_package ON loyalty_ledger (package_id);

CREATE OR REPLACE FUNCTION sadakat_defteri_degismez() RETURNS trigger AS $$
BEGIN
  -- Kullanıcı ya da paket zincirleme silinirken (derinlik > 1) silmeye izin ver; başka her değişiklik reddedilir.
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'loyalty_ledger yalnızca eklenebilir' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sadakat_defteri_degismez ON loyalty_ledger;
CREATE TRIGGER trg_sadakat_defteri_degismez BEFORE UPDATE OR DELETE ON loyalty_ledger
  FOR EACH ROW EXECUTE FUNCTION sadakat_defteri_degismez();

CREATE OR REPLACE FUNCTION sadakat_esitle(p_package UUID) RETURNS VOID AS $$
DECLARE
  v_user   UUID;
  v_status VARCHAR(20);
  v_net    BIGINT;
  v_hedef  INTEGER;
  v_mevcut INTEGER;
BEGIN
  SELECT o.user_id, op.status,
         op.subtotal_cents - op.discount_cents - COALESCE((SELECT SUM(r.amount_cents) FROM refunds r WHERE r.package_id = op.id), 0)
    INTO v_user, v_status, v_net
    FROM order_packages op JOIN orders o ON o.id = op.order_id
   WHERE op.id = p_package;
  -- Misafir siparişi (kullanıcı yok) puan biriktirmez.
  IF NOT FOUND OR v_user IS NULL THEN RETURN; END IF;

  v_hedef := CASE WHEN v_status = 'delivered' THEN GREATEST(0, (v_net / 1000)::INTEGER) ELSE 0 END;
  SELECT COALESCE(SUM(points), 0)::INTEGER INTO v_mevcut FROM loyalty_ledger WHERE package_id = p_package;
  IF v_hedef <> v_mevcut THEN
    INSERT INTO loyalty_ledger (user_id, package_id, points, reason)
    VALUES (v_user, p_package, v_hedef - v_mevcut, CASE WHEN v_hedef > v_mevcut THEN 'earned' ELSE 'reversed' END);
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION sadakat_paket_degisti() RETURNS trigger AS $$
BEGIN
  PERFORM sadakat_esitle(NEW.id);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION sadakat_iade_yazildi() RETURNS trigger AS $$
BEGIN
  PERFORM sadakat_esitle(NEW.package_id);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sadakat_paket ON order_packages;
CREATE TRIGGER trg_sadakat_paket AFTER UPDATE OF status ON order_packages
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION sadakat_paket_degisti();

DROP TRIGGER IF EXISTS trg_sadakat_iade ON refunds;
CREATE TRIGGER trg_sadakat_iade AFTER INSERT ON refunds
  FOR EACH ROW EXECUTE FUNCTION sadakat_iade_yazildi();

-- Mevcut teslim edilmiş paketlere geriye dönük puan.
DO $$
DECLARE p RECORD;
BEGIN
  FOR p IN SELECT id FROM order_packages WHERE status = 'delivered' LOOP
    PERFORM sadakat_esitle(p.id);
  END LOOP;
END $$;

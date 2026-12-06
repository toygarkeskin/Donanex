/*
 * Banner sürüm geçmişi. Banner her kaydedildiğinde (oluşturma, düzenleme, durum
 * değişimi) tetikleyici o anki halin anlık görüntüsünü yazar: panelden başka bir
 * yol bu geçmişi atlayamaz. Satırlar değiştirilmez. Sayfa ve ayar geçmişiyle
 * aynı amaç: "kim neyi ne zaman değiştirdi, önceki hâli neydi, geri yükle".
 *
 * Geri yükleme panelde "forma yükle" olarak yapılır (sayfalardaki gibi): eski değerler forma
 * gelir, kaydedilince yeni bir sürüm olur; geçmiş silinmez, geri alınabilir.
 * Mevcut banner'lar için bugünkü hâl ilk kayıt olur.
 * Geri alma: DROP TRIGGER trg_banner_surum ON banners; DROP FUNCTION banner_surum_yaz();
 *            DROP TABLE banner_revisions;
 */
CREATE TABLE IF NOT EXISTS banner_revisions (
  id         BIGSERIAL PRIMARY KEY,
  banner_id  UUID NOT NULL REFERENCES banners (id) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  status     VARCHAR(10) NOT NULL,
  data       JSONB NOT NULL,
  actor_id   UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_banner_revisions_banner ON banner_revisions (banner_id, id DESC);

CREATE OR REPLACE FUNCTION banner_surum_yaz() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO banner_revisions (banner_id, version, status, data, actor_id)
  VALUES (
    NEW.id, NEW.version, NEW.status,
    jsonb_build_object(
      'placement', NEW.placement, 'eyebrow', NEW.eyebrow, 'title', NEW.title, 'subtitle', NEW.subtitle,
      'ctaLabel', NEW.cta_label, 'targetPath', NEW.target_path, 'imageUrl', NEW.image_url,
      'imageMobileUrl', NEW.image_mobile_url, 'imageAlt', NEW.image_alt, 'imageRights', NEW.image_rights,
      'priority', NEW.priority, 'sortOrder', NEW.sort_order, 'startsAt', NEW.starts_at, 'endsAt', NEW.ends_at
    ),
    NEW.updated_by
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_banner_surum ON banners;
CREATE TRIGGER trg_banner_surum
  AFTER INSERT OR UPDATE ON banners
  FOR EACH ROW EXECUTE FUNCTION banner_surum_yaz();

CREATE OR REPLACE FUNCTION banner_surum_degismez() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD; -- banner silinirse zincirleme silme (uygulama banner silmiyor, arşivliyor)
  END IF;
  RAISE EXCEPTION 'banner_revisions yalnızca eklenebilir';
END;
$$;

DROP TRIGGER IF EXISTS trg_banner_surum_degismez ON banner_revisions;
CREATE TRIGGER trg_banner_surum_degismez
  BEFORE UPDATE OR DELETE ON banner_revisions
  FOR EACH ROW EXECUTE FUNCTION banner_surum_degismez();

-- Mevcut banner'lar: bugünkü hâl ilk kayıt.
INSERT INTO banner_revisions (banner_id, version, status, data, actor_id)
SELECT b.id, b.version, b.status,
  jsonb_build_object(
    'placement', b.placement, 'eyebrow', b.eyebrow, 'title', b.title, 'subtitle', b.subtitle,
    'ctaLabel', b.cta_label, 'targetPath', b.target_path, 'imageUrl', b.image_url,
    'imageMobileUrl', b.image_mobile_url, 'imageAlt', b.image_alt, 'imageRights', b.image_rights,
    'priority', b.priority, 'sortOrder', b.sort_order, 'startsAt', b.starts_at, 'endsAt', b.ends_at
  ),
  b.updated_by
FROM banners b
WHERE NOT EXISTS (SELECT 1 FROM banner_revisions r WHERE r.banner_id = b.id);

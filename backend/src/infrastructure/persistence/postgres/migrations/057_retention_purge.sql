/*
 * Saklama süresi (10 yıl) dolan silinmiş hesapların imhası.
 *
 * Mali kayıt kilidi (038) yerinde kalır; tek istisna: imha işi kendi
 * transaction'ında "donanex.imha" ayarını açar ve SİPARİŞİ siler. Kayıtlar
 * yalnızca sipariş üzerinden zincirleme silinebilir (derinlik > 1); ayar açıkken
 * bile güncelleme ve doğrudan silme reddedilir. Ayar transaction bitince düşer.
 *
 * Geri almak: 038'deki işlev gövdesini yeniden çalıştırın.
 */
CREATE OR REPLACE FUNCTION mali_kayit_degismez() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 AND current_setting('donanex.imha', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% yalnızca eklenebilir (güncelleme ve silme yok); düzeltme için telafi kaydı ekleyin', TG_TABLE_NAME
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

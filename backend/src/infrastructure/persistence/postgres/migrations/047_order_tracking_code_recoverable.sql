/*
 * Sipariş takip kodu artık sipariş geçmişinde ve detayında yeniden gösterilebilir.
 *
 * Önceden yalnızca kodun HMAC özeti (tracking_code_hash) saklanıyordu; açık kod
 * yalnızca sipariş yanıtında dönüyordu. Yeni sütun kodu AES-256-GCM ile şifreli
 * saklar (bkz. FieldCipher, AAD "orders.tracking_code_enc"). Özet sütunu aynen
 * kalır: takip sorgusu ve ödeme erişimi onunla çalışmaya devam eder.
 *
 * Eski siparişler: kayıt silinmez, özet değişmez. Eski kodların açık hali zaten
 * hiçbir yerde tutulmadığı için bu siparişlerde sütun NULL kalır; müşteri elindeki
 * (e-posta ya da kayıtlı) kodla takip etmeye devam eder.
 */
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_code_enc TEXT;

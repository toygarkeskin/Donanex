"use strict";

import type { Db } from "../pool";
import type { Row, UserRepository } from "../../../../application/shared/contracts";
import { ALAN, type FieldCipher } from "../../../security/FieldCipher";

const CREDENTIALS = `
  id, email, full_name AS "fullName", phone, password_hash AS "passwordHash",
  status, email_verified AS "emailVerified", session_version AS "sessionVersion"`;

/**
 * Telefon ve adres defterindeki kişisel alanlar veritabanına ŞİFRELİ yazılır,
 * okunurken çözülür (bkz. FieldCipher). Uygulama katmanı düz değer görür.
 */
export class PgUserRepository implements UserRepository {
  private readonly db: Db;
  private readonly cipher: FieldCipher;

  constructor(client: Db, cipher: FieldCipher) {
    this.db = client;
    this.cipher = cipher;
  }

  private kullaniciAc(row: Row | undefined): Row | null {
    if (!row) return null;
    return "phone" in row ? { ...row, phone: this.cipher.decrypt(row.phone, ALAN.USER_PHONE) } : row;
  }

  private adresAc(row: Row | undefined): Row | null {
    if (!row) return null;
    return {
      ...row,
      fullName: this.cipher.decrypt(row.fullName, ALAN.ADDRESS_FULL_NAME),
      phone: this.cipher.decrypt(row.phone, ALAN.ADDRESS_PHONE),
      line: this.cipher.decrypt(row.line, ALAN.ADDRESS_LINE),
      postalCode: this.cipher.decrypt(row.postalCode, ALAN.ADDRESS_POSTAL)
    };
  }

  private adresSifrele(address: Row) {
    return {
      fullName: this.cipher.encrypt(address.fullName, ALAN.ADDRESS_FULL_NAME),
      phone: this.cipher.encrypt(address.phone, ALAN.ADDRESS_PHONE),
      line: this.cipher.encrypt(address.line, ALAN.ADDRESS_LINE),
      postalCode: this.cipher.encrypt(address.postalCode, ALAN.ADDRESS_POSTAL)
    };
  }

  /** E-posta boştaysa kullanıcıyı ekler, doluysa null döner (yarış koşulsuz). */
  async createIfEmailFree({
    id,
    email,
    fullName,
    phone,
    passwordHash
  }: {
    id: string;
    email: string;
    fullName: string;
    phone: string | null;
    passwordHash: string;
  }): Promise<Row | null> {
    const { rows } = await this.db.query(
      `INSERT INTO users (id, email, full_name, phone, password_hash, phone_bidx)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (lower(email)) DO NOTHING
       RETURNING id, email, full_name AS "fullName"`,
      [id, email, fullName, this.cipher.encrypt(phone, ALAN.USER_PHONE), passwordHash, this.cipher.phoneIndex(phone, ALAN.USER_PHONE)]
    );
    return rows[0] || null;
  }

  async findCredentialsByEmail(email: string): Promise<Row | null> {
    const { rows } = await this.db.query(`SELECT ${CREDENTIALS} FROM users WHERE lower(email) = lower($1)`, [email]);
    return this.kullaniciAc(rows[0]);
  }

  async findById(id: string): Promise<Row | null> {
    const { rows } = await this.db.query(`SELECT ${CREDENTIALS} FROM users WHERE id = $1`, [id]);
    return this.kullaniciAc(rows[0]);
  }

  /** Aynı parolanın daha güçlü özeti; oturumları etkilemez. */
  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.db.query("UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2", [passwordHash, id]);
  }

  /** Yeni parola: oturum sürümü artar, eski erişim jetonları geçersiz olur. */
  async changePassword(id: string, passwordHash: string): Promise<number | null> {
    const { rows } = await this.db.query(
      `UPDATE users
       SET password_hash = $1, session_version = session_version + 1, updated_at = NOW()
       WHERE id = $2
       RETURNING session_version AS "sessionVersion"`,
      [passwordHash, id]
    );
    await this.db.query("DELETE FROM verification_tokens WHERE purpose = 'password_reset' AND user_id = $1", [id]);
    return rows[0]?.sessionVersion ?? null;
  }

  async updateProfile(id: string, { fullName, phone }: { fullName: string; phone: string | null }): Promise<void> {
    await this.db.query("UPDATE users SET full_name = $1, phone = $2, phone_bidx = $4, updated_at = NOW() WHERE id = $3", [
      fullName,
      this.cipher.encrypt(phone, ALAN.USER_PHONE),
      id,
      this.cipher.phoneIndex(phone, ALAN.USER_PHONE)
    ]);
  }

  async markEmailVerified(id: string): Promise<void> {
    await this.db.query("UPDATE users SET email_verified = TRUE, updated_at = NOW() WHERE id = $1", [id]);
  }

  async setStatus(id: string, status: string): Promise<void> {
    await this.db.query("UPDATE users SET status = $1, updated_at = NOW() WHERE id = $2", [status, id]);
  }

  async touchLastLogin(id: string): Promise<void> {
    await this.db.query("UPDATE users SET last_login_at = NOW() WHERE id = $1", [id]);
  }

  async addAddress(userId: string, address: Row): Promise<Row> {
    const s = this.adresSifrele(address);
    const { rows } = await this.db.query(
      `INSERT INTO user_addresses (id, user_id, title, full_name, phone, city, district, line, postal_code)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, title, full_name AS "fullName", phone, city, district, line, postal_code AS "postalCode"`,
      [
        address.id,
        userId,
        address.title,
        s.fullName,
        s.phone,
        address.city,
        address.district,
        s.line,
        s.postalCode
      ]
    );
    return this.adresAc(rows[0]) as Row;
  }

  async updateAddress(userId: string, addressId: string, address: Row): Promise<Row | null> {
    const s = this.adresSifrele(address);
    const { rows } = await this.db.query(
      `UPDATE user_addresses
       SET title = $1, full_name = $2, phone = $3, city = $4, district = $5, line = $6, postal_code = $7
       WHERE id = $8 AND user_id = $9
       RETURNING id, title, full_name AS "fullName", phone, city, district, line, postal_code AS "postalCode"`,
      [
        address.title,
        s.fullName,
        s.phone,
        address.city,
        address.district,
        s.line,
        s.postalCode,
        addressId,
        userId
      ]
    );
    return this.adresAc(rows[0]);
  }

  async removeAddress(userId: string, addressId: string): Promise<boolean> {
    const result = await this.db.query("DELETE FROM user_addresses WHERE id = $1 AND user_id = $2", [
      addressId,
      userId
    ]);
    return (result.rowCount ?? 0) > 0;
  }
}

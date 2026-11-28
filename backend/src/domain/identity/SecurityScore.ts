"use strict";

/**
 * Hesap güvenlik puanı (0–100).
 *
 * Yalnızca sistemin GERÇEKTEN bildiği şeylere dayanıyor; tahmin, yapay zekâ
 * ya da "parola gücü" gibi sunucunun bilemediği bir şey yok (parolanın
 * kendisi saklanmıyor). Her kontrolün ağırlığı ve gerekçesi burada; aynı
 * kurallar arayüzde öneri olarak gösteriliyor.
 *
 *  - Passkey (40): oltalamaya dayanıklı tek giriş yolu; en büyük kazanç.
 *  - E-posta doğrulandı (20): giriş kodu ve parola sıfırlama bu adrese gidiyor.
 *  - Son 30 günde kilitlenme / başarısız passkey yok (15): saldırı izi yok.
 *  - Açık oturum sayısı makul (15): ≤ 5. Fazlası unutulmuş cihaz demek.
 *  - Hatırlanan cihaz sayısı makul (10): ≤ 3. Bunlarda kod sorulmuyor.
 */
export interface SecurityFacts {
  readonly emailVerified: boolean;
  readonly passkeyCount: number;
  readonly activeSessionCount: number;
  readonly trustedDeviceCount: number;
  readonly recentFailureCount: number;
}

export interface SecurityCheck {
  readonly key: string;
  readonly label: string;
  readonly weight: number;
  readonly passed: boolean;
  /** Geçmediyse kullanıcıya gösterilecek öneri. */
  readonly advice: string;
}

export const MAKUL_OTURUM = 5;
export const MAKUL_HATIRLANAN_CIHAZ = 3;

export function securityScore(facts: SecurityFacts): { score: number; level: "iyi" | "orta" | "zayif"; checks: SecurityCheck[] } {
  const checks: SecurityCheck[] = [
    {
      key: "passkey",
      label: "Passkey ekli",
      weight: 40,
      passed: facts.passkeyCount > 0,
      advice: "Passkey ekleyin: parmak izi ya da yüz tanımayla giriş, oltalama sitelerine karşı dayanıklıdır."
    },
    {
      key: "email",
      label: "E-posta doğrulandı",
      weight: 20,
      passed: facts.emailVerified,
      advice: "E-posta adresinizi doğrulayın: giriş kodu ve parola sıfırlama bu adrese gönderilir."
    },
    {
      key: "failures",
      label: "Son 30 günde şüpheli deneme yok",
      weight: 15,
      passed: facts.recentFailureCount === 0,
      advice: "Son 30 günde başarısız giriş denemeleri var. Size ait değilse parolanızı değiştirin."
    },
    {
      key: "sessions",
      label: `Açık oturum sayısı makul (en fazla ${MAKUL_OTURUM})`,
      weight: 15,
      passed: facts.activeSessionCount <= MAKUL_OTURUM,
      advice: "Çok sayıda açık oturumunuz var. Tanımadığınız ya da kullanmadığınız cihazları kapatın."
    },
    {
      key: "trusted",
      label: `Hatırlanan cihaz sayısı makul (en fazla ${MAKUL_HATIRLANAN_CIHAZ})`,
      weight: 10,
      passed: facts.trustedDeviceCount <= MAKUL_HATIRLANAN_CIHAZ,
      advice: "Kod sorulmayan çok sayıda cihaz var. Hatırlanan cihazları unutturun."
    }
  ];
  const score = checks.reduce((t, c) => t + (c.passed ? c.weight : 0), 0);
  return { score, level: score >= 80 ? "iyi" : score >= 50 ? "orta" : "zayif", checks };
}

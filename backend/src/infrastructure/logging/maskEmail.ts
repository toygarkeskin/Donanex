"use strict";

/** Günlüğe yazılan metindeki e-posta adreslerini kısaltır: ayse@x.com → a***@x.com */
export function maskEmail(text: string): string {
  return text.replace(/([^\s@<>,;:"'])[^\s@<>,;:"']*@/g, "$1***@");
}

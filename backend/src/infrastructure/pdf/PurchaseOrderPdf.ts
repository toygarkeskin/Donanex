"use strict";

import path from "node:path";
import PDFDocument from "pdfkit";

import type { PurchaseOrderPdf } from "../../application/shared/contracts";
import { purchaseOrderTotalsByLines, type PurchaseOrderMailInput } from "../../domain/catalog/PurchaseOrder";

/*
 * Satın alma siparişi PDF'i. Türkçe karakterler (ş, ğ, İ, ı) için DejaVu Sans gömülür: PDF'in yerleşik
 * yazı tipleri bunları taşımaz. Yazı tipi dosyaları npm paketinden gelir (sunucuda ek kurulum gerekmez).
 */
const FONT_DIR = path.join(path.dirname(require.resolve("dejavu-fonts-ttf/package.json")), "ttf");
const NORMAL = path.join(FONT_DIR, "DejaVuSans.ttf");
const KALIN = path.join(FONT_DIR, "DejaVuSans-Bold.ttf");

const tl = (cents: number) => `${(cents / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;

export class PdfKitPurchaseOrderPdf implements PurchaseOrderPdf {
  render(o: PurchaseOrderMailInput): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: `Satın alma siparişi ${o.reference}`, Author: o.storeName } });
      const parcalar: Buffer[] = [];
      doc.on("data", (p: Buffer) => parcalar.push(p));
      doc.on("end", () => resolve(Buffer.concat(parcalar)));
      doc.on("error", reject);

      doc.font(KALIN).fontSize(16).text("SATIN ALMA SİPARİŞİ");
      doc.font(NORMAL).fontSize(10).moveDown(0.5);
      doc.text(`Sipariş no: ${o.reference}`);
      doc.text(`Veren: ${o.storeName}`);
      doc.text(`Tedarikçi: ${o.supplierName}`);
      if (o.expectedDate) doc.text(`Beklenen teslim: ${o.expectedDate}`);
      doc.moveDown();

      const x = [40, 270, 330, 410, 470];
      let y = doc.y;
      doc.font(KALIN).fontSize(9);
      ["Ürün", "Adet", "Birim fiyat", "KDV", "Tutar"].forEach((b, i) => doc.text(b, x[i], y, { width: i === 0 ? 220 : 70 }));
      y += 16;
      doc.moveTo(40, y - 3).lineTo(555, y - 3).stroke();
      doc.font(NORMAL);
      const satirlar = o.items.map((k) => ({ amountCents: k.quantity * k.unitCostCents, vatPercent: k.vatPercent ?? o.vatPercent }));
      o.items.forEach((k, i) => {
        if (y > 740) {
          doc.addPage();
          y = 40;
        }
        const ad = k.sku ? `${k.name} (${k.sku})` : k.name;
        doc.text(ad, x[0], y, { width: 220 });
        const yukseklik = Math.max(14, doc.heightOfString(ad, { width: 220 }));
        doc.text(String(k.quantity), x[1], y, { width: 60 });
        doc.text(tl(k.unitCostCents), x[2], y, { width: 80 });
        doc.text(`%${satirlar[i].vatPercent}`, x[3], y, { width: 50 });
        doc.text(tl(satirlar[i].amountCents), x[4], y, { width: 85 });
        y += yukseklik + 4;
      });

      const t = purchaseOrderTotalsByLines(satirlar, o.discountPercent);
      doc.moveTo(40, y).lineTo(555, y).stroke();
      y += 8;
      const ozet: [string, string][] = [["Ara toplam", tl(t.subtotalCents)]];
      if (o.discountPercent) ozet.push([`İskonto (%${o.discountPercent})`, `-${tl(t.discountCents)}`]);
      ozet.push(["KDV", tl(t.vatCents)], ["TOPLAM", tl(t.totalCents)]);
      ozet.forEach(([ad, deger], i) => {
        doc.font(i === ozet.length - 1 ? KALIN : NORMAL);
        doc.text(ad, 330, y, { width: 100 });
        doc.text(deger, 440, y, { width: 115, align: "right" });
        y += 15;
      });
      if (o.note) {
        doc.font(NORMAL).moveDown(2).text(`Not: ${o.note}`, 40, y + 10, { width: 515 });
      }
      doc.end();
    });
  }
}

"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import { ibanLast4, validateSubMerchant } from "../../../domain/stores/SubMerchant";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import type { IdGenerator, PaymentGateway, Row, UnitOfWork } from "../../shared/contracts";

export class RegisterSubMerchantCommand extends Command {
  readonly storeId: string;
  readonly data: Row;

  constructor(input?: { storeId?: string; data?: Row }) {
    super();
    this.storeId = input?.storeId as string;
    this.data = input?.data ?? {};
  }
}

/**
 * Mağazayı ödeme sağlayıcısına (iyzico pazaryeri) alt üye işyeri olarak
 * kaydeder: satışlarının mağaza payı bu hesaba bölünür.
 *
 * Bilgiler doğrulanır ve YALNIZCA sağlayıcıya gönderilir. Donanex'te IBAN,
 * kimlik ve vergi numarası saklanmaz; sağlayıcının anahtarı, işletme türü ve
 * IBAN'ın son 4 hanesi tutulur. Kayıt bir kez yapılır; hesap değişikliği
 * sağlayıcı tarafında destek ekibiyle (veri bizde olmadığı için).
 */
export class RegisterSubMerchantHandler implements Handler<RegisterSubMerchantCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly paymentGateway: PaymentGateway;
  private readonly ids: IdGenerator;
  private readonly paymentsMode: string;

  constructor(s: { unitOfWork: UnitOfWork; paymentGateway: PaymentGateway; ids: IdGenerator; paymentsMode: string }) {
    this.unitOfWork = s.unitOfWork;
    this.paymentGateway = s.paymentGateway;
    this.ids = s.ids;
    this.paymentsMode = s.paymentsMode;
  }

  async handle({ storeId, data }: RegisterSubMerchantCommand, context: UseCaseContext = {}): Promise<Row> {
    requireUuid(storeId, "Mağaza numarası");
    assertCan(context, "store:write", { storeId });
    if (this.paymentsMode !== "iyzico") {
      throw new ConflictError("Ödeme sağlayıcısı bu ortamda bağlı değil; ödeme hesabı kaydı yapılamaz.", { reason: "provider_disabled" });
    }
    const bilgi = validateSubMerchant(data);

    const magaza = await this.unitOfWork.run((repos) => repos.stores.findById(storeId));
    if (!magaza) throw new NotFoundError("Mağaza bulunamadı.");
    if (magaza.subMerchantKey) {
      throw new ConflictError("Bu mağazanın ödeme hesabı zaten kayıtlı. Hesap değişikliği için destek ekibiyle iletişime geçin.", {
        reason: "already_registered"
      });
    }

    // Ağ çağrısı transaction dışında; anahtar gelince tek yazımla kaydedilir.
    const { subMerchantKey } = await this.paymentGateway.createSubMerchant({
      ...bilgi,
      conversationId: this.ids.uuid(),
      externalId: storeId,
      name: String(magaza.name)
    });

    return this.unitOfWork.run(async (repos) => {
      const kayit = await repos.stores.setSubMerchant(storeId, {
        subMerchantKey,
        type: bilgi.subMerchantType,
        ibanLast4: ibanLast4(bilgi.iban)
      });
      if (!kayit) throw new ConflictError("Bu mağazanın ödeme hesabı zaten kayıtlı.", { reason: "already_registered" });
      await repos.audit.record({
        actorId: context.actorId ?? null,
        action: "store.sub_merchant_registered",
        resourceType: "store",
        resourceId: storeId,
        metadata: { type: bilgi.subMerchantType },
        context
      });
      return { registered: true, type: bilgi.subMerchantType, ibanLast4: ibanLast4(bilgi.iban) };
    });
  }
}

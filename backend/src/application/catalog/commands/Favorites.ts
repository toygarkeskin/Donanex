"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError, NotFoundError, UnauthorizedError } from "../../../domain/shared/errors";
import { requireUuid } from "../../../domain/shared/guards";
import type { UnitOfWork } from "../../shared/contracts";

/*
 * Favoriler. Kullanıcı kimliği oturumdan gelir (gövdeden değil): kimse başkasının
 * listesine ekleyemez ya da çıkaramaz. Ekleme yinelenebilir (iki sekmede aynı
 * kalbe basmak hata değil): zaten varsa sessizce başarılıdır.
 */
abstract class FavoriteCommand extends Command {
  readonly userId: string | null;
  readonly productId: unknown;

  constructor(input?: { userId?: string | null; productId?: unknown }) {
    super();
    this.userId = input?.userId ?? null;
    this.productId = input?.productId;
  }
}

export class AddFavoriteCommand extends FavoriteCommand {}
export class RemoveFavoriteCommand extends FavoriteCommand {}

export class AddFavoriteHandler implements Handler<AddFavoriteCommand, { added: boolean }> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ userId, productId }: AddFavoriteCommand): Promise<{ added: boolean }> {
    if (!userId) throw new UnauthorizedError("Favorilere eklemek için giriş yapın.");
    const id = requireUuid(productId, "Ürün numarası");
    const sonuc = await this.unitOfWork.run(({ favorites }) => favorites.add(userId, id));
    if (sonuc === "missing") throw new NotFoundError("Ürün bulunamadı.");
    if (sonuc === "limit") throw new ConflictError("En fazla 200 ürünü favorilere ekleyebilirsiniz.");
    return { added: sonuc === "added" };
  }
}

export class RemoveFavoriteHandler implements Handler<RemoveFavoriteCommand, { removed: boolean }> {
  private readonly unitOfWork: UnitOfWork;

  constructor({ unitOfWork }: { unitOfWork: UnitOfWork }) {
    this.unitOfWork = unitOfWork;
  }

  async handle({ userId, productId }: RemoveFavoriteCommand): Promise<{ removed: boolean }> {
    if (!userId) throw new UnauthorizedError("Giriş yapmanız gerekiyor.");
    const id = requireUuid(productId, "Ürün numarası");
    return { removed: await this.unitOfWork.run(({ favorites }) => favorites.remove(userId, id)) };
  }
}

"use strict";

import { Command, type Handler } from "../../shared/cqrs/Message";
import { ConflictError } from "../../../domain/shared/errors";
import { createCategory, validateCategoryDetails, type CategoryInput, type CategoryDetailsInput } from "../../../domain/catalog/Category";
import { assertCan, type UseCaseContext } from "../../shared/authorize";
import { assertPublishableImages } from "../../media/assertPublishable";
import type { Cache, IdGenerator, Row, UnitOfWork } from "../../shared/contracts";

export class CreateCategoryCommand extends Command {
  readonly data: (CategoryInput & CategoryDetailsInput) | undefined;

  constructor(input?: { data?: CategoryInput & CategoryDetailsInput }) {
    super();
    this.data = input?.data;
  }
}

export class CreateCategoryHandler implements Handler<CreateCategoryCommand, Row, UseCaseContext> {
  private readonly unitOfWork: UnitOfWork;
  private readonly cache: Cache;
  private readonly ids: IdGenerator;

  constructor({ unitOfWork, cache, ids }: { unitOfWork: UnitOfWork; cache: Cache; ids: IdGenerator }) {
    this.unitOfWork = unitOfWork;
    this.cache = cache;
    this.ids = ids;
  }

  async handle({ data }: CreateCategoryCommand, context: UseCaseContext = {}): Promise<Row> {
    // Kategori kataloğu sistem genelindedir: mağaza rolü yönetemez.
    assertCan(context, "catalog:category:manage");
    const category = createCategory(data);
    // Açıklama, görsel, sıra, görünürlük ve SEO alanları isteğe bağlı; varsayılanlarla açılır.
    const ayrinti = validateCategoryDetails({ ...(data ?? {}), name: category.name, parentId: category.parentId });

    const saved = await this.unitOfWork.run(async ({ categories, media, audit }) => {
      if (ayrinti.status === "active") await assertPublishableImages({ media }, [ayrinti.imageUrl]);
      const created = await categories.createManaged({ id: this.ids.uuid(), slug: category.slug, ...ayrinti });
      if (!created) throw new ConflictError("Bu kategori zaten var.");
      await audit.record({
        actorId: context.actorId ?? null,
        action: "content.category_created",
        resourceType: "category",
        resourceId: created.id,
        metadata: { name: category.name, status: ayrinti.status },
        context
      });
      return created;
    });

    await this.cache.deleteByPrefix("catalog:");
    return saved;
  }
}

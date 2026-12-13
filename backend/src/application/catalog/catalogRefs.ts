"use strict";

import { ValidationError } from "../../domain/shared/errors";
import { requireUuid } from "../../domain/shared/guards";
import type { Repositories } from "../shared/contracts";

/**
 * İstemciden gelen kategori ve marka kimliği: biçimi bozuk ya da var olmayan
 * bir değer veritabanı hatasına (500) değil, anlaşılır bir redde dönsün.
 */
export async function assertCatalogRefs(
  repos: Pick<Repositories, "categories" | "brands">,
  { categoryId, brandId }: { categoryId: string | null; brandId: string | null }
): Promise<void> {
  if (categoryId !== null) {
    requireUuid(categoryId, "Kategori numarası");
    if (!(await repos.categories.findById(categoryId))) throw new ValidationError("Seçilen kategori bulunamadı.");
  }
  if (brandId !== null) {
    requireUuid(brandId, "Marka numarası");
    if (!(await repos.brands.findById(brandId))) throw new ValidationError("Seçilen marka bulunamadı.");
  }
}

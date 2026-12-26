"use strict";

import { defineContext } from "../shared/registry";

import * as CreateProduct from "./commands/CreateProduct";
import * as UpdateProduct from "./commands/UpdateProduct";
import * as BulkUpdatePrices from "./commands/BulkUpdatePrices";
import * as SendFavoriteAlerts from "./commands/SendFavoriteAlerts";
import * as SetProductStatus from "./commands/SetProductStatus";
import * as DeleteProduct from "./commands/DeleteProduct";
import * as ImportProducts from "./commands/ImportProducts";
import * as UploadProductImage from "./commands/UploadProductImage";
import * as CreateCategory from "./commands/CreateCategory";
import * as AddStoreCategory from "./commands/AddStoreCategory";
import * as AddStoreBrand from "./commands/AddStoreBrand";
import * as AdminBrands from "./commands/AdminBrands";
import * as ListBrandsAdmin from "./queries/ListBrandsAdmin";
import * as AdminCategories from "./commands/AdminCategories";
import * as ListCategoriesAdmin from "./queries/ListCategoriesAdmin";
import * as ListProducts from "./queries/ListProducts";
import * as GetProduct from "./queries/GetProduct";
import * as ListCategories from "./queries/ListCategories";
import * as ListBrands from "./queries/ListBrands";
import * as GetBrand from "./queries/GetBrand";
import * as ListStoreProducts from "./queries/ListStoreProducts";
import * as GetStoreProduct from "./queries/GetStoreProduct";
import * as ListRecommendations from "./queries/ListRecommendations";
import * as ListStockMovements from "./queries/ListStockMovements";
import * as Inventory from "./commands/Inventory";
import * as PurchaseOrders from "./commands/PurchaseOrders";
import * as InventoryQueries from "./queries/InventoryQueries";
import * as Variants from "./commands/Variants";
import * as GetProductVariants from "./queries/GetProductVariants";
import * as Favorites from "./commands/Favorites";
import * as ListFavorites from "./queries/ListFavorites";
import * as GetLoyalty from "./queries/GetLoyalty";

/*
 * Katalog bağlamı. Yeni bir kullanım senaryosu buraya eklenir; container.js
 * değişmez. Dışa açılan tek şey bu index'tir — presentation katmanı bağlamın
 * iç dosyalarına erişemez (mimari testi bunu zorlar).
 */
export = defineContext({
  name: "catalog",
  commands: {
    CreateProduct,
    UpdateProduct,
    BulkUpdatePrices,
    SendFavoriteAlerts,
    SetProductStatus,
    DeleteProduct,
    ImportProducts,
    UploadProductImage,
    CreateCategory,
    AddStoreCategory,
    AddStoreBrand,
    // Platform marka yönetimi tek dosyada (AdminBrands).
    CreateBrandAdmin: AdminBrands,
    UpdateBrand: AdminBrands,
    // Platform kategori düzenleme/silme tek dosyada (AdminCategories).
    UpdateCategory: AdminCategories,
    DeleteCategory: AdminCategories,
    // Tedarik komutları tek dosyada (Inventory).
    CreateSupplier: Inventory,
    SetSupplierActive: Inventory,
    RecordGoodsReceipt: Inventory,
    CreatePurchaseOrder: PurchaseOrders,
    UpdatePurchaseOrder: PurchaseOrders,
    SetPurchaseOrderStatus: PurchaseOrders,
    ApprovePurchaseOrder: PurchaseOrders,
    SetPurchaseOrderApprovalThreshold: PurchaseOrders,
    SendPurchaseOrder: PurchaseOrders,
    // Varyant komutları tek dosyada (Variants).
    CreateVariantGroup: Variants,
    AddVariant: Variants,
    SetProductVariant: Variants,
    // Favoriler tek dosyada (Favorites).
    AddFavorite: Favorites,
    RemoveFavorite: Favorites,
  },
  queries: {
    ListStockMovements,
    ListBrandsAdmin,
    ListCategoriesAdmin,
    GetProductVariants,
    ListFavorites,
    GetLoyalty,
    ListSuppliers: InventoryQueries,
    ListGoodsReceipts: InventoryQueries,
    GetGoodsReceipt: InventoryQueries,
    GetProductCostHistory: InventoryQueries,
    GetProductPriceHistory: InventoryQueries,
    ListReorderSuggestions: InventoryQueries,
    GetSupplierPerformance: InventoryQueries,
    ListPurchaseOrders: InventoryQueries,
    GetPurchaseOrder: InventoryQueries,
    GetPurchaseOrderPdf: InventoryQueries,
    ListProducts,
    GetProduct,
    ListCategories,
    ListBrands,
    GetBrand,
    ListStoreProducts,
    GetStoreProduct,
    ListRecommendations,
  }
});

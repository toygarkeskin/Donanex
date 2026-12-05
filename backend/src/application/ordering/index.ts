"use strict";

import { defineContext } from "../shared/registry";

import * as AddToCart from "./commands/AddToCart";
import * as UpdateCartItem from "./commands/UpdateCartItem";
import * as RemoveFromCart from "./commands/RemoveFromCart";
import * as ClearCart from "./commands/ClearCart";
import * as PlaceOrder from "./commands/PlaceOrder";
import * as ProcessPayment from "./commands/ProcessPayment";
import * as CancelOrder from "./commands/CancelOrder";
import * as UpdatePackageStatus from "./commands/UpdatePackageStatus";
import * as UpdatePackageShipping from "./commands/UpdatePackageShipping";
import * as ExpireUnpaidOrders from "./commands/ExpireUnpaidOrders";
import * as RequestReturn from "./commands/RequestReturn";
import * as DecideReturn from "./commands/DecideReturn";
import * as CompleteReturn from "./commands/CompleteReturn";
import * as ListStoreReturns from "./queries/ListStoreReturns";
import * as GetStoreReturn from "./queries/GetStoreReturn";
import * as ListMyReturns from "./queries/ListMyReturns";
import * as RequestWarrantyClaim from "./commands/RequestWarrantyClaim";
import * as DecideWarrantyClaim from "./commands/DecideWarrantyClaim";
import * as ResolveWarrantyClaim from "./commands/ResolveWarrantyClaim";
import * as WarrantyQueries from "./queries/WarrantyQueries";
import * as GetCart from "./queries/GetCart";
import * as Coupons from "./commands/Coupons";
import * as CouponQueries from "./queries/CouponQueries";
import * as ReconciliationQueries from "./queries/ReconciliationQueries";
import * as RiskQueries from "./queries/RiskQueries";
import * as AnalyticsQueries from "./queries/AnalyticsQueries";
import * as ReviewOrderRisk from "./commands/ReviewOrderRisk";
import * as CheckoutForm from "./commands/CheckoutForm";
import * as ProviderRefunds from "./commands/ProviderRefunds";
import * as ApprovePayouts from "./commands/ApprovePayouts";
import * as ListProviderRefunds from "./queries/ListProviderRefunds";
import * as ListMyOrders from "./queries/ListMyOrders";
import * as GetMyOrder from "./queries/GetMyOrder";
import * as TrackOrder from "./queries/TrackOrder";
import * as ListStoreOrders from "./queries/ListStoreOrders";
import * as GetStoreOrder from "./queries/GetStoreOrder";
import * as ListAdminOrders from "./queries/ListAdminOrders";
import * as GetAdminOrder from "./queries/GetAdminOrder";

export = defineContext({
  name: "ordering",
  commands: {
    AddToCart,
    UpdateCartItem,
    RemoveFromCart,
    ClearCart,
    PlaceOrder,
    ProcessPayment,
    CancelOrder,
    UpdatePackageStatus,
    UpdatePackageShipping,
    ExpireUnpaidOrders,
    RequestReturn,
    DecideReturn,
    CompleteReturn,
    RequestWarrantyClaim,
    DecideWarrantyClaim,
    ResolveWarrantyClaim,
    // İki kupon komutu tek dosyada (Coupons).
    CreateCoupon: Coupons,
    SetCouponActive: Coupons,
    ReviewOrderRisk,
    // Ödeme formu komutları tek dosyada (CheckoutForm).
    StartCheckoutForm: CheckoutForm,
    CompleteCheckoutForm: CheckoutForm,
    HandlePaymentWebhook: CheckoutForm,
    // Sağlayıcıya iade komutları tek dosyada (ProviderRefunds).
    ProcessProviderRefunds: ProviderRefunds,
    RetryProviderRefund: ProviderRefunds,
    ResolveProviderRefund: ProviderRefunds,
    ApprovePayouts,
  },
  queries: {
    GetCart,
    ListMyOrders,
    GetMyOrder,
    TrackOrder,
    ListStoreOrders,
    GetStoreOrder,
    ListAdminOrders,
    GetAdminOrder,
    ListStoreReturns,
    GetStoreReturn,
    ListMyReturns,
    // Üç garanti sorgusu tek dosyada (WarrantyQueries); kayıt adları ayrı.
    ListStoreWarrantyClaims: WarrantyQueries,
    GetStoreWarrantyClaim: WarrantyQueries,
    ListMyWarrantyClaims: WarrantyQueries,
    ListStoreCoupons: CouponQueries,
    PreviewCoupon: CouponQueries,
    GetStoreReconciliation: ReconciliationQueries,
    GetPlatformReconciliation: ReconciliationQueries,
    ListRiskOrders: RiskQueries,
    GetOrderRisk: RiskQueries,
    GetStoreAnalytics: AnalyticsQueries,
    GetPlatformAnalytics: AnalyticsQueries,
    ListProviderRefunds,
  }
});

"use strict";

import { defineContext } from "../shared/registry";

import * as UploadContentImage from "./commands/UploadContentImage";
import * as Banners from "./commands/Banners";
import * as BannerQueries from "./queries/Banners";

/*
 * İçerik yönetimi bağlamı: vitrin banner'ları ve yönetim panelinden yüklenen
 * görseller. Marka yönetimi katalog bağlamında (marka bir katalog kavramı).
 * Banner komutları tek dosyada (Banners), sorgular tek dosyada (Banners).
 */
export = defineContext({
  name: "content",
  commands: {
    UploadContentImage,
    CreateBanner: Banners,
    UpdateBanner: Banners,
    SetBannerStatus: Banners
  },
  queries: {
    ListLiveBanners: BannerQueries,
    ListBannersAdmin: BannerQueries,
    GetBannerAdmin: BannerQueries
  }
});

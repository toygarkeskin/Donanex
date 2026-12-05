"use strict";

import { defineContext } from "../shared/registry";

import * as UploadMedia from "./commands/UploadMedia";
import * as UpdateMediaMeta from "./commands/UpdateMediaMeta";
import * as ArchiveMedia from "./commands/ArchiveMedia";
import * as ListMedia from "./queries/ListMedia";
import * as GetMediaUsage from "./queries/GetMediaUsage";

export = defineContext({
  name: "media",
  commands: { UploadMedia, UpdateMediaMeta, ArchiveMedia },
  queries: { ListMedia, GetMediaUsage }
});

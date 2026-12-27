"use strict";

import { defineContext } from "../shared/registry";

import * as CheckReadiness from "./queries/CheckReadiness";
import * as GetDashboard from "./queries/GetDashboard";
import * as SecurityQueries from "./queries/SecurityQueries";
import * as Operations from "./commands/Operations";
import * as SystemErrors from "./commands/SystemErrors";
import * as SystemStatus from "./queries/SystemStatus";

export = defineContext({
  name: "system",
  commands: {
    RecordSystemError: SystemErrors,
    ResolveSystemError: SystemErrors,
    RequeueFailedMessages: Operations,
    RecordOperationsAlerts: Operations,
  },
  queries: {
    CheckReadiness,
    GetDashboard,
    GetAdminSecurityOverview: SecurityQueries,
    ListSecurityEvents: SecurityQueries,
    GetSystemStatus: SystemStatus,
    FindOperationsProblems: SystemStatus,
    ListSystemErrors: SystemStatus,
  }
});

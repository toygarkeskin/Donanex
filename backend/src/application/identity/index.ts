"use strict";

import { defineContext } from "../shared/registry";
import authPolicy from "./authPolicy";

import * as RegisterUser from "./commands/RegisterUser";
import * as SignIn from "./commands/SignIn";
import * as DemoSignIn from "./commands/DemoSignIn";
import * as VerifySignInCode from "./commands/VerifySignInCode";
import * as ResendSignInCode from "./commands/ResendSignInCode";
import * as AdoptGuestCart from "./commands/AdoptGuestCart";
import * as SignOut from "./commands/SignOut";
import * as Authorize from "./commands/Authorize";
import * as CompleteAuthorization from "./commands/CompleteAuthorization";
import * as ExchangeToken from "./commands/ExchangeToken";
import * as RevokeToken from "./commands/RevokeToken";
import * as ChangePassword from "./commands/ChangePassword";
import * as RequestPasswordReset from "./commands/RequestPasswordReset";
import * as ResetPassword from "./commands/ResetPassword";
import * as VerifyEmail from "./commands/VerifyEmail";
import * as ResendEmailVerification from "./commands/ResendEmailVerification";
import * as UpdateProfile from "./commands/UpdateProfile";
import * as SaveAddress from "./commands/SaveAddress";
import * as DeleteAddress from "./commands/DeleteAddress";
import * as AssignRole from "./commands/AssignRole";
import * as SetUserStatus from "./commands/SetUserStatus";
import * as GetAuthorizationRequest from "./queries/GetAuthorizationRequest";
import * as ResolveAccessPolicy from "./queries/ResolveAccessPolicy";
import * as GetCurrentUser from "./queries/GetCurrentUser";
import * as ListUsers from "./queries/ListUsers";
import * as ListAddresses from "./queries/ListAddresses";
import * as ListPasskeys from "./queries/ListPasskeys";
import * as BeginPasskeyRegistration from "./commands/BeginPasskeyRegistration";
import * as FinishPasskeyRegistration from "./commands/FinishPasskeyRegistration";
import * as RenamePasskey from "./commands/RenamePasskey";
import * as DeletePasskey from "./commands/DeletePasskey";
import * as BeginPasskeySignIn from "./commands/BeginPasskeySignIn";
import * as FinishPasskeySignIn from "./commands/FinishPasskeySignIn";
import * as RevokeSession from "./commands/RevokeSession";
import * as RevokeOtherSessions from "./commands/RevokeOtherSessions";
import * as ForgetTrustedDevices from "./commands/ForgetTrustedDevices";
import * as RevokeUserSessions from "./commands/RevokeUserSessions";
import * as GenerateRecoveryCodes from "./commands/GenerateRecoveryCodes";
import * as Totp from "./commands/Totp";
import * as DevicePairing from "./commands/DevicePairing";
import * as GetSecurityOverview from "./queries/GetSecurityOverview";
import * as ExportMyData from "./queries/ExportMyData";
import * as RecordDataExport from "./commands/RecordDataExport";
import * as DeleteAccount from "./commands/DeleteAccount";
import * as PurgeExpiredAccounts from "./commands/PurgeExpiredAccounts";

const context = defineContext({
  name: "identity",
  commands: {
    RecordDataExport,
    DeleteAccount,
    PurgeExpiredAccounts,
    RegisterUser,
    SignIn,
    DemoSignIn,
    VerifySignInCode,
    ResendSignInCode,
    AdoptGuestCart,
    SignOut,
    Authorize,
    CompleteAuthorization,
    ExchangeToken,
    RevokeToken,
    ChangePassword,
    RequestPasswordReset,
    ResetPassword,
    VerifyEmail,
    ResendEmailVerification,
    UpdateProfile,
    SaveAddress,
    DeleteAddress,
    AssignRole,
    SetUserStatus,
    BeginPasskeyRegistration,
    FinishPasskeyRegistration,
    RenamePasskey,
    DeletePasskey,
    BeginPasskeySignIn,
    FinishPasskeySignIn,
    RevokeSession,
    RevokeOtherSessions,
    ForgetTrustedDevices,
    RevokeUserSessions,
    GenerateRecoveryCodes,
    BeginTotpSetup: Totp,
    EnableTotp: Totp,
    DisableTotp: Totp,
    // Dört eşleştirme komutu tek dosyada (DevicePairing); kayıt adları ayrı.
    StartDevicePairing: DevicePairing,
    InspectDevicePairing: DevicePairing,
    ApproveDevicePairing: DevicePairing,
    PollDevicePairing: DevicePairing,
  },
  queries: {
    ExportMyData,
    GetAuthorizationRequest,
    ResolveAccessPolicy,
    GetCurrentUser,
    ListUsers,
    ListAddresses,
    ListPasskeys,
    GetSecurityOverview,
  }
});

/*
 * Oturum ve jeton süreleri: presentation katmanı çerez ömrünü bunlardan okur,
 * bağlamın iç dosyalarına uzanmadan.
 */
export = { ...context, authPolicy };

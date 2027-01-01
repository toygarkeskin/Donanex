"use strict";

import type { RequestHandler } from "express";

import { isDemoUser } from "../../../domain/identity/DemoAccount";
import type { UnitOfWork } from "../../../application/shared/contracts";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** Çıkış ve başka hesaba geçiş açık kalır; bu uçlar Bearer jetonuyla işlem yapmaz. */
const AUTH = /^\/api\/auth(\/|$)/;
/** GET olduğu halde kayıt yazan uç. */
const WRITING_GET = /^\/api\/me\/data-export(\/|$)/;

/**
 * Demo hesabı hiçbir şeyi değiştiremez. İki kat denetim:
 *   1. Yazan her istek burada 403 ile durur.
 *   2. Geçen okuma istekleri veritabanında SALT OKUNUR transaction ile çalışır:
 *      bir okuma ucu yanlışlıkla yazmaya kalkarsa PostgreSQL reddeder.
 */
export function demoReadOnly(unitOfWork: Pick<UnitOfWork, "readOnly">): RequestHandler {
  return (req, res, next) => {
    if (!isDemoUser(req.auth?.userId)) return next();
    const path = req.originalUrl.split("?")[0] ?? "";
    if (AUTH.test(path)) return next();
    if (!SAFE_METHODS.has(req.method) || WRITING_GET.test(path)) {
      res.status(403).json({
        error: "demo_read_only",
        message: "Demo hesabı yalnızca görüntüler; değişiklik kaydedilmez."
      });
      return;
    }
    unitOfWork.readOnly(() => next());
  };
}
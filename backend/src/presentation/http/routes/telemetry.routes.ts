"use strict";

import type { RouteContext } from "../types";

import { Router } from "express";
import { RecordSystemErrorCommand } from "../../../application/system";

/**
 * Tarayıcıdaki JavaScript hatalarının bildirimi. Giriş gerekmez (giriş
 * sayfasındaki hata da görülmeli); hız sınırlı. Yalnızca mesaj ve sayfa yolu
 * alınır; sunucu maskeler (e-posta, uzun sayı, belirteç) ve gruplar.
 * Her zaman 204 döner: bildirimin kendisi tarayıcıda yeni bir hataya yol açmasın.
 */
export function telemetryRoutes({ commands, limiters }: Pick<RouteContext, "commands" | "limiters">): Router {
  const router = Router();

  router.post("/errors", limiters.telemetry, async (req, res) => {
    await commands
      .execute(
        new RecordSystemErrorCommand({
          source: "web",
          message: typeof req.body?.message === "string" ? req.body.message.slice(0, 2000) : null,
          path: req.body?.path,
          requestId: req.id
        })
      )
      .catch(() => undefined);
    res.status(204).end();
  });

  return router;
}

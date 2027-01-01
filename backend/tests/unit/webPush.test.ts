"use strict";

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { WebPushSender, encryptPush, vapidHeader, vapidProblem } from "../../src/infrastructure/notifications/WebPushSender";
import { isPushEndpoint, requirePushSubscription } from "../../src/domain/notifications/PushEndpoint";

const RFC = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg"
};

function anahtarUret() {
  const e = crypto.createECDH("prime256v1");
  e.generateKeys();
  return {
    publicKey: e.getPublicKey("base64url"),
    privateKey: Buffer.from(e.getPrivateKey("hex").padStart(64, "0"), "hex").toString("base64url"),
    subject: "https://donanex.test"
  };
}

test("Web Push: RFC 8291 ek A'daki örnek birebir üretilir", () => {
  const sonuc = encryptPush("When I grow up, I want to be a watermelon", RFC, {
    privateKey: Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url"),
    salt: Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url")
  });
  assert.equal(
    sonuc.toString("base64url"),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
  );
});

test("Web Push: VAPID imzası doğrulanır, eşleşmeyen anahtar yapılandırmada yakalanır", () => {
  const k = anahtarUret();
  const baslik = vapidHeader("https://fcm.googleapis.com/fcm/send/x", k, new Date(1_800_000_000_000));
  const [, bas, govde, imza] = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=/.exec(baslik)!;
  const nokta = Buffer.from(k.publicKey, "base64url");
  const acik = crypto.createPublicKey({
    format: "jwk",
    key: { kty: "EC", crv: "P-256", x: nokta.subarray(1, 33).toString("base64url"), y: nokta.subarray(33).toString("base64url") }
  });
  assert.ok(crypto.verify("sha256", Buffer.from(`${bas}.${govde}`), { key: acik, dsaEncoding: "ieee-p1363" }, Buffer.from(imza, "base64url")));
  assert.deepEqual(JSON.parse(Buffer.from(govde, "base64url").toString()), {
    aud: "https://fcm.googleapis.com",
    exp: 1_800_000_000 + 43_200,
    sub: "https://donanex.test"
  });
  assert.equal(vapidProblem(k), null);
  assert.match(String(vapidProblem({ ...k, privateKey: anahtarUret().privateKey })), /birbirine ait değil/);
  assert.match(String(vapidProblem({ ...k, privateKey: "" })), /biçimi/);
});

test("Web Push: yalnızca bilinen bildirim servislerine istek atılır", () => {
  for (const iyi of [
    "https://fcm.googleapis.com/fcm/send/a:b",
    "https://updates.push.services.mozilla.com/wpush/v2/x",
    "https://web.push.apple.com/x",
    "https://wns2-par02p.notify.windows.com/w/?token=x"
  ]) assert.ok(isPushEndpoint(iyi), iyi);
  for (const kotu of [
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com.saldirgan.test/x",
    "https://fcm.googleapis.com@127.0.0.1/x",
    "https://fcm.googleapis.com:8443/x",
    "https://127.0.0.1/x",
    "https://db/x",
    "https://sahtepush.apple.com/x",
    "https://saldirgan.test/?fcm.googleapis.com/",
    null
  ]) assert.ok(!isPushEndpoint(kotu), String(kotu));
  const endpoint = "https://fcm.googleapis.com/fcm/send/a";
  assert.deepEqual(requirePushSubscription({ endpoint, keys: RFC }), { endpoint, ...RFC });
  assert.throws(() => requirePushSubscription({ endpoint, keys: { ...RFC, auth: "kisa" } }));
  assert.throws(() => requirePushSubscription(undefined));
});

test("Web Push: 404/410 aboneliği düşürür, diğer hatalar fırlar, yönlendirme izlenmez", async () => {
  const istekler: RequestInit[] = [];
  const gonderen = (status: number) =>
    new WebPushSender(anahtarUret(), (async (_u: unknown, s: RequestInit) => {
      istekler.push(s);
      return new Response(null, { status });
    }) as typeof fetch);
  const abone = { endpoint: "https://fcm.googleapis.com/x", ...RFC };
  assert.equal(await gonderen(201).send(abone, "{}"), "sent");
  assert.equal(await gonderen(410).send(abone, "{}"), "gone");
  assert.equal(await gonderen(404).send(abone, "{}"), "gone");
  await assert.rejects(gonderen(500).send(abone, "{}"), /500/);
  assert.ok(istekler.every((i) => i.redirect === "error"));
  assert.equal(new WebPushSender(null).publicKey, null);
});

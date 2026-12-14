// Зонд: сырой ответ ETS mobile_to_web/request (почему пустое тело?).
import { buildQrMaterial } from "../../../../tools/express-cli/src/auth/qr-login.js";
import { signQrRequest } from "../../../../tools/express-cli/src/auth/apigw-signer.js";
import { getEtsBaseUrl, getWebOrigin } from "../../../../tools/express-cli/src/config/loader.js";

const mat = await buildQrMaterial();
const ets = getEtsBaseUrl(mat.config);
const origin = getWebOrigin(mat.config);
const url = `${ets}/api/v1/authentication/qr/mobile_to_web/request`;
const headers = {
  Accept: "application/json, text/plain, */*",
  "Content-Type": "application/json",
  Origin: origin,
  Referer: `${origin}/`,
  ...signQrRequest({ method: "POST", url, body: mat.qrBody, registrationId: mat.registrationId, privateKey: mat.qrSigningKey.privateKey }),
};
console.log("ets base:", ets, "origin:", origin);
const t0 = Date.now();
const res = await fetch(url, { method: "POST", headers, body: mat.qrBody });
const text = await res.text();
console.log(`POST -> ${res.status} ${res.statusText} after ${Date.now() - t0}ms, ct=${res.headers.get("content-type")}, len=${text.length}`);
console.log("body:", text.slice(0, 500) || "(empty)");
// второй запрос сразу — сравнение
const t1 = Date.now();
const res2 = await fetch(url, { method: "POST", headers, body: mat.qrBody });
const t2 = await res2.text();
console.log(`POST#2 -> ${res2.status} after ${Date.now() - t1}ms len=${t2.length}`, t2.slice(0, 300) || "(empty)");
process.exit(0);

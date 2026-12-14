// Засев хранилища express-cli из keytar-кредов клиента eXpress:
// token(+refresh) и полный apigwKeys-блок (cts-ключ из клиента + ed25519/curve25519
// пару CLI минтит сам; подписывать сообщения ими не будем — отправка идёт через
// WS message_new с keys[] чата, Ed25519-подпись payload в этом флоу не используется).
// Секреты в stdout не печатаются.
import { createRequire } from "node:module";
import nacl from "../tools/express-cli/node_modules/tweetnacl/nacl-fast.js";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const keytar = require("C:\\Users\\SKusakin\\AppData\\Local\\Programs\\eXpress\\resources\\app.asar.unpacked\\node_modules\\keytar");
const SERVICE = "eXpress desktop";
const get = async (k) => (await keytar.getPassword(SERVICE, k)) || "";

// хранилище conf(projectName:"express-cli") на Windows = %APPDATA%\express-cli-nodejs\Config\config.json
const CONF_DIR = path.join(process.env.APPDATA, "express-cli-nodejs", "Config");
const CONF_FILE = path.join(CONF_DIR, "config.json");
fs.mkdirSync(CONF_DIR, { recursive: true });
const storeData = fs.existsSync(CONF_FILE) ? JSON.parse(fs.readFileSync(CONF_FILE, "utf8")) : {};
const store = {
  get: (k) => storeData[k],
  set: (k, v) => { storeData[k] = v; },
  flush: () => fs.writeFileSync(CONF_FILE, JSON.stringify(storeData, null, 2)),
};
const b64 = (u8) => Buffer.from(u8).toString("base64");

const [ctsToken, authToken, refreshToken, keysRaw, keyId, serverKeysRaw, ctsServer] = await Promise.all([
  get("auth.user.ctsAuthToken"), get("auth.user.authToken"), get("auth.user.refreshToken"),
  get("auth.encryptionKeys.user"), get("auth.user.keyId"), get("auth.encryptionKeys.server"), get("auth.user.ctsServer"),
]);
console.log("ctsServer:", ctsServer);

// cts-ключ: ищем {body(b64 44 chars=32B), id|publicKeyId} в JSON клиента
const kv = JSON.parse(keysRaw || "{}");
let cts = null;
const findCts = (o, d = 0) => {
  if (!o || typeof o !== "object" || d > 6 || cts) return;
  if (typeof o.body === "string" && (o.publicKeyId || o.id)) {
    const raw = Buffer.from(o.body, "base64");
    if (raw.length === nacl.box.secretKeyLength) cts = { id: String(o.publicKeyId || o.id), priv: new Uint8Array(raw) };
    return;
  }
  Object.values(o).forEach((v) => findCts(v, d + 1));
};
findCts(kv.user ?? kv);
if (!cts && keyId) console.log("cts-ключ по пути не найден, есть keyId", keyId);
if (!cts) { console.log("НЕТ cts-ключа — стоп"); process.exit(2); }
console.log("cts key id:", cts.id);

// signing/encryption CLI-пары (минтим — apigw-эндпоинты не трогаем), серверные — из клиента
// sign-ключ берём аккаунтный (сервер отвергает подписи сгенерированных ключей:
// message_new_error/invalid_keys), пара шифрования — своя
let signing;
const signPriv = kv.signKeys?.private?.body ? Buffer.from(kv.signKeys.private.body, "base64") : null;
if (signPriv && (signPriv.length === 32 || signPriv.length === 64)) {
  const kp = signPriv.length === 32
    ? nacl.sign.keyPair.fromSeed(new Uint8Array(signPriv))
    : nacl.sign.keyPair.fromSecretKey(new Uint8Array(signPriv));
  signing = { keyId: String(kv.signKeys.private.id || kv.signKeys.private.publicKeyId || ""), privateKey: kp };
  if (!signing.keyId) { console.log("ВНИМАНИЕ: у аккаунтного sign-ключа нет id — сервер может отвергнуть подпись"); signing.keyId = crypto.randomUUID(); }
} else {
  console.log("ВНИМАНИЕ: аккаунтный sign-ключ не найден, генерирую новый — отправка будет отклонена");
  signing = { keyId: crypto.randomUUID(), privateKey: nacl.sign.keyPair() };
}
const enc = nacl.box.keyPair();
let serverPub = new Uint8Array(32), serverId = "";
try {
  const sk = JSON.parse(serverKeysRaw || "{}");
  const cand = sk.serverPublicKey || sk.public || sk.body;
  if (typeof cand === "string") serverPub = new Uint8Array(Buffer.from(cand, "base64"));
  serverId = String(sk.id || sk.publicKeyId || "");
} catch (e) { /* дефолты */ }

store.set("apigwKeys", JSON.stringify({
  signingKey: { keyId: signing.keyId, privateKey: b64(signing.privateKey.secretKey), publicKey: b64(signing.privateKey.publicKey) },
  encryptionKey: { keyId: crypto.randomUUID(), privateKey: b64(enc.secretKey), publicKey: b64(enc.publicKey) },
  ctsKey: { keyId: cts.id, privateKey: b64(cts.priv), publicKey: b64(nacl.box.keyPair.fromSecretKey(cts.priv).publicKey) },
  serverPublicKey: b64(serverPub),
  serverPublicKeyId: serverId,
}));

const token = ctsToken || authToken;
store.set("authToken", token);
if (refreshToken) store.set("refreshToken", refreshToken);
store.set("tokenExpiresAt", Date.now() + 25 * 60 * 1000);
store.flush();
console.log("store seeded: token(len", token.length + ") refresh:", refreshToken ? "yes" : "no", "apigwKeys: yes");

// проверка живости токена
const cfgHost = store.get("config")?.host || "express.ibs.ru";
const r = await fetch(`https://${cfgHost}/api/v1/phonebook/profiles/self`, { headers: { Authorization: `Bearer ${token}` } });
console.log("profiles/self:", r.status);
if (r.status === 401 && refreshToken) {
  const rr = await fetch(`https://${cfgHost}/api/v1/ad_integration/token/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  console.log("refresh:", rr.status);
  if (rr.ok) {
    const d = await rr.json();
    const res = d.result ?? d;
    if (res.cts_access_token) {
      store.set("authToken", res.cts_access_token);
      if (res.refresh_token) store.set("refreshToken", res.refresh_token);
      store.set("tokenExpiresAt", Date.now() + 25 * 60 * 1000);
      store.flush();
      const r2 = await fetch(`https://${cfgHost}/api/v1/phonebook/profiles/self`, { headers: { Authorization: `Bearer ${res.cts_access_token}` } });
      console.log("profiles/self после refresh:", r2.status);
    }
  }
}

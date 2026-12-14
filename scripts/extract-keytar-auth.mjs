// Извлечение токена и cts-ключа из хранилища Windows Credential Manager
// (ключи клиента eXpress лежат там через keytar: сервис "eXpress desktop").
// Секреты в stdout не печатаются; сразу передаются в CLI express-cli.
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
const KEYTAR = "C:\\Users\\SKusakin\\AppData\\Local\\Programs\\eXpress\\resources\\app.asar.unpacked\\node_modules\\keytar";
const keytar = require(KEYTAR);
const SERVICE = "eXpress desktop";
const CLI = new URL("../tools/express-cli/dist/index.js", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");

function cli(...args) {
  const r = spawnSync("node", [CLI, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { code: r.status, out: ((r.stdout || "") + (r.stderr || "")).slice(0, 300) };
}

const get = async (k) => (await keytar.getPassword(SERVICE, k)) || "";

const ctsToken = await get("auth.user.ctsAuthToken");
const token = ctsToken || (await get("auth.user.authToken"));
console.log("ctsAuthToken:", ctsToken ? `есть (${ctsToken.length})` : "нет", "| authToken:", (await get("auth.user.authToken")).length || "нет");

const keysRaw = await get("auth.encryptionKeys.user");
console.log("encryptionKeys.user:", keysRaw ? `есть (${keysRaw.length})` : "нет");
let ctsKey = null, ctsKeyId = null;
if (keysRaw) {
  const kv = JSON.parse(keysRaw);
  const findCts = (o, d = 0) => {
    if (!o || typeof o !== "object" || d > 6) return null;
    if (o.body && (o.publicKeyId || o.id)) return { body: o.body, id: o.publicKeyId || o.id };
    for (const v of Object.values(o)) { const r = findCts(v, d + 1); if (r) return r; }
    return null;
  };
  const user = kv.user ?? kv;
  const pk = user.privateKeys ?? user.private_keys ?? user;
  ctsKey = (pk.cts && (pk.cts.body ? pk.cts : { body: pk.cts, id: user.keyId })) || findCts(pk);
  if (ctsKey) ctsKeyId = ctsKey.id || (await get("auth.user.keyId"));
  console.log("cts-ключ:", ctsKey ? `найден (id ${String(ctsKeyId).slice(0, 8)}…, body ${String(ctsKey.body).length})` : "не найден — см. ниже структуру");
}

if (token) {
  const r = cli("auth", "import", token);
  console.log("auth import:", r.code === 0 ? "OK" : "FAIL " + r.out.replace(token, "***"));
  const rt = await get("auth.user.refreshToken");
  if (rt) console.log("refreshToken: доступен", (rt.length || "").toString() ? `(${rt.length})` : "");
}
if (ctsKey && ctsKeyId) {
  const r = cli("auth", "import-cts", ctsKey.body, String(ctsKeyId));
  console.log("auth import-cts:", r.code === 0 ? "OK" : "FAIL " + r.out);
}
const st = cli("auth", "status");
console.log("status:", /Not authenticated/.test(st.out) ? "NOT authenticated" : "authenticated");
if (!token || !ctsKey) {
  const kv = keysRaw ? JSON.parse(keysRaw) : null;
  const shape = (o, p = "", d = 0) => { if (d > 3 || !o || typeof o !== "object") return []; return Object.entries(o).flatMap(([k, v]) => typeof v === "object" ? [`${p}.${k}: {…}`, ...shape(v, p + "." + k, d + 1)] : [`${p}.${k}: ${typeof v}(${String(v).length})`]); };
  if (kv) console.log("структура encryptionKeys.user:\n" + shape(kv).slice(0, 40).join("\n"));
  process.exit(2);
}

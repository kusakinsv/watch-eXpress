// Строит scripts/.secret-signatures.json: сигнатуры реальных значений из
// Credential Manager клиента (файл в .gitignore — сам скрипт секретов не содержит).
import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const keytar = require("C:\\Users\\SKusakin\\AppData\\Local\\Programs\\eXpress\\resources\\app.asar.unpacked\\node_modules\\keytar");
const kv = JSON.parse((await keytar.getPassword("eXpress desktop", "auth.encryptionKeys.user")) || "{}");
const tok = (await keytar.getPassword("eXpress desktop", "auth.user.ctsAuthToken")) || "";
const sigs = [];
const frag = (s) => (s || "").slice(8, 40);
if (kv.privateKeys?.cts?.body) sigs.push(frag(kv.privateKeys.cts.body));
if (kv.privateKeys?.rts?.body) sigs.push(frag(kv.privateKeys.rts.body));
if (kv.signKeys?.private?.body) sigs.push(frag(kv.signKeys.private.body));
if (tok) sigs.push(frag(tok));
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), ".secret-signatures.json");
fs.writeFileSync(out, JSON.stringify({ patterns: sigs.filter(Boolean) }, null, 2));
console.log("signatures written:", out, "count:", sigs.filter(Boolean).length + 1);
// + константа, не зависящая от ротации ключей:
const j = JSON.parse(fs.readFileSync(out, "utf8")); j.patterns.push("cdp-dump-17"); fs.writeFileSync(out, JSON.stringify(j, null, 2));

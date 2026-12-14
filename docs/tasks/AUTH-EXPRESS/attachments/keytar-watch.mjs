// Наблюдатель: пишет в лог хэш токенов из Credential Manager каждые 60с.
// Цель: проверить, обновляет ли десктоп-клиент eXpress сам auth.user.ctsAuthToken /
// auth.user.refreshToken в Credential Manager при своём фоновом refresh.
import { createRequire } from "node:module";
import crypto from "node:crypto";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const keytar = require("C:\\Users\\SKusakin\\AppData\\Local\\Programs\\eXpress\\resources\\app.asar.unpacked\\node_modules\\keytar");
const out = process.env.TEMP + "\\opencode\\keytar-watch.log";
const h = (s) => crypto.createHash("sha256").update(s || "").digest("hex").slice(0, 12);
for (let i = 0; i < 50; i++) {
  const tok = await keytar.getPassword("eXpress desktop", "auth.user.ctsAuthToken");
  const rt = await keytar.getPassword("eXpress desktop", "auth.user.refreshToken");
  const line = `${new Date().toISOString()} tok=${h(tok)}(${(tok || "").length}) rt=${h(rt)}(${(rt || "").length})`;
  fs.appendFileSync(out, line + "\n");
  if (i === 0) console.log(line);
  await new Promise((r) => setTimeout(r, 60_000));
}

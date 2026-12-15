// QR-репетиция: проверяет, что `auth qr` без токена создаёт HTML-страницу с QR
// и кликабельной ссылкой. Реальный токен не трогает: изолированный стор через
// EXPRESS_CLI_CONFIG_DIR. Сам процесс убивается через REHEARSAL_MS.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ENTRY = process.env.CLI_ENTRY || "C:\\.ai-dev\\eXpressBot\\tools\\express-cli\\dist\\index.js";
const REHEARSAL_MS = 10_000;

const configDir = mkdtempSync(join(tmpdir(), "ew-qr-rehearsal-"));
// Только конфиг, без токена — это и есть «первый запуск» (стор = <dir>/config.json).
writeFileSync(
  join(configDir, "config.json"),
  JSON.stringify({ config: { host: "express.ibs.ru", ets_host: "ru.public.express", web_origin: "https://express.ibs.ru", qr_register_ets: true } }),
);
const child = spawn("node", [ENTRY, "auth", "qr"], {
  env: { ...process.env, NODE_OPTIONS: "--use-system-ca", EXPRESS_CLI_CONFIG_DIR: configDir },
});
child.stdout?.on("data", (d) => process.stdout.write("[qr] " + d));
child.stderr?.on("data", (d) => process.stdout.write("[qr!] " + d));

const t0 = Date.now();
const before = new Set(readdirSync(tmpdir()));
let ok = false;
while (Date.now() - t0 < REHEARSAL_MS && !ok) {
  for (const f of readdirSync(tmpdir())) {
    if (!/^express-qr-.*\.html$/.test(f) || before.has(f)) continue;
    const p = join(tmpdir(), f);
    if (readFileSync(p, "utf8").includes("<a href=")) {
      console.log("[OK] page=" + p);
      ok = true;
      break;
    }
  }
  if (!ok) await new Promise((r) => setTimeout(r, 500));
}
try { child.kill(); } catch {}
if (!ok) {
  console.error("[FAIL] страница QR с ссылкой не появилась за " + REHEARSAL_MS + " мс");
  process.exit(1);
}

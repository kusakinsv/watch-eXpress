// Проверка истории git на сигнатуры реальных секретов.
// Сигнатуры лежат в scripts/.secret-signatures.json (gitignored), строится
// make-secret-signatures.mjs — в репозитории секретов нет.
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sigFile = path.join(path.dirname(fileURLToPath(import.meta.url)), ".secret-signatures.json");
const revs = execSync("git rev-list --all", { encoding: "utf8" }).trim().split(/\s+/);
const findInHistory = (p) => {
  try { return execSync(`git grep -l ${JSON.stringify(p)} ` + revs.join(" "), { encoding: "utf8", maxBuffer: 1 << 26 }).trim(); }
  catch (e) { return ""; } // exit 1 = не найдено
};
// канарейка: механизм обязан находить заведомо присутствующую в истории строку,
// иначе «чисто» означает «поиск сломан», а не «секретов нет»
if (!findInHistory("express-watch")) {
  console.log("BROKEN: git grep по истории не нашёл заведомо присутствующий текст — проверка не работает");
  process.exit(1);
}
if (!fs.existsSync(sigFile)) {
  console.log("нет .secret-signatures.json — запусти node scripts/make-secret-signatures.mjs (нужен Credential Manager этой машины; механизм выше уже самопроверен)");
  process.exit(1);
}
const patterns = (JSON.parse(fs.readFileSync(sigFile, "utf8")).patterns || []).filter((p) => p && p.length >= 16);
let bad = 0;
for (const p of patterns) {
  const out = findInHistory(p);
  if (out) { console.log("FOUND signature in history ->", out.split("\n").slice(0, 3).join(" ")); bad++; }
}
console.log(bad ? "SECRETS LEAK" : `history clean (${patterns.length} signatures checked)`);
process.exit(bad ? 1 : 0);

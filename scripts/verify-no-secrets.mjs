// Проверка истории git на сигнатуры реальных секретов.
// Сигнатуры лежат в scripts/.secret-signatures.json (gitignored), строится
// make-secret-signatures.mjs — в репозитории секретов нет.
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sigFile = path.join(path.dirname(fileURLToPath(import.meta.url)), ".secret-signatures.json");
if (!fs.existsSync(sigFile)) {
  console.log("нет .secret-signatures.json — запусти node scripts/make-secret-signatures.mjs");
  process.exit(1);
}
const patterns = (JSON.parse(fs.readFileSync(sigFile, "utf8")).patterns || []).filter((p) => p && p.length >= 16);
const revs = execSync("git rev-list --all", { encoding: "utf8" }).trim().split(/\s+/);
let bad = 0;
for (const p of patterns) {
  try {
    const out = execSync(`git grep -l ${JSON.stringify(p)} ` + revs.join(" "), { encoding: "utf8", maxBuffer: 1 << 26 });
    if (out.trim()) { console.log("FOUND signature in history ->", out.trim().split("\n").slice(0, 3).join(" ")); bad++; }
  } catch (e) { /* exit 1 = не найдено = чисто */ }
}
console.log(bad ? "SECRETS LEAK" : `history clean (${patterns.length} signatures checked)`);
process.exit(bad ? 1 : 0);

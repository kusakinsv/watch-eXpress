import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const norm = (p) => String(p).replace(/[\\/]+/g, '\\').toLowerCase();
const RE = /"(?:[^"\\]|\\.)*express-cli(?:[^"\\]|\\.)*index\.js"/;

export function patchMcpPath(text, projectRoot) {
  const want = join(projectRoot, 'tools', 'express-cli', 'dist', 'index.js');
  const m = RE.exec(text);
  if (!m) return { text, found: false, changed: false, current: null, want };
  let current = null;
  try { current = JSON.parse(m[0]); } catch {}
  if (current && norm(current) === norm(want)) return { text, found: true, changed: false, current, want };
  const out = text.slice(0, m.index) + JSON.stringify(want) + text.slice(m.index + m[0].length);
  return { text: out, found: true, changed: true, current, want };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.argv[2] || process.cwd();
  const dry = process.argv[3] === '--check';
  const file = join(root, 'opencode.json');
  if (!existsSync(file)) { console.error('нет файла ' + file); process.exit(2); }
  const r = patchMcpPath(readFileSync(file, 'utf8'), root);
  if (!r.found) { console.error('в opencode.json нет пути к tools/express-cli/dist/index.js (секция mcp.express)'); process.exit(3); }
  if (r.changed && !dry) {
    if (!existsSync(file + '.bak')) copyFileSync(file, file + '.bak');   // оригинал сохраняем один раз
    writeFileSync(file, r.text);
  }
  console.log(JSON.stringify({ changed: dry ? false : r.changed, needChange: r.changed, was: r.current, now: r.want }));
}

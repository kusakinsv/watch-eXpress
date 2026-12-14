// Одноразовый экстрактор: токен Bearer и общий cts-ключ из запущенного
// десктоп-клиента eXpress (Electron) через Chrome DevTools Protocol.
// Требования: клиент запущен с --remote-debugging-port=9222.
// Секреты в stdout не печатаются; сразу передаются в CLI express-cli.
import { spawnSync } from "node:child_process";

const CDP = "http://127.0.0.1:9222";
const CLI = new URL("../tools/express-cli/dist/index.js", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");

const EXPR = `(async () => {
  const out = { idb: {}, local: {}, session: {}, errors: [] };
  let budget = 300000;
  try {
    const dbs = await indexedDB.databases();
    for (const d of dbs) {
      try {
        const db = await new Promise((res, rej) => { const r = indexedDB.open(d.name); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
        for (const s of [...db.objectStoreNames]) {
          try {
            const [all, keys] = await Promise.all([
              new Promise((res, rej) => { const r = db.transaction(s, 'readonly').objectStore(s).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }),
              new Promise((res, rej) => { const r = db.transaction(s, 'readonly').objectStore(s).getAllKeys(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }),
            ]);
            const recs = all.map((v, i) => {
              const wrap = (v && typeof v === 'object' && 'value' in v) ? v.value : v;
              let json = null;
              if (budget > 0) {
                try { json = JSON.stringify(wrap ?? null, (k, val) => (typeof val === 'string' && val.length > 4000 ? val.slice(0, 4000) : val)); } catch (e) { json = '<unserializable>'; }
                if (json && json.length > 50000) json = json.slice(0, 50000);
                budget -= (json ? json.length : 0);
              }
              return { key: String(keys[i]), json };
            });
            out.idb[d.name + '/' + s] = recs;
          } catch (e) { out.errors.push(d.name + '/' + s + ': ' + e.message); }
        }
        db.close();
      } catch (e) { out.errors.push(d.name + ': ' + e.message); }
    }
  } catch (e) { out.errors.push('idb: ' + e.message); }
  const grab = st => { const o = {}; for (let i = 0; i < st.length; i++) { const k = st.key(i); o[k] = st.getItem(k); } return o; };
  try { out.local = grab(localStorage); } catch (e) { out.errors.push('localStorage: ' + e.message); }
  try { out.session = grab(sessionStorage); } catch (e) { out.errors.push('sessionStorage: ' + e.message); }
  return JSON.stringify(out);
})()`;

async function evaluate(wsUrl) {
  const ws = new WebSocket(wsUrl, { headers: { Origin: "http://127.0.0.1:9222", "User-Agent": "DevTools (Protocol/1.3)" } });
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("ws open failed")); });
  const got = new Promise((res, rej) => {
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { if (d.error) rej(new Error(JSON.stringify(d.error))); else if (d.result?.exceptionDetails) rej(new Error("page exc: " + (d.result.exceptionDetails.exception?.description || d.result.exceptionDetails.text || JSON.stringify(d.result.exceptionDetails)).slice(0, 400))); else res(d.result.result.value); } };
    setTimeout(() => rej(new Error("cdp timeout")), 30000);
  });
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: EXPR, returnByValue: true, awaitPromise: true } }));
  const value = await got;
  ws.close();
  return value;
}

function cli(...args) {
  const r = spawnSync("node", [CLI, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { code: r.status, out: (r.stdout || "") + (r.stderr || "") };
}

function redact(s) { return s.length > 40 ? s.slice(0, 8) + "…" + s.slice(-6) + ` (len ${s.length})` : s; }

function walkStrings(obj, path, found, depth = 0) {
  if (depth > 8 || obj == null) return;
  if (typeof obj === "string") { found.push({ path: path.join("."), value: obj }); return; }
  if (typeof obj !== "object") return;
  for (const [k, v] of Object.entries(obj)) { walkStrings(v, [...path, k], found, depth + 1); }
}

const targets = await (await fetch(`${CDP}/json`)).json();
const pages = targets.filter((t) => ["page", "background_page", "other"].includes(t.type) && t.webSocketDebuggerUrl);
if (!pages.length) throw new Error("no debuggable targets — is eXpress started with --remote-debugging-port=9222?");
console.log(`targets: ${pages.length}`);

let token = null, cts = null, dumpPath = null;
for (const p of pages) {
  let data;
  try { data = await evaluate(p.webSocketDebuggerUrl); } catch (e) { console.log(`  [skip ${p.url}] ${e.message}`); continue; }
  if (!data) continue;
  if (typeof data === "string") { try { data = JSON.parse(data); } catch (e) { console.log("  unparseable payload"); continue; } }
  const strings = [];
  for (const [store, recs] of Object.entries(data.idb || {})) for (const rec of recs || []) {
    if (!rec.json) continue;
    let parsed = rec.json; try { parsed = JSON.parse(rec.json); } catch (e) {}
    walkStrings(parsed, [store, rec.key], strings);
  }
  for (const [k, v] of Object.entries(data.local || {})) if (typeof v === "string") strings.push({ path: `localStorage.${k}`, value: v });
  for (const [k, v] of Object.entries(data.session || {})) if (typeof v === "string") strings.push({ path: `sessionStorage.${k}`, value: v });

  const jwtLike = strings.filter((s) => s.value.length > 60 && /^[A-Za-z0-9_\-]+(\.[A-Za-z0-9_\-]+){1,2}$/.test(s.value));
  const authNamed = strings.filter((s) => /token|authori[sz]|bearer|jwt/i.test(s.path) && s.value.length > 40 && !jwtLike.includes(s));
  const keyHit = strings.find((s) => /\.privateKeys\.cts\.body$|\.cts\.body$/i.test(s.path));
  const keyIdHit = strings.find((s) => /cts/i.test(s.path) && /\.publicKeyId$|key_?id$/i.test(s.path));

  console.log(`  [${p.url}] strings=${strings.length} jwt-like=${jwtLike.length} auth-named=${authNamed.length} ctsKey=${keyHit ? "yes" : "no"}`);
  if (!token) for (const cand of [...jwtLike, ...authNamed]) {
    if (!token) { const r = cli("auth", "import", cand.value); if (r.code === 0) { token = cand; console.log(`  token imported from ${cand.path} (${redact(cand.value)})`); } }
  }
  if (keyHit && !cts) {
    const idc = keyIdHit?.value || (() => {
      const m = JSON.stringify(data).match(/"cts"\s*:\s*\{[^}]*"publicKeyId"\s*:\s*"([^"]+)"/); return m && m[1];
    })();
    if (idc) {
      const r = cli("auth", "import-cts", keyHit.value, idc);
      console.log(`  cts key from ${keyHit.path}: ${r.code === 0 ? "imported" : "FAILED: " + r.out.slice(0, 200)}`);
      if (r.code === 0) cts = true;
    } else console.log("  cts key body найден, publicKeyId — нет");
  }
  if (!token || !cts) {
    // Дамп с секретами — за пределы дерева репозитория (в %TEMP%\opencode)
    const { mkdir, writeFile } = await import("node:fs/promises");
    const os = await import("node:os");
    const dir = (os.tmpdir() + "\\opencode").replace(/\\\\/g, "\\");
    await mkdir(dir, { recursive: true });
    dumpPath = `${dir}\\cdp-dump-${Date.now()}.json`;
    await writeFile(dumpPath, JSON.stringify(data, null, 1));
    console.log(`  structure dumped (values up to 4000 chars!) to ${dumpPath} — секреты, НЕ коммитить`);
  }
  if (token && cts) break;
}

const st = cli("auth", "status");
console.log("auth status:", /Not authenticated/.test(st.out) ? "NOT authenticated" : "authenticated (token stored)");
if (!token || !cts) { console.log("НЕ ЗАВЕРШЕНО: нужен разбор дампа"); process.exit(2); }

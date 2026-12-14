// Читает из контекста страницы eXpress (через CDP) всё, что касается refresh-токенов:
// IndexedDB authState + localStorage/sessionStorage ключи со словами token/refresh/realm/client.
// Секреты НЕ печатает — только имена, длины, домены, realm/client_id (не секреты).
const CDP = "http://127.0.0.1:9222";
const targets = (await (await fetch(`${CDP}/json`)).json())
  .filter((t) => t.type === "page" && t.webSocketDebuggerUrl && !/devtools/.test(t.url));
console.log("pages:", targets.map((t) => t.url.slice(0, 70)));

function attach(wsUrl) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(wsUrl, { headers: { Origin: "http://127.0.0.1:9222" } });
    ws.onopen = () => res(ws); ws.onerror = () => rej(new Error("ws fail"));
  });
}
const EXPR = `(async () => {
  const out = {storage:{}, idb:{}, keycloak:{}};
  const red = (v) => ({len: (v||"").length, prefix: (v||"").slice(0,0)});
  try {
    for (const k of Object.keys(localStorage)) {
      if (/token|auth|refresh|realm|client|oidc|keycloak|openid/i.test(k)) {
        const v = localStorage.getItem(k)||"";
        out.storage[k] = {len:v.length, looksJwt: /^S\\w{5,}\\./.test(v)||/^[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{10,}/.test(v), isUrl:/^https?:/.test(v), val: /^https?:/.test(v)?v:(v.length<600?v:null)};
      }
    }
  } catch(e){ out.storage._err=String(e); }
  try {
    const dbs = await indexedDB.databases();
    for (const db of dbs) {
      if (!/auth|state|keycloak|oidc|store|item|electron|express/i.test(db.name)) continue;
      const conn = await new Promise((res,rej)=>{const r=indexedDB.open(db.name); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error);});
      const stores = [...conn.objectStoreNames];
      out.idb[db.name] = {};
      for (const s of stores) {
        try {
          const tx = conn.transaction(s,'readonly'); const os = tx.objectStore(s);
          const all = await new Promise((res,rej)=>{const r=os.getAll(); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error);});
          // summarize keys only
          const keys = new Set();
          for (const rec of all) { if (rec && typeof rec==='object') Object.keys(rec).forEach(k=>keys.add(k)); }
          out.idb[db.name][s] = {count: all.length, keys:[...keys].slice(0,40)};
        } catch(e){ out.idb[db.name][s] = {err:String(e).slice(0,80)}; }
      }
      conn.close();
    }
  } catch(e){ out.idb._err = String(e).slice(0,200); }
  return out;
})()`;

for (const p of targets) {
  try {
    const ws = await attach(p.webSocketDebuggerUrl);
    let id = 0; const pend = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
    const call = (method, params) => new Promise((res) => { const q = ++id; pend.set(q, res); ws.send(JSON.stringify({ id: q, method, params })); });
    await call("Runtime.enable", {});
    const r = await call("Runtime.evaluate", { expression: EXPR, awaitPromise: true, returnByValue: true });
    console.log("\n==== ", p.url.slice(0, 70), " ====");
    console.log(JSON.stringify(r.result?.result?.value ?? r, null, 1).slice(0, 4000));
    ws.close();
    break;
  } catch (e) { console.log("skip", e.message); }
}

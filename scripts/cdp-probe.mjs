// РњРёРЅРё-РїСЂРѕР±Р° CDP: РїСЂРѕРІРµСЂСЏРµРј РґРѕСЃС‚СѓРїРЅРѕСЃС‚СЊ evaluate Рё РіРґРµ Р»РµР¶РёС‚ authState.
const CDP = "http://127.0.0.1:9222";
const targets = await (await fetch(`${CDP}/json`)).json();
const pages = targets.filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
console.log("pages:", pages.map((p) => p.url.slice(0, 60)));

async function evaluate(wsUrl, expression) {
  const ws = new WebSocket(wsUrl, { headers: { Origin: "http://127.0.0.1:9222", "User-Agent": "DevTools (Protocol/1.3)" } });
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("ws open failed")); ws.onclose = (e) => rej(new Error(`ws closed ${e.code} ${e.reason}`)); });
  const out = await new Promise((res, rej) => {
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) res(d); setTimeout(() => rej(new Error("timeout")), 20000); };
  });
  ws.close();
  return out;
}

for (const p of pages) {
  console.log("--- target:", p.url.slice(0, 80));
  try {
    const r = await evaluate(p.webSocketDebuggerUrl, `(async()=>{const dbs=await indexedDB.databases();return JSON.stringify({ok:true,dbs:await Promise.all(dbs.map(async d=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open(d.name);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});const names=[...db.objectStoreNames];db.close();return {name:d.name,stores:names}}))});})()`);
    console.log(JSON.stringify(r.result ?? r.error, null, 1).slice(0, 1500));
  } catch (e) { console.log("ERR:", e.message); }
}

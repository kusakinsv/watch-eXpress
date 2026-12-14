// CDP-рекордер HTTP-трафика клиента eXpress: пишет в JSON все запросы/ответы,
// похожие на флоу аутентификации/добавления устройства. Bearer/подписи — редACT.
// Запуск: node cdp-http-record.mjs [мс]  (нужен клиент с --remote-debugging-port=9222)
import fs from "node:fs";

const MS = Number(process.argv[2] || 180000);
const OUT = (process.env.TEMP || "/tmp") + "\\opencode\\cdp-http-capture.json";
const MATCH = /(authentication|qr|registration|register|device|ad_integration|kdc|token|session)/i;
const REDACT = (s) =>
  (s || "").replace(/(Bearer\s+)[A-Za-z0-9._-]{12,}/gi, "$1«redacted»")
    .replace(/"((?:authorization|registration_token|registration_key|private_key|access_token|refresh_token|cts_registration_token|rts_registration_token|temp_token|auth_token|cts_priv_key_body|rts_priv_key_body))"\s*:\s*"[^"]{16,}"/gi,
      '"$1":"«redacted»"');

const CDP = "http://127.0.0.1:9222";
const targets = await (await fetch(`${CDP}/json`)).json();
const pages = targets.filter((t) => ["page", "background_page"].includes(t.type) && t.webSocketDebuggerUrl);
console.log("targets:", pages.length);
const events = [];
const pending = new Map(); // requestId -> event object in array

function attach(wsUrl) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(wsUrl, { headers: { Origin: "http://127.0.0.1:9222" } });
    ws.onopen = () => res(ws);
    ws.onerror = () => rej(new Error("ws fail"));
  });
}

for (const p of pages) {
  let ws;
  try { ws = await attach(p.webSocketDebuggerUrl); } catch { continue; }
  let id = 0;
  const send = (method, params) => ws.send(JSON.stringify({ id: ++id, method, params: params || {} }));
  const respBodies = new Map(); // id -> {ws, url}
  ws.onmessage = async (m) => {
    const d = JSON.parse(m.data);
    if (d.method === "Network.requestWillBeSent") {
      const r = d.params.request;
      if (!MATCH.test(r.url)) return;
      const ev = { time: new Date().toISOString(), url: r.url, method: r.method,
        headers: Object.fromEntries(Object.entries(r.headers || {}).filter(([k]) =>
          /authorization|express|content-type|origin|referer|user-agent|nonce|digest|created|signature|target/i.test(k))),
        body: (r.postData || "").slice(0, 1500), rid: d.params.requestId };
      Object.keys(ev.headers).forEach((k) => (ev.headers[k] = REDACT(ev.headers[k])));
      ev.body = REDACT(ev.body);
      events.push(ev);
      pending.set(d.params.requestId, ev);
      console.log(r.method, r.url.replace("https://express.ibs.ru", ""), (r.postData || "").slice(0, 120));
    } else if (d.method === "Network.responseReceived") {
      const ev = pending.get(d.params.requestId);
      if (ev) ev.status = d.params.response.status;
    } else if (d.method === "Network.loadingFinished") {
      const ev = pending.get(d.params.requestId);
      if (ev) {
        try {
          const rb = await new Promise((res) => {
            const qid = ++id;
            const h = (msg) => { const j = JSON.parse(msg.data); if (j.id === qid) { ws.removeEventListener?.("message", h); res(j.result); } };
            ws.addEventListener("message", h);
            ws.send(JSON.stringify({ id: qid, method: "Network.getResponseBody", params: { requestId: d.params.requestId } }));
            setTimeout(() => res(null), 3000);
          });
          if (rb?.body) { ev.response = REDACT(rb.body).slice(0, 1500); ev.b64 = !!rb.base64Encoded; }
        } catch { /* тело недоступно */ }
      }
    } else if (d.method === "Network.webSocketFrameSent" || d.method === "Network.webSocketFrameReceived") {
      const pl = d.params.response?.payloadData || "";
      if (pl && /authenticate|registration|register|token/i.test(pl))
        events.push({ ws: d.method, time: new Date().toISOString(), payload: REDACT(pl).slice(0, 1200) });
    }
  };
  send("Network.enable");
  send("Network.setAttachDebugging", { maxTotalBufferSize: 100000000, maxResourceBufferSize: 20000000 });
}

const save = () => { try { fs.writeFileSync(OUT, JSON.stringify(events, null, 1)); } catch (e) { console.log("save err", e.message); } };
setInterval(save, 10_000);
setTimeout(() => {
  save();
  console.log("saved:", OUT, "events:", events.length);
  process.exit(0);
}, MS);

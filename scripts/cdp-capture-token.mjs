// Перехват живого Bearer-токена из трафика запущенного клиента eXpress (CDP):
// слушает Network-события страницы, вытаскивает Authorization из REST-запросов
// и кадры WS authenticate. Найденный токен проверяет и сеет в Conf. Секреты не печатает.
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(path.join(process.cwd(), "noop.js")); // cwd = tools/express-cli
const Conf0 = require("conf");
const Conf = Conf0.default || Conf0;
const store = new Conf({ projectName: "express-cli" });

const CDP = "http://127.0.0.1:9222";
const targets = await (await fetch(`${CDP}/json`)).json();
const pages = targets.filter((t) => ["page", "background_page"].includes(t.type) && t.webSocketDebuggerUrl);
console.log("targets:", pages.length);

function attach(wsUrl) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(wsUrl, { headers: { Origin: "http://127.0.0.1:9222" } });
    ws.onopen = () => res(ws);
    ws.onerror = () => rej(new Error("ws fail"));
    ws.onclose = (e) => rej(new Error("ws close " + e.code));
  });
}

async function harvest(ws, ms) {
  let id = 0;
  const send = (method, params) => ws.send(JSON.stringify({ id: ++id, method, params: params || {} }));
  const found = new Set();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === "Network.requestWillBeSent") {
      const h = d.params.request.headers || {};
      const a = h.Authorization || h.authorization;
      if (a && a.startsWith("Bearer ") && a.length > 40) found.add(a.slice(7));
    } else if (d.method === "Network.webSocketFrameSent") {
      const p = d.params.response?.payloadData || "";
      const mtc = p.match(/"token"\s*:\s*"([^"]{40,})"/) || p.match(/authentication["\s:.]*Bearer (\S{40,})/i);
      if (mtc) found.add(mtc[1]);
    }
  };
  send("Network.enable");
  send("Network.setAttachDebugging", { maxTotalBufferSize: 50000000, maxResourceBufferSize: 10000000 });
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (found.size) {
      const token = [...found].pop();
      const r = await fetch("https://express.ibs.ru/api/v1/phonebook/profiles/self", { headers: { Authorization: `Bearer ${token}` } });
      if (r.ok) return token;
      console.log("  кандидат #%d не валиден, жду дальше", found.size);
      found.clear();
    }
    await new Promise((r2) => setTimeout(r2, 1000));
  }
  return null;
}

for (const p of pages) {
  try {
    const ws = await attach(p.webSocketDebuggerUrl);
    console.log("harvesting:", p.url.slice(0, 60));
    const token = await harvest(ws, Number(process.argv[2] || 60000));
    ws.close();
    if (token) {
      store.set("authToken", token);
      store.set("tokenExpiresAt", Date.now() + 25 * 60 * 1000);
      console.log("LIVE TOKEN captured и засеян (len", token.length + ")");
      process.exit(0);
    }
    console.log("  ничего не перехвачено за окно");
  } catch (e) { console.log("  [skip]", e.message); }
}
console.log("НЕ УДАЛОСЬ");
process.exit(2);

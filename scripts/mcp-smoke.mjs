// Смоук MCP-сервера: initialize + tools/list через stdio (без OpenCode).
import { spawn } from "node:child_process";
const child = spawn("node", ["C:\\.ai-dev\\eXpressBot\\tools\\express-cli\\dist\\index.js", "mcp"], {
  env: { ...process.env, NODE_OPTIONS: "--use-system-ca" }, stdio: ["pipe", "pipe", "inherit"],
});
let buf = "";
const pending = new Map();
let id = 0;
const rpc = (method, params, notify) => new Promise((res) => {
  const mid = notify ? null : ++id;
  if (mid) pending.set(mid, res);
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: mid, method, params }) + "\n");
  return mid ? undefined : res(true);
});
child.stdout.on("data", (d) => {
  buf += d.toString();
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    try { const m = JSON.parse(line); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } } catch (e) {}
  }
});
await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "0" } });
await rpc("notifications/initialized", null, true);
const tools = await rpc("tools/list", {});
console.log("tools:", tools.tools.map((t) => t.name).join(", "));
const self = await rpc("tools/call", { name: "contacts_self", arguments: {} });
const txt = JSON.stringify(self).slice(0, 200);
console.log("contacts_self:", /name|Кусакин|error/.test(txt) ? txt : txt);
child.kill();
process.exit(0);

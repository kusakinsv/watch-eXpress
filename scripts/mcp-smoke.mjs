// Смоук MCP-сервера: initialize + tools/list + contacts_self через stdio (без OpenCode).
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const CLI = fileURLToPath(new URL("../tools/express-cli/dist/index.js", import.meta.url));
const child = spawn("node", [CLI, "mcp"], {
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
const fail = (msg) => { console.error("SMOKE FAIL:", msg); child.kill(); process.exit(1); };
await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "0" } });
await rpc("notifications/initialized", null, true);
const tools = await rpc("tools/list", {});
if (!tools?.tools?.length) fail("tools/list пуст");
const names = tools.tools.map((t) => t.name);
for (const need of ["send_message", "messages_list", "wait_for_messages", "contacts_self"])
  if (!names.includes(need)) fail(`нет инструмента ${need}`);
const self = await rpc("tools/call", { name: "contacts_self", arguments: {} });
if (self?.isError) fail("contacts_self ошибка: " + JSON.stringify(self).slice(0, 300));
let profile = null;
try { profile = JSON.parse(self.content?.[0]?.text || "null"); } catch (e) {}
if (profile?.active !== true) fail("профиль не активен (токен?): " + JSON.stringify(self).slice(0, 300));
console.log(`OK: tools=${names.length}, профиль активен`);
child.kill();
process.exit(0);

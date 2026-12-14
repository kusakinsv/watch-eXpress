// Ждём свежий токен в keytar-крдоах клиента (после его рестарта) и переливаем
// в хранилище express-cli (через тот же Conf). Секреты не печатаем.
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(path.join(process.cwd(), "noop.js")); // cwd должен быть tools/express-cli — от там резолвятся conf/keytar-зависимости
const keytar = require("C:\\Users\\SKusakin\\AppData\\Local\\Programs\\eXpress\\resources\\app.asar.unpacked\\node_modules\\keytar");
const Conf0 = require("conf");
const Conf = Conf0.default || Conf0;
const store = new Conf({ projectName: "express-cli" });
const get = async (k) => (await keytar.getPassword("eXpress desktop", k)) || "";
const old = store.get("authToken");
const t0 = Date.now();
while (Date.now() - t0 < 120000) {
  const t = await get("auth.user.ctsAuthToken");
  if (t && t !== old) {
    const r = await fetch("https://express.ibs.ru/api/v1/phonebook/profiles/self", { headers: { Authorization: `Bearer ${t}` } });
    if (r.ok) {
      const exp = Number(await get("auth.user.tokenExpiresAt")) || Date.now() + 25 * 60 * 1000;
      store.set("authToken", t);
      store.set("refreshToken", (await get("auth.user.refreshToken")) || null);
      store.set("tokenExpiresAt", exp - 120000);
      const prof = await r.json();
      console.log("SEED OK:", (prof.result?.profile || prof.profile || {}).name || "?", "| expires:", new Date(exp).toISOString());
      process.exit(0);
    }
  }
  await new Promise((res) => setTimeout(res, 3000));
}
console.log("TIMEOUT: свежий токен так и не появился");
process.exit(1);

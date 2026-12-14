const fs = require("fs");
const m = fs.readFileSync("scripts/extract-desktop-auth.mjs", "utf8");
const s = m.match(/const EXPR = `([\s\S]*?)`;/)[1];
fs.writeFileSync(".superpowers/sdd/2026-12-14-express-opencode-bridge/expr.js", s);
try { new Function(s); console.log("EXPR parses OK, len", s.length); }
catch (e) { console.log("PARSE ERR:", e.message); }

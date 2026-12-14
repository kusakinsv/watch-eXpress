import { selectNew } from "../.opencode/plugins/express-watch/core.mjs";
import { runCli } from "../.opencode/plugins/express-watch/cli.mjs";

const CHAT_ID = "5a4d0ed5-28e5-52a1-a3dd-e76e343fbe9f";

const r = await runCli(["messages", "list", CHAT_ID, "-n", "20", "-o", "json"], 60_000);
if (!r.ok) {
  console.error(`FAIL: poll code=${r.code} err=${(r.stderr || r.stdout).slice(0, 300)}`);
  process.exit(1);
}
let msgs;
try {
  msgs = JSON.parse(r.stdout);
} catch (e) {
  console.error(`FAIL: stdout is not JSON: ${e}`);
  process.exit(1);
}
if (!Array.isArray(msgs) || msgs.some((m) => typeof m?.sync_id !== "string")) {
  console.error("FAIL: unexpected JSON shape (expected array of {sync_id,...})");
  process.exit(1);
}
const allIds = msgs.map((m) => m.sync_id);
const newOnSeenAll = selectNew(msgs, allIds);
const executable = selectNew(msgs, []);
if (newOnSeenAll.length !== 0) {
  console.error(`FAIL: selectNew with full seen returned ${newOnSeenAll.length} msgs`);
  process.exit(1);
}
console.log(`OK: poll=${msgs.length}, new=0, filter ok (executable-now=${executable.length})`);

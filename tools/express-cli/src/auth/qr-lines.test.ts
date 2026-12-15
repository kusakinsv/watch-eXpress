import test from "node:test";
import assert from "node:assert/strict";
import { qrStep1Lines } from "./qr-login.js";

test("qrStep1Lines: TTY-вывод содержит QR-арт, id и ссылку", () => {
  const joined = qrStep1Lines("▄▀▄ ART ▀▄", "rid-1", "file:///tmp/express-qr-rid-1.html").join("\n");
  assert.ok(joined.includes("▄▀▄ ART ▀▄"));
  assert.ok(joined.includes("rid-1"));
  assert.ok(joined.includes("file:///tmp/express-qr-rid-1.html"));
});

test("qrStep1Lines: не-TTY без арта — секрета нет, id и ссылка на месте", () => {
  const joined = qrStep1Lines(null, "rid-2", "file:///tmp/express-qr-rid-2.html").join("\n");
  assert.ok(!joined.includes("ART"));
  assert.ok(joined.includes("rid-2"));
  assert.ok(joined.includes("file:///tmp/express-qr-rid-2.html"));
});

test("qrStep1Lines: без страницы (openQr упал) и без арта — только шапка и id", () => {
  const joined = qrStep1Lines(null, "rid-3", null).join("\n");
  assert.ok(joined.includes("rid-3"));
  assert.ok(!joined.includes("file://"));
});

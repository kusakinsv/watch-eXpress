import test from "node:test";
import assert from "node:assert/strict";
import { qrPageHtml } from "./qr-browser.js";

test("qrPageHtml содержит кликабельную ссылку на сам файл и registration_id", () => {
  const html = qrPageHtml("rid-1", "data:image/png;base64,AAA", "file:///tmp/express-qr-rid-1.html");
  assert.ok(html.includes('<a href="file:///tmp/express-qr-rid-1.html"'));
  assert.ok(html.includes("rid-1"));
  assert.ok(html.includes('<img src="data:image/png;base64,AAA"'));
});

test("qrPageHtml не печатает секретный payload", () => {
  const html = qrPageHtml("rid-1", "data:image/png;base64,AAA", "file:///x.html");
  assert.ok(!html.includes("registration_token"));
  assert.ok(!html.includes("registration_key"));
});

test("writeQrPage пишет страницу и возвращает путь/URL, closeQrPage удаляет её", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ew-qr-"));
  const w = writeQrPage("<html>qr</html>", "rid-9", dir);
  assert.equal(basename(w.filePath), "express-qr-rid-9.html");
  assert.ok(existsSync(w.filePath));
  assert.ok(w.fileUrl.startsWith("file:///") || w.fileUrl.startsWith("file://"));
  assert.equal(closeQrPage(), true);
  assert.equal(existsSync(w.filePath), false);
  assert.equal(closeQrPage(), false);                 // повторно — не бросает
  assert.equal(removeQrPage(join(dir, "нет.html")), false);
  rmSync(dir, { recursive: true, force: true });
});

import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import { writeQrPage, closeQrPage, removeQrPage } from "./qr-browser.js";

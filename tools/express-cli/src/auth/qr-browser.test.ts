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

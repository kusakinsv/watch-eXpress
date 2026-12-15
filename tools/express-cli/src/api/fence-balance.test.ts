import test from "node:test";
import assert from "node:assert/strict";
import { balanceFences, buildTextPayload } from "./messaging-ws.js";

test("balanceFences докрывает незакрытый fenced-блок", () => {
  assert.equal(balanceFences("а ``` б"), "а ``` б\n```");
});

test("balanceFences не трогает парные блоки и пустой текст", () => {
  assert.equal(balanceFences("``` a ``` b"), "``` a ``` b");
  assert.equal(balanceFences(""), "");
});

test("buildTextPayload отдаёт закрытый блок даже из сломанного body", () => {
  const raw = JSON.parse(buildTextPayload("код:\n```\nlet x = 1;", "h1", "c1"));
  assert.ok(raw.body.endsWith("```"));
  assert.equal((raw.body.match(/```/g) ?? []).length % 2, 0);
});

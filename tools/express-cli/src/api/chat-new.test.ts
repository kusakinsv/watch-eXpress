import test from "node:test";
import assert from "node:assert/strict";
import { buildChatNewPayload } from "./websocket.js";

test("buildChatNewPayload собирает тело chat_new для канала", () => {
  assert.deepEqual(buildChatNewPayload("channel", "OpenCode Watch X", ["h1"]), {
    chat_type: "channel",
    members: ["h1"],
    name: "OpenCode Watch X",
    description: "",
    threads_enabled: false,
  });
});

test("buildChatNewPayload для DM сохраняет прежний порядок members", () => {
  assert.deepEqual(buildChatNewPayload("chat", "personal chat", ["hTarget", "hMine"]).members, [
    "hTarget",
    "hMine",
  ]);
});

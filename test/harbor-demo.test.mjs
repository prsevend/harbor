import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = fs.readFileSync(path.join(ROOT, "public", "harbor-demo.js"), "utf8");
const sandbox = { window: {}, setTimeout: setTimeout };
vm.runInNewContext(source, sandbox);
const HarborDemo = sandbox.window.HarborDemo;

test("dashboard page loads harbor-demo.js before app.js", () => {
  const html = fs.readFileSync(path.join(ROOT, "public", "index.html"), "utf8");
  const demoAt = html.indexOf('src="harbor-demo.js"');
  const appAt = html.indexOf('src="app.js"');
  assert.ok(demoAt >= 0, "harbor-demo.js script tag is missing");
  assert.ok(appAt > demoAt, "harbor-demo.js must load before app.js");
});

test("HarborDemo exposes Codex, Claude Code, DeepSeek Harness and Antigravity providers", () => {
  const ids = HarborDemo.providerIds;
  assert.ok(ids.includes("deepseek"));
  assert.equal(ids.includes("harness"), false);
  assert.equal(ids.includes("gpt"), false);
  ["codex", "claude", "deepseek", "antigravity"].forEach(function (id) {
    assert.ok(ids.includes(id), "missing demo provider " + id);
    assert.ok(HarborDemo.modelsFor(id).length > 0, "missing models for " + id);
  });
});

test("HarborDemo state carries fake usage, limits, agents and parent links", () => {
  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  const state = HarborDemo.state(now);
  assert.equal(state.demo, true);
  assert.equal(state.connections.length, 0);
  assert.equal(state.providers.length, 4);
  assert.equal(state.providers.find(function (provider) { return provider.id === "codex"; }).name, "Codex");
  assert.equal(state.providers.find(function (provider) { return provider.id === "claude"; }).name, "Claude Code");
  assert.equal(state.providers.find(function (provider) { return provider.id === "deepseek"; }).name, "DeepSeek Harness");
  state.providers.forEach(function (provider) {
    assert.ok(provider.tokens.total > 0);
    assert.ok(provider.costUsd > 0);
    assert.ok(Array.isArray(provider.limits) && provider.limits.length >= 2);
    assert.ok(Array.isArray(provider.sessions) && provider.sessions.length > 0);
    const series = state.usageSeries.providers[provider.id];
    assert.ok(Array.isArray(series.daily) && series.daily.length >= 90);
    assert.ok(Array.isArray(series.sessions) && series.sessions.length > 0);
    const day = series.daily[series.daily.length - 1];
    assert.ok(day.tokens > 0);
    assert.ok(day.models.length > 0);
    assert.equal(day.models.reduce(function (sum, item) { return sum + item.tokens.total; }, 0), day.tokens);
  });
  const ids = new Set(state.agents.map(function (agent) { return agent.id; }));
  const linked = state.agents.filter(function (agent) { return agent.parentId; });
  assert.ok(linked.length >= 3);
  linked.forEach(function (agent) { assert.ok(ids.has(agent.parentId)); });
  assert.ok(state.agents.some(function (agent) { return agent.status === "running"; }));
  assert.ok(state.agents.some(function (agent) { return agent.status === "completed"; }));
});

test("HarborDemo conversations work as fake chats and accept demo replies", async () => {
  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  const list = HarborDemo.conversations(now);
  assert.ok(list.length >= 5);
  const providers = new Set(list.map(function (item) { return item.provider; }));
  ["codex", "claude", "deepseek", "antigravity"].forEach(function (id) { assert.ok(providers.has(id)); });
  assert.equal(providers.has("harness"), false);
  const first = HarborDemo.conversation(list[0].provider, list[0].id, now);
  assert.ok(first && first.messages.length >= 2);
  assert.equal(HarborDemo.isDemoConversation(first), true);
  const deepseekChats = list.filter(function (item) { return item.provider === "deepseek"; });
  assert.ok(deepseekChats.length >= 1);
  deepseekChats.forEach(function (item) {
    const chat = HarborDemo.conversation(item.provider, item.id, now);
    const replies = chat.messages.filter(function (message) { return message.role === "assistant"; });
    assert.ok(replies.length >= 1);
    replies.forEach(function (message) {
      assert.ok(String(message.thinking || "").trim().length > 0, "demo chat reply needs thinking");
    });
  });

  const created = HarborDemo.createConversation({ provider: "claude", model: "claude-sonnet-5-5" }, "Hello demo");
  assert.equal(created.provider, "claude");
  assert.equal(created.messages[0].text, "Hello demo");
  assert.ok(created.messages[1].text.includes("Demo reply"));
  assert.ok(String(created.messages[1].thinking || "").trim().length > 0);
  const result = await HarborDemo.sendMessage(created, "Follow up");
  assert.equal(result.ok, true);
  const updated = HarborDemo.conversation("claude", created.id);
  assert.equal(updated.messages.length, 4);
  assert.ok(updated.messages[3].text.includes("Follow up"));
  assert.ok(String(updated.messages[3].thinking || "").trim().length > 0);

  const baseResult = await HarborDemo.sendMessage(first, "Base chat follow up");
  assert.equal(baseResult.ok, true);
  const baseUpdated = HarborDemo.conversation(first.provider, first.id);
  assert.equal(baseUpdated.messages.length, first.messages.length + 2);
  assert.ok(baseUpdated.messages[baseUpdated.messages.length - 1].text.includes("Base chat follow up"));
  const afterList = HarborDemo.conversations(now);
  assert.equal(afterList.filter(function (item) { return item.id === first.id; }).length, 1);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = fs.readFileSync(path.join(ROOT, 'public', 'chat-slash.js'), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const slash = sandbox.window.HarborChatSlash;

test('dashboard page loads chat-slash.js before app.js', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const slashAt = html.indexOf('src="chat-slash.js"');
  const appAt = html.indexOf('src="app.js"');
  assert.ok(slashAt >= 0, 'chat-slash.js script tag is missing');
  assert.ok(appAt > slashAt, 'chat-slash.js must load before app.js');
});

test('slash input opens command list with skills and MCPs', () => {
  const root = slash.resolveInput('/');
  assert.equal(root.mode, 'commands');
  const names = root.items.map((command) => command.name);
  for (const name of ['skills', 'mcps', 'model', 'effort', 'compact', 'agents', 'new', 'clear']) {
    assert.ok(names.includes(name), `${name} command should be listed`);
  }
  assert.deepEqual(Array.from(slash.resolveInput('/sk').items, (command) => command.name), ['skills']);
  assert.deepEqual(Array.from(slash.resolveInput('/mc').items, (command) => command.name), ['mcps']);
  assert.equal(slash.resolveInput('/zzz').items.length, 0);
  assert.equal(slash.resolveInput('hello /'), null);
});

test('submenu commands keep a search query', () => {
  const skills = slash.resolveInput('/skills');
  assert.equal(skills.mode, 'skills');
  assert.equal(skills.command.name, 'skills');
  assert.equal(skills.query, '');
  const filtered = slash.resolveInput('/skills roblox tools');
  assert.equal(filtered.mode, 'skills');
  assert.equal(filtered.query, 'roblox tools');
  assert.equal(slash.resolveInput('/mcps docs').mode, 'mcps');
  assert.equal(slash.resolveInput('/model deepseek').mode, 'model');
  assert.equal(slash.resolveInput('/effort max').mode, 'effort');
});

test('action commands appear only without extra text', () => {
  const action = slash.resolveInput('/new');
  assert.equal(action.mode, 'commands');
  assert.equal(action.items.length, 1);
  assert.equal(action.items[0].action, 'new');
  assert.equal(slash.resolveInput('/new extra').items.length, 0);
  const compact = slash.resolveInput('/compact');
  assert.equal(compact.mode, 'commands');
  assert.equal(compact.items.length, 1);
  assert.equal(compact.items[0].action, 'compact');
  assert.equal(slash.resolveInput('/compact extra').items.length, 0);
});

test('filterEntries matches every search word across selected fields', () => {
  const entries = [
    { name: 'harbor', description: 'Harbor coding work and MCP install', kind: 'stdio' },
    { name: 'Roblox_Studio', description: 'Roblox Studio tools', kind: 'stdio' },
    { name: 'docs', description: 'Remote docs server', kind: 'http' },
  ];
  assert.deepEqual(Array.from(slash.filterEntries(entries, 'roblox studio', ['name', 'description']), (item) => item.name), ['Roblox_Studio']);
  assert.deepEqual(Array.from(slash.filterEntries(entries, 'HTTP', ['name', 'description', 'kind']), (item) => item.name), ['docs']);
  assert.equal(slash.filterEntries(entries, '  ', ['name']).length, 3);
  assert.equal(slash.filterEntries(entries, 'missing', ['name']).length, 0);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = fs.readFileSync(path.join(ROOT, 'public', 'chat-defaults.js'), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const defaults = sandbox.window.HarborChatDefaults;

test('dashboard page loads chat-defaults.js before app.js', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const defaultsAt = html.indexOf('src="chat-defaults.js"');
  const appAt = html.indexOf('src="app.js"');
  assert.ok(defaultsAt >= 0, 'chat-defaults.js script tag is missing');
  assert.ok(appAt > defaultsAt, 'chat-defaults.js must load before app.js');
});

test('provider order puts DeepAI, OpenCode and Freebuff first and keeps custom providers', () => {
  assert.deepEqual(Array.from(defaults.orderProviderIds(['custom-one', 'freebuff', 'deepai', 'opencode', 'custom-two', 'deepai', ''])), [
    'deepai', 'opencode', 'freebuff', 'custom-one', 'custom-two',
  ]);
});

test('new chat picks DeepAI when DeepAI is ready', () => {
  const ready = (id) => ['deepai', 'opencode', 'freebuff'].includes(id);
  assert.equal(defaults.pickProvider('', ['freebuff', 'opencode', 'deepai'], ready), 'deepai');
  assert.equal(defaults.pickProvider('', ['deepai'], () => true), 'deepai');
});

test('new chat falls back to the next ready provider when DeepAI is unavailable', () => {
  const ready = (id) => id !== 'deepai';
  assert.equal(defaults.pickProvider('', ['freebuff', 'opencode', 'deepai'], ready), 'opencode');
  assert.equal(defaults.pickProvider('deepai', ['freebuff', 'opencode'], ready), 'opencode');
  assert.equal(defaults.pickProvider('', ['freebuff', 'deepai'], (id) => id === 'freebuff'), 'freebuff');
});

test('new chat uses a custom provider when it is the only ready provider', () => {
  const ready = (id) => id === 'custom-local';
  assert.equal(defaults.pickProvider('', ['custom-local'], ready), 'custom-local');
  assert.equal(defaults.pickProvider('', [], ready), 'deepai');
});

test('an explicitly chosen ready provider stays selected', () => {
  const ready = (id) => id !== 'missing';
  assert.equal(defaults.pickProvider('freebuff', ['deepai', 'opencode', 'freebuff'], ready), 'freebuff');
  assert.equal(defaults.pickProvider('custom-one', ['deepai', 'custom-one'], ready), 'custom-one');
  assert.equal(defaults.pickProvider('missing', ['deepai', 'freebuff'], ready), 'deepai');
});

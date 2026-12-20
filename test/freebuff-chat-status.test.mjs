import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-freebuff-status-'));
const dataDir = path.join(root, 'data');
const manicodeDir = path.join(root, 'manicode');
const projectsDir = path.join(manicodeDir, 'projects');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(path.join(projectsDir, 'demo', 'chats'), { recursive: true });
fs.writeFileSync(path.join(dataDir, 'chat-overrides.json'), '{}');
process.env.HARBOR_DATA_DIR = dataDir;
process.env.HARBOR_MANICODE_DIR = manicodeDir;
process.env.HARBOR_FREEBUFF_AGENTS = path.join(root, 'freebuff-agents.json');
process.env.HARBOR_CHATS_DIR = path.join(root, 'chats');

const { getConversation } = await import('../conversations.mjs');
const SESSION_ENDED = 'The session ended before this response completed. Partial progress has been preserved.';

after(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function writeChat(id, { output, aiComplete = false, ageMs = 0, visible = 'Partial progress.' }) {
  const dir = path.join(projectsDir, 'demo', 'chats', id);
  fs.mkdirSync(dir, { recursive: true });
  const messages = [
    { id: 'u-1', variant: 'user', content: 'hello', blocks: [], timestamp: '11:11 AM' },
    {
      id: 'a-1',
      variant: 'ai',
      content: '',
      blocks: [
        { type: 'text', textType: 'reasoning', content: 'Checking the request.' },
        ...(visible ? [{ type: 'text', textType: 'text', content: visible }] : []),
      ],
      timestamp: '11:11 AM',
      ...(aiComplete ? { isComplete: true, completionTime: '5s' } : {}),
    },
  ];
  const messagesJson = JSON.stringify(messages);
  const metaJson = JSON.stringify({ messageCount: 2, firstPrompt: 'hello', messagesSize: messagesJson.length });
  const runStateJson = JSON.stringify({
    output,
    sessionState: {
      mainAgentState: {
        messageHistory: [
          { role: 'user', content: [{ type: 'text', text: 'hello' }] },
          { role: 'assistant', content: [{ type: 'text', text: visible }] },
        ],
      },
    },
  });
  const logJson = `${JSON.stringify({ level: 'DEBUG', timestamp: new Date(Date.now() - ageMs).toISOString(), msg: 'Start agent' })}\n`;
  fs.writeFileSync(path.join(dir, 'chat-messages.json'), messagesJson);
  fs.writeFileSync(path.join(dir, 'chat-meta.json'), metaJson);
  fs.writeFileSync(path.join(dir, 'run-state.json'), runStateJson);
  fs.writeFileSync(path.join(dir, 'log.jsonl'), logJson);
  fs.writeFileSync(path.join(dir, 'chat-title.txt'), 'Status test');
  if (ageMs > 0) {
    const at = new Date(Date.now() - ageMs);
    for (const name of ['chat-messages.json', 'chat-meta.json', 'run-state.json', 'log.jsonl', 'chat-title.txt']) {
      fs.utimesSync(path.join(dir, name), at, at);
    }
  }
}

test('an in-flight Freebuff checkpoint is reported as running, not as an error', async () => {
  const id = '2026-12-20T16-11-04.841Z';
  writeChat(id, { output: { type: 'error', message: SESSION_ENDED }, aiComplete: false });
  const chat = await getConversation('freebuff', id);
  assert.equal(chat.status, 'running');
  assert.equal(chat.running, true);
  assert.equal(chat.error, null);
});

test('a Freebuff checkpoint that went quiet is reported as an error', async () => {
  const id = '2026-12-20T16-12-00.000Z';
  writeChat(id, { output: { type: 'error', message: SESSION_ENDED }, aiComplete: false, ageMs: 20 * 60 * 1000 });
  const chat = await getConversation('freebuff', id);
  assert.equal(chat.status, 'error');
  assert.equal(chat.running, false);
  assert.equal(chat.error.title, 'Freebuff error');
  assert.equal(chat.error.message, SESSION_ENDED);
});

test('a completed Freebuff turn stays completed without an error', async () => {
  const id = '2026-12-20T16-13-00.000Z';
  writeChat(id, {
    output: { type: 'lastMessage', value: [{ role: 'assistant', content: [{ type: 'text', text: 'Done.' }] }] },
    aiComplete: true,
    visible: 'Done.',
  });
  const chat = await getConversation('freebuff', id);
  assert.equal(chat.status, 'completed');
  assert.equal(chat.running, false);
  assert.equal(chat.error, null);
});

test('a real Freebuff error is still shown while the chat is fresh', async () => {
  const id = '2026-12-20T16-14-00.000Z';
  writeChat(id, { output: { type: 'error', message: 'Freebuff is rate-limited or at capacity.' }, aiComplete: false });
  const chat = await getConversation('freebuff', id);
  assert.equal(chat.status, 'error');
  assert.equal(chat.running, false);
  assert.equal(chat.error.message, 'Freebuff is rate-limited or at capacity.');
});

function writePendingOverride(id, patch) {
  const overridesFile = path.join(dataDir, 'chat-overrides.json');
  const overrides = JSON.parse(fs.readFileSync(overridesFile, 'utf8'));
  overrides[`freebuff:${id}`] = {
    pending: true,
    pendingAt: new Date().toISOString(),
    pendingMessage: 'Hello with DeepSeek V4.1 Flash Fast',
    title: 'Hello with DeepSeek V4.1 Flash Fast',
    model: 'deepseek/deepseek-v4-flash-fast',
    effort: 'max',
    cwd: path.join(root, 'chats', 'yo-e32b97'),
    ...patch,
  };
  fs.writeFileSync(overridesFile, JSON.stringify(overrides));
}

test('a new Freebuff chat without saved files is returned as running with its message', async () => {
  const id = '2026-12-20T16-41-18.883Z';
  writePendingOverride(id, {});
  const chat = await getConversation('freebuff', id);
  assert.ok(chat);
  assert.equal(chat.status, 'running');
  assert.equal(chat.running, true);
  assert.equal(chat.error, null);
  assert.equal(chat.messages.length, 1);
  assert.equal(chat.messages[0].role, 'user');
  assert.match(chat.messages[0].text, /DeepSeek V4\.1 Flash Fast/);
  assert.equal(chat.model, 'deepseek/deepseek-v4-flash-fast');
});

test('a stuck pending Freebuff chat becomes an error instead of Conversation not found', async () => {
  const id = 'pending-stuck';
  writePendingOverride(id, {
    pendingAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    pendingMessage: 'Stuck message',
  });
  const chat = await getConversation('freebuff', id);
  assert.ok(chat);
  assert.equal(chat.status, 'error');
  assert.equal(chat.running, false);
  assert.match(chat.error.message, /did not start this chat/);
  assert.equal(chat.messages[0].text, 'Stuck message');
  assert.equal(await getConversation('freebuff', 'missing-chat'), null);
});

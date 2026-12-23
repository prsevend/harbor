import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const STORE_PATH = path.join(path.resolve(String(process.env.HARBOR_DATA_DIR || path.join(ROOT, 'data'))), 'local-cli-chats.json');
const MAX_MESSAGES = 400;
const MAX_MESSAGE_CHARS = 24000;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const RUN_TIMEOUT_MS = 30 * 60 * 1000;
const COMMAND_CACHE_MS = 120000;
const STORE_VERSION = 1;

function clean(value, max = 240) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
}

function longText(value, max) {
  const textValue = typeof value === 'string' ? value : '';
  return textValue.length > max ? `${textValue.slice(0, max)}\n\n[truncated]` : textValue;
}

function prettyModel(id) {
  const tail = String(id || '').split('/').pop() || '';
  return tail.split(/[-_]+/).filter(Boolean).map((part) => (
    /^\d/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1)
  )).join(' ');
}

const CLAUDE_LABELS = {
  'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-fable-5-1': 'Claude Fable 5.1',
  'claude-opus-4-6': 'Claude Opus 4.6',
  'claude-sonnet-4-6': 'Claude Sonnet 4.6',
  'claude-haiku-5-5': 'Claude Haiku 5.5',
  'claude-haiku-4-5': 'Claude Haiku 4.5',
};

const CODEX_LABELS = {
  'gpt-reserve': 'GPT-Reserve',
  'gpt-6-luna': 'GPT-6-Luna',
  'gpt-5.6-terra': 'GPT-5.6-Terra',
  'gpt-5.6-luna': 'GPT-5.6-Luna',
  'codex-auto-review': 'Codex Auto Review',
};

function defaultModelRow(id, label) {
  return { id: 'default', label: label || 'Default (uses CLI settings)', efforts: ['default'] };
}

export const LOCAL_CLI_AGENTS = {
  claude: {
    id: 'claude',
    name: 'Claude Code',
    commands: ['claude'],
    env: 'HARBOR_CLAUDE_EXE',
    promptViaStdin: true,
    models: [],
    buildArgs: ({ model, sessionId }) => [
      '-p',
      '--output-format', 'stream-json',
      '--verbose',
      '--include-partial-messages',
      ...(model ? ['--model', model] : []),
      ...(sessionId ? ['--resume', sessionId] : []),
    ],
  },
  codex: {
    id: 'codex',
    name: 'Codex',
    commands: ['codex'],
    env: 'HARBOR_CODEX_EXE',
    promptViaStdin: true,
    models: [],
    buildArgs: ({ model, sessionId }) => {
      const modelArgs = model ? ['-m', model] : [];
      if (sessionId) {
        return ['exec', 'resume', '--json', '--skip-git-repo-check', ...modelArgs, sessionId, '-'];
      }
      return ['exec', '--json', '--skip-git-repo-check', ...modelArgs, '-'];
    },
  },
  kilo: {
    id: 'kilo',
    name: 'Kilo Code',
    commands: ['kilo'],
    env: 'HARBOR_KILO_EXE',
    promptViaStdin: false,
    models: [defaultModelRow('default', 'Kilo default')],
    buildArgs: ({ prompt, model, sessionId }) => [
      'run', prompt, '--format', 'json',
      ...(model && model !== 'default' ? ['--model', model] : []),
      ...(sessionId ? ['--session', sessionId] : []),
    ],
  },
  antigravity: {
    id: 'antigravity',
    name: 'Antigravity',
    commands: ['agy', 'antigravity'],
    env: 'HARBOR_ANTIGRAVITY_EXE',
    promptViaStdin: false,
    models: [defaultModelRow('default', 'Antigravity default')],
    buildArgs: ({ prompt, sessionId }) => [
      '-p', prompt, '--output-format', 'json',
      ...(sessionId ? ['--conversation', sessionId] : []),
    ],
  },
  dsh: {
    id: 'dsh',
    name: 'DeepSeek Harness',
    commands: ['dsh'],
    env: 'HARBOR_DSH_EXE',
    promptViaStdin: false,
    models: [defaultModelRow('default', 'DeepSeek Harness default')],
    buildArgs: ({ prompt, sessionId }) => [
      '--profile', 'headless', prompt, '--json',
      ...(sessionId ? ['--session-id', sessionId] : []),
    ],
  },
  hermes: {
    id: 'hermes',
    name: 'Hermes Agent',
    commands: ['hermes'],
    env: 'HARBOR_HERMES_EXE',
    promptViaStdin: false,
    models: [defaultModelRow('default', 'Hermes default')],
    buildArgs: ({ prompt, sessionId }) => [
      'chat', '-q', prompt, '--oneshot', '--format', 'stream-json',
      ...(sessionId ? ['--resume', sessionId] : []),
    ],
  },
  cursor: {
    id: 'cursor',
    name: 'Cursor',
    commands: ['cursor-agent', 'agent'],
    env: 'HARBOR_CURSOR_AGENT_EXE',
    promptViaStdin: false,
    models: [defaultModelRow('default', 'Cursor default')],
    buildArgs: ({ prompt, sessionId }) => [
      '-p', prompt, '--output-format', 'json',
      ...(sessionId ? ['--resume', sessionId] : []),
    ],
  },
  grok: {
    id: 'grok',
    name: 'Grok Build',
    commands: ['grok'],
    env: 'HARBOR_GROK_EXE',
    promptViaStdin: false,
    models: [defaultModelRow('default', 'Grok Build default')],
    buildArgs: ({ prompt, sessionId }) => [
      '-p', prompt, '--output-format', 'json',
      ...(sessionId ? ['-r', sessionId] : []),
    ],
  },
};

const IDS = Object.keys(LOCAL_CLI_AGENTS);

export function isLocalCliAgentProvider(id) {
  return Boolean(LOCAL_CLI_AGENTS[String(id || '').toLowerCase()]);
}

export function localCliAgentDefinition(id) {
  return LOCAL_CLI_AGENTS[String(id || '').toLowerCase()] || null;
}

export function localCliAgentModels(provider) {
  const def = localCliAgentDefinition(provider);
  return def && Array.isArray(def.models) ? def.models.map((model) => ({ ...model, efforts: model.efforts.slice() })) : [];
}

export function localCliAgentModelName(provider, model) {
  const id = clean(model, 160);
  const key = String(provider || '').toLowerCase();
  const def = localCliAgentDefinition(key);
  if (!def) return id;
  const rows = def.models || [];
  const found = rows.find((row) => row.id === id);
  if (found) return found.label;
  if (key === 'claude') return CLAUDE_LABELS[id] || prettyModel(id) || id;
  if (key === 'codex') return CODEX_LABELS[id] || prettyModel(id) || id;
  if (!id || id === 'default') return `${def.name} default`;
  return prettyModel(id) || id;
}

export function localCliCatalogModels(activeIds) {
  const active = activeIds instanceof Set ? activeIds : new Set(Array.from(activeIds || []));
  const out = [];
  for (const id of IDS) {
    if (!active.has(id)) continue;
    const def = LOCAL_CLI_AGENTS[id];
    for (const model of def.models || []) {
      const label = model.label || localCliAgentModelName(id, model.id);
      out.push({
        id: model.id,
        provider: id,
        name: label,
        label,
        family: 'Other',
        efforts: model.efforts.slice(),
        defaultEffort: model.efforts[model.efforts.length - 1] || 'default',
        contextWindow: null,
        notes: `Runs through the local ${def.name} CLI.`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// CLI discovery
// ---------------------------------------------------------------------------

const commandCache = new Map();

function whichSync(name) {
  const tool = process.platform === 'win32' ? 'where.exe' : 'which';
  try {
    const result = spawnSync(tool, [name], { encoding: 'utf8', timeout: 3000, windowsHide: true });
    if (result.status !== 0) return '';
    const line = String(result.stdout || '').split(/\r?\n/).map((item) => item.trim()).find(Boolean);
    return line || '';
  } catch {
    return '';
  }
}

function resolveInvocation(found) {
  if (!found) return null;
  if (/\.(js|mjs|cjs)$/i.test(found)) {
    return { file: process.execPath, prefixArgs: [found], display: found };
  }
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(found)) {
    try {
      const textValue = fs.readFileSync(found, 'utf8');
      const match = textValue.match(/"%(?:~)?dp0%\\([^"]+)"/i);
      if (match) {
        const target = path.join(path.dirname(found), match[1]);
        if (fs.existsSync(target)) {
          if (/\.(js|mjs|cjs)$/i.test(target)) {
            return { file: process.execPath, prefixArgs: [target], display: found };
          }
          return { file: target, prefixArgs: [], display: found };
        }
      }
    } catch { /* fall through */ }
    return { file: process.env.ComSpec || 'cmd.exe', prefixArgs: ['/d', '/s', '/c', `"${found}"`], display: found };
  }
  return { file: found, prefixArgs: [], display: found };
}

export function findLocalCliCommand(id, force = false) {
  const def = localCliAgentDefinition(id);
  if (!def) return null;
  const cached = commandCache.get(def.id);
  if (!force && cached && Date.now() - cached.at < COMMAND_CACHE_MS) return cached.value;
  let value = null;
  const envValue = process.env[def.env];
  if (typeof envValue === 'string' && envValue.trim()) {
    const explicit = envValue.trim();
    if (fs.existsSync(explicit)) value = resolveInvocation(explicit);
  }
  if (!value) {
    for (const name of def.commands) {
      let found = whichSync(name);
      if (!found && process.platform === 'win32' && !/\.\w+$/.test(name)) found = whichSync(`${name}.exe`);
      if (found && fs.existsSync(found)) {
        value = resolveInvocation(found);
        if (value) break;
      }
    }
  }
  commandCache.set(def.id, { at: Date.now(), value });
  return value;
}

export function localCliAgentInstalled(id) {
  return Boolean(findLocalCliCommand(id));
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

function readStore() {
  try {
    const raw = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    const chats = raw && typeof raw === 'object' && !Array.isArray(raw) && raw.chats && typeof raw.chats === 'object' && !Array.isArray(raw.chats) ? raw.chats : {};
    return { version: STORE_VERSION, chats };
  } catch {
    return { version: STORE_VERSION, chats: {} };
  }
}

function writeStore(store) {
  fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
  const temp = `${STORE_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify({ version: STORE_VERSION, chats: store.chats }, null, 2));
  fs.renameSync(temp, STORE_PATH);
}

function chatKey(provider, id) {
  return `${clean(provider, 40).toLowerCase()}:${clean(id, 240)}`;
}

function readChat(provider, id) {
  const chat = readStore().chats[chatKey(provider, id)];
  return chat && typeof chat === 'object' && !Array.isArray(chat) ? chat : null;
}

function updateChat(provider, id, mutator) {
  const store = readStore();
  const key = chatKey(provider, id);
  const chat = store.chats[key];
  if (!chat || typeof chat !== 'object') return null;
  mutator(chat);
  store.chats[key] = chat;
  writeStore(store);
  return chat;
}

function publicAttachment(file) {
  return { id: file.id, name: file.name, size: file.size, mime: file.mime };
}

function messageView(message) {
  return {
    id: message.id || '',
    role: message.role === 'user' ? 'user' : 'assistant',
    text: typeof message.text === 'string' ? message.text : '',
    createdAt: message.createdAt || new Date().toISOString(),
    streaming: Boolean(message.streaming),
    thinkingLive: false,
    thinking: '',
    tools: [],
    changes: [],
    changedFiles: [],
    error: message.error || null,
    model: message.model || '',
    modelName: message.modelName || '',
    effort: message.effort || '',
    attachments: Array.isArray(message.attachments) ? message.attachments : [],
  };
}

function chatRunning(chat) {
  if (!chat || !chat.running) return false;
  const stamp = Date.parse(chat.updatedAt || chat.createdAt || '');
  return Number.isFinite(stamp) && Date.now() - stamp <= RUN_TIMEOUT_MS + 60000;
}

function chatView(provider, id, withMessages, override = {}) {
  const chat = readChat(provider, id);
  if (!chat) return null;
  const def = localCliAgentDefinition(provider);
  const rawMessages = Array.isArray(chat.messages) ? chat.messages.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) : [];
  const messages = rawMessages.map(messageView);
  const model = clean(override.model || chat.model, 160);
  const modelName = clean(override.modelName || chat.modelName, 160) || localCliAgentModelName(provider, model);
  const title = clean(override.title || chat.title, 160) || 'New chat';
  const running = chatRunning(chat);
  let lastMessage = '';
  let lastMessageAt = null;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const summary = clean(messages[index].text, 200);
    if (summary) {
      lastMessage = summary;
      lastMessageAt = messages[index].createdAt;
      break;
    }
  }
  const updatedAt = chat.updatedAt || chat.createdAt || new Date().toISOString();
  const createdAt = chat.createdAt || updatedAt;
  const view = {
    id: clean(id, 240),
    provider: def.id,
    providerName: def.name,
    title,
    model,
    modelName,
    effort: clean(override.effort || chat.effort, 20) || 'default',
    status: running ? 'running' : 'completed',
    running,
    error: null,
    createdAt,
    updatedAt,
    lastMessage,
    lastMessageAt,
    messageCount: messages.length,
    activity: null,
    activityItems: [],
    changedFiles: [],
    link: null,
    chatUrl: null,
    cwd: chat.cwd || ROOT,
    source: `${def.name} CLI`,
  };
  if (withMessages) {
    view.messages = messages;
    view.sessionInfo = null;
  }
  return view;
}

export function localCliChatSummaries() {
  const store = readStore();
  const out = [];
  for (const [key, chat] of Object.entries(store.chats)) {
    if (!chat || typeof chat !== 'object') continue;
    const provider = clean(chat.provider, 40).toLowerCase();
    if (!isLocalCliAgentProvider(provider)) continue;
    const view = chatView(provider, chat.id || key.slice(provider.length + 1), false);
    if (view) out.push(view);
  }
  return out.sort((a, b) => (Date.parse(b.updatedAt || '') || 0) - (Date.parse(a.updatedAt || '') || 0));
}

export function localCliConversation(provider, id, override = {}) {
  const key = clean(provider, 40).toLowerCase();
  if (!isLocalCliAgentProvider(key)) return null;
  return chatView(key, id, true, override || {});
}

// ---------------------------------------------------------------------------
// Output parsing
// ---------------------------------------------------------------------------

function textOfContent(content) {
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content.map((part) => {
      if (typeof part === 'string') return part;
      if (!part || typeof part !== 'object') return '';
      if (typeof part.text === 'string') return part.text;
      if (typeof part.content === 'string') return part.content;
      if (typeof part.delta === 'string') return part.delta;
      return '';
    }).filter(Boolean).join('').trim();
  }
  if (content && typeof content === 'object') {
    if (typeof content.text === 'string') return content.text.trim();
    if (typeof content.content === 'string') return content.content.trim();
  }
  return '';
}

const SESSION_KEYS = ['session_id', 'sessionId', 'thread_id', 'threadId', 'conversation_id', 'conversationId', 'chat_id', 'chatId'];

function walkEvents(value, state, isRoot = false, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 12) return;
  if (Array.isArray(value)) {
    for (const item of value) walkEvents(item, state, false, depth + 1);
    return;
  }
  for (const key of SESSION_KEYS) {
    const candidate = value[key];
    if (typeof candidate === 'string' && candidate.trim() && candidate.length <= 200) {
      state.sessionId = candidate.trim();
      break;
    }
  }
  const type = String(value.type || '').toLowerCase();
  const role = String(value.role || '').toLowerCase();
  if (type === 'error' || value.is_error === true) {
    const detail = textOfContent(value.error || value.message || value.result || value.detail || value.text);
    if (detail) state.error = detail.slice(0, 400);
  }
  if (typeof value.result === 'string' && value.result.trim()) state.final = value.result.trim();
  if (typeof value.response === 'string' && value.response.trim()) state.final = value.response.trim();
  const content = value.message && typeof value.message === 'object' ? value.message.content : value.content;
  const contentText = textOfContent(content);
  if (type === 'assistant' || role === 'assistant') {
    if (contentText) state.lastAssistant = contentText;
  }
  if (value.item && typeof value.item === 'object') {
    const item = value.item;
    const itemType = String(item.type || '').toLowerCase();
    if (/agent_message|assistant|message|answer|final/.test(itemType)) {
      const itemText = typeof item.text === 'string' ? item.text
        : (typeof item.content === 'string' ? item.content : textOfContent(item.content));
      if (itemText && itemText.trim()) state.lastAssistant = itemText.trim();
    }
  }
  if (/^(agent_message|assistant_message|final|answer|text|message)$/.test(type)) {
    const direct = typeof value.text === 'string' ? value.text
      : (typeof value.content === 'string' ? value.content : textOfContent(value.content));
    if (direct && direct.trim()) state.lastAssistant = direct.trim();
  }
  if (type === 'content_block_delta' && value.delta && typeof value.delta.text === 'string') {
    state.deltas += value.delta.text;
  }
  if (isRoot && !type && !role) {
    if (typeof value.text === 'string' && value.text.trim()) state.final = value.text.trim();
    else if (typeof value.output === 'string' && value.output.trim()) state.final = value.output.trim();
    else if (typeof value.message === 'string' && value.message.trim()) state.final = value.message.trim();
  }
  for (const key of ['thread', 'session', 'data', 'payload', 'event', 'events', 'messages', 'item', 'message', 'content', 'result', 'response']) {
    if (key === 'content' || key === 'message') continue;
    const nested = value[key];
    if (nested && typeof nested === 'object') walkEvents(nested, state, false, depth + 1);
  }
}

export function parseLocalCliOutput(stdout, stderr, exitCode) {
  const raw = String(stdout || '');
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const state = { sessionId: '', final: '', lastAssistant: '', deltas: '', error: '' };
  const parsed = [];
  for (const line of lines) {
    if (!/^[{[]/.test(line)) continue;
    try { parsed.push(JSON.parse(line)); } catch { /* not JSON */ }
  }
  if (!parsed.length && lines.length) {
    const whole = raw.trim();
    if (/^[{[]/.test(whole)) {
      try { parsed.push(JSON.parse(whole)); } catch { /* plain text */ }
    }
  }
  if (parsed.length) {
    for (const event of parsed) walkEvents(event, state, true);
  }
  let textValue = state.final || state.lastAssistant || state.deltas || '';
  if (!textValue) {
    const plain = lines.filter((line) => !/^[{[]/.test(line)).join('\n').trim();
    textValue = plain;
  }
  textValue = textValue.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').trim();
  let error = state.error;
  if (!textValue && !error && Number(exitCode) !== 0) {
    const detail = String(stderr || '').trim();
    error = detail ? detail.slice(-400) : `The CLI exited with code ${exitCode}.`;
  }
  return { text: textValue, sessionId: state.sessionId, error };
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

const activeRuns = new Map();
let notifier = null;
let conversationChanged = false;

export function setLocalCliNotifier(fn) {
  notifier = typeof fn === 'function' ? fn : null;
  if (notifier && conversationChanged) {
    conversationChanged = false;
    try { notifier(); } catch { /* ignore */ }
  }
}

function notify() {
  if (!notifier) {
    conversationChanged = true;
    return;
  }
  try { notifier(); } catch { /* ignore */ }
}

function activeRunKey(provider, id) {
  return chatKey(provider, id);
}

export function localCliRunActive(provider, id) {
  return activeRuns.has(activeRunKey(provider, id));
}

function buildPrompt(chat, message) {
  if (chat.sessionId) return message;
  const history = Array.isArray(chat.messages) ? chat.messages.slice(-9) : [];
  if (!history.length) return message;
  const lines = [];
  for (const item of history) {
    if (!item || !item.id || item.streaming) continue;
    if (item.role === 'user' || item.role === 'assistant') {
      const body = String(item.text || '').trim();
      if (body) lines.push(`${item.role === 'assistant' ? 'Assistant' : 'User'}: ${body.slice(0, 3000)}`);
    }
  }
  if (!lines.length) return message;
  return `Earlier conversation:\n${lines.join('\n\n')}\n\nNew message:\n${message}`;
}

function startRun(provider, id, chat, prompt) {
  const def = localCliAgentDefinition(provider);
  const invocation = findLocalCliCommand(provider);
  if (!invocation) {
    throw new Error(`${def.name} CLI was not found. Install ${def.name} or set ${def.env} to its command path.`);
  }
  const key = activeRunKey(provider, id);
  if (activeRuns.has(key)) throw new Error('Wait for the current reply to finish.');
  const assistant = Array.isArray(chat.messages) ? chat.messages[chat.messages.length - 1] : null;
  const assistantId = assistant && assistant.role === 'assistant' ? assistant.id : '';
  const args = def.buildArgs({ prompt, model: chat.model, effort: chat.effort, sessionId: chat.sessionId || '' });
  const stdinText = def.promptViaStdin ? prompt : '';
  const spawnArgs = invocation.prefixArgs.concat(args);
  let child;
  try {
    child = spawn(invocation.file, spawnArgs, {
      cwd: chat.cwd && fs.existsSync(chat.cwd) ? chat.cwd : ROOT,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env },
    });
  } catch (error) {
    throw new Error(`${def.name} CLI could not start: ${error.message}`);
  }
  let stdout = '';
  let stderr = '';
  let settled = false;
  const timeout = setTimeout(() => {
    if (settled) return;
    try { child.kill(); } catch { /* ignore */ }
  }, RUN_TIMEOUT_MS);
  timeout.unref?.();
  activeRuns.set(key, { child, assistantId });
  child.stdin.on('error', () => {});
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
    if (stdout.length > MAX_OUTPUT_BYTES) stdout = stdout.slice(-MAX_OUTPUT_BYTES);
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
    if (stderr.length > 200000) stderr = stderr.slice(-100000);
  });
  const finish = (exitCode, spawnError) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    activeRuns.delete(key);
    const parsed = spawnError
      ? { text: '', sessionId: '', error: spawnError.message || 'The CLI could not start.' }
      : parseLocalCliOutput(stdout, stderr, exitCode);
    const reply = parsed.text ? longText(parsed.text, MAX_MESSAGE_CHARS) : '';
    updateChat(provider, id, (record) => {
      const target = Array.isArray(record.messages)
        ? record.messages.find((item) => item && item.id === assistantId)
        : null;
      if (target) {
        target.text = reply;
        target.streaming = false;
        target.error = reply ? null : (parsed.error || 'The CLI returned an empty reply.');
      }
      if (parsed.sessionId) record.sessionId = parsed.sessionId;
      record.running = false;
      record.updatedAt = new Date().toISOString();
    });
    notify();
  };
  child.on('error', (error) => finish(1, error));
  child.on('close', (code) => finish(code === null ? 1 : code, null));
  if (stdinText) child.stdin.end(stdinText);
  else child.stdin.end();
}

function beginTurn(provider, id, message, files) {
  const def = localCliAgentDefinition(provider);
  if (!def) throw new Error('Unknown local CLI provider.');
  const chat = readChat(provider, id);
  if (!chat) throw new Error('Chat not found.');
  if (chatRunning(chat) || activeRuns.has(activeRunKey(provider, id))) throw new Error('Wait for the current reply to finish.');
  const now = new Date().toISOString();
  const prompt = buildPrompt(chat, message);
  const assistantId = `a-${randomBytes(6).toString('hex')}`;
  updateChat(provider, id, (record) => {
    if (!Array.isArray(record.messages)) record.messages = [];
    record.messages.push({
      id: `u-${randomBytes(6).toString('hex')}`,
      role: 'user',
      text: message,
      attachments: files.map(publicAttachment),
      createdAt: now,
      streaming: false,
    });
    record.messages.push({
      id: assistantId,
      role: 'assistant',
      text: '',
      model: record.model || '',
      modelName: record.modelName || '',
      effort: record.effort || 'default',
      createdAt: now,
      streaming: true,
    });
    if (record.messages.length > MAX_MESSAGES) record.messages = record.messages.slice(-MAX_MESSAGES);
    record.running = true;
    record.updatedAt = now;
  });
  const updated = readChat(provider, id);
  try {
    startRun(provider, id, updated, prompt);
  } catch (error) {
    updateChat(provider, id, (record) => {
      const target = record.messages.find((item) => item && item.id === assistantId);
      if (target) {
        target.streaming = false;
        target.error = error.message || 'The CLI could not start.';
      }
      record.running = false;
      record.updatedAt = new Date().toISOString();
    });
    throw error;
  }
}

export function createLocalCliChat({ provider, model, effort, message, title, files }) {
  const key = clean(provider, 40).toLowerCase();
  const def = localCliAgentDefinition(key);
  if (!def) throw new Error('Unknown local CLI provider.');
  if (!findLocalCliCommand(key)) throw new Error(`${def.name} CLI was not found. Install ${def.name} or set ${def.env} to its command path.`);
  const modelId = clean(model, 160) || 'default';
  if (!localCliAgentModels(key).some((row) => row.id === modelId) && key !== 'claude' && key !== 'codex') {
    throw new Error(`Choose a valid ${def.name} model.`);
  }
  const id = `cli-${Date.now().toString(36)}${randomBytes(4).toString('hex')}`;
  const now = new Date().toISOString();
  const modelName = localCliAgentModelName(key, modelId);
  const record = {
    id,
    provider: key,
    title: clean(title, 120) || clean(message, 64) || 'New chat',
    model: modelId,
    modelName,
    effort: clean(effort, 20) || 'default',
    cwd: ROOT,
    sessionId: '',
    createdAt: now,
    updatedAt: now,
    running: false,
    messages: [],
  };
  const store = readStore();
  store.chats[chatKey(key, id)] = record;
  writeStore(store);
  try {
    beginTurn(key, id, message, files || []);
  } catch (error) {
    const cleanup = readStore();
    delete cleanup.chats[chatKey(key, id)];
    writeStore(cleanup);
    throw error;
  }
  return {
    ok: true,
    provider: key,
    threadId: id,
    title: record.title,
    model: modelId,
    modelName,
    effort: record.effort,
    status: 'running',
    message: 'Chat started.',
  };
}

export function sendLocalCliMessage(provider, id, message, files) {
  const key = clean(provider, 40).toLowerCase();
  const def = localCliAgentDefinition(key);
  if (!def) throw new Error('Unknown local CLI provider.');
  const chat = readChat(key, id);
  if (!chat) throw new Error('Chat not found.');
  beginTurn(key, id, message, files || []);
  return { ok: true, provider: key, threadId: id, status: 'running', message: 'Message sent.' };
}

export function configureLocalCliChatModel(provider, id, model, effort) {
  const key = clean(provider, 40).toLowerCase();
  const def = localCliAgentDefinition(key);
  if (!def) throw new Error('Unknown local CLI provider.');
  const chat = readChat(key, id);
  if (!chat) throw new Error('Chat not found.');
  const modelId = clean(model, 160) || 'default';
  if (def.models.length) {
    if (!def.models.some((row) => row.id === modelId)) throw new Error(`Choose a valid ${def.name} model.`);
  } else if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$/.test(modelId)) {
    throw new Error(`Choose a valid ${def.name} model.`);
  }
  const effortId = clean(effort, 20) || 'default';
  const modelName = localCliAgentModelName(key, modelId);
  updateChat(key, id, (record) => {
    record.model = modelId;
    record.modelName = modelName;
    record.effort = effortId;
    record.updatedAt = new Date().toISOString();
  });
  return { ok: true, provider: key, threadId: id, model: modelId, modelName, effort: effortId, message: 'Model updated for the next message.' };
}

export function interruptLocalCliChat(provider, id) {
  const key = clean(provider, 40).toLowerCase();
  const activeKey = activeRunKey(key, id);
  const active = activeRuns.get(activeKey);
  if (active && active.child) {
    try { active.child.kill(); } catch { /* ignore */ }
    activeRuns.delete(activeKey);
    updateChat(key, id, (record) => {
      record.running = false;
      record.updatedAt = new Date().toISOString();
      const last = Array.isArray(record.messages) ? record.messages[record.messages.length - 1] : null;
      if (last && last.role === 'assistant' && last.streaming) {
        last.streaming = false;
        last.error = 'Request stopped.';
      }
    });
    notify();
  }
  return { ok: true, provider: key, threadId: id, interrupted: true, status: 'interrupted', message: 'Request stopped.' };
}

export const LOCAL_CLI_PROVIDER_IDS = IDS.slice();

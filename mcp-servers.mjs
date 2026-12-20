import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  agentsMcpConfigPath,
  deepaiDshConfigPath,
  deepaiPiMcpConfigPath,
  harborDataDir,
} from './paths.mjs';

const BUILTIN_SERVERS = new Set(['harbor', 'freebuff']);
const RESERVED_SERVERS = new Set(['harbor', 'freebuff', 'xqc-swarm']);
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/;
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const MAX_ARGS = 50;
const MAX_PAIRS = 50;
const MAX_ARG_LENGTH = 2000;
const MAX_VALUE_LENGTH = 8000;
const MAX_COMMAND_LENGTH = 500;
const MAX_URL_LENGTH = 2000;
const MAX_CWD_LENGTH = 1000;
const DSH_BLOCK_START = '# Harbor-managed MCP servers: start';
const DSH_BLOCK_END = '# Harbor-managed MCP servers: end';
const DSH_PACKAGE = '@deepseek-ai/dsh-mcp-client';
const DSH_SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const DEEP_AI_SYNC_STATE_FILE = 'mcp-deepai-sync.json';
const PI_DEFAULT_EXPOSURE = 'deferred';
const PI_DEFAULT_TIMEOUT = 900;

class McpServersError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'McpServersError';
    this.status = status;
  }
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function containsControl(value) {
  return /[\u0000-\u001f\u007f]/.test(value);
}

function canonicalName(name) {
  return name.toLowerCase().replace(/_/g, '-');
}

function readConfig() {
  const file = agentsMcpConfigPath();
  let raw = '';
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return { file, exists: false, config: { mcpServers: {} } };
    }
    const detail = String(error && error.message || 'read failed').replace(/\s+/g, ' ').trim().slice(0, 160);
    throw new McpServersError(`Could not read ${file}: ${detail}`, 500);
  }
  if (!raw.trim()) return { file, exists: true, config: { mcpServers: {} } };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new McpServersError(`Fix ${file} first: it is not valid JSON.`);
  }
  if (!isRecord(parsed)) {
    throw new McpServersError(`Fix ${file} first: it must contain a JSON object.`);
  }
  if (parsed.mcpServers === undefined || parsed.mcpServers === null) {
    parsed.mcpServers = {};
  } else if (!isRecord(parsed.mcpServers)) {
    throw new McpServersError(`Fix ${file} first: mcpServers must be a JSON object.`);
  }
  return { file, exists: true, config: parsed };
}

function writeConfig(file, config) {
  try {
    writeTextAtomic(file, `${JSON.stringify(config, null, 2)}\n`);
  } catch (error) {
    const detail = String(error && error.message || 'write failed').replace(/\s+/g, ' ').trim().slice(0, 160);
    throw new McpServersError(`Could not save ${file}: ${detail}`, 500);
  }
}

function redactUrl(raw) {
  try {
    const parsed = new URL(raw);
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return String(raw || '').split('?')[0].slice(0, 240);
  }
}

function summarizeServer(name, entry) {
  const data = isRecord(entry) ? entry : {};
  const managed = BUILTIN_SERVERS.has(name);
  let kind = 'unknown';
  let command = '';
  let argCount = 0;
  let cwd = '';
  let url = '';
  let envKeys = [];
  let headerKeys = [];
  if (typeof data.command === 'string' && data.command.trim()) {
    kind = 'stdio';
    command = data.command.trim().slice(0, MAX_COMMAND_LENGTH);
    argCount = Array.isArray(data.args) ? data.args.length : 0;
    cwd = typeof data.cwd === 'string' ? data.cwd.trim().slice(0, MAX_CWD_LENGTH) : '';
    envKeys = isRecord(data.env) ? Object.keys(data.env).slice(0, MAX_PAIRS) : [];
  } else if (typeof data.url === 'string' && data.url.trim()) {
    kind = 'http';
    url = redactUrl(data.url.trim());
    headerKeys = isRecord(data.headers) ? Object.keys(data.headers).slice(0, MAX_PAIRS) : [];
  }
  return {
    name,
    kind,
    managed,
    removable: !managed,
    enabled: data.enabled !== false,
    command,
    argCount,
    cwd,
    url,
    envKeys,
    headerKeys,
  };
}

function sortServers(servers) {
  const rank = (server) => {
    if (!server.managed) return 3;
    if (server.name === 'harbor') return 0;
    if (server.name === 'freebuff') return 1;
    return 2;
  };
  return servers.slice().sort((a, b) => (
    rank(a) - rank(b) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })
  ));
}

function summarizeConfig(config) {
  return sortServers(Object.entries(config.mcpServers).map(([name, entry]) => summarizeServer(name, entry)));
}

function normalizeArgs(value) {
  let list = [];
  if (value === undefined || value === null || value === '') list = [];
  else if (Array.isArray(value)) list = value;
  else if (typeof value === 'string') list = value.split(/\r?\n/);
  else throw new McpServersError('Arguments must be a list of strings.');
  const out = [];
  for (const item of list) {
    if (typeof item !== 'string') throw new McpServersError('Each argument must be text.');
    const arg = item.trim();
    if (!arg) continue;
    if (arg.length > MAX_ARG_LENGTH) {
      throw new McpServersError(`Each argument can be at most ${MAX_ARG_LENGTH} characters.`);
    }
    if (containsControl(arg)) {
      throw new McpServersError('Arguments cannot contain line breaks or control characters.');
    }
    if (out.length >= MAX_ARGS) throw new McpServersError(`Use at most ${MAX_ARGS} arguments.`);
    out.push(arg);
  }
  return out;
}

function normalizePairs(value, options) {
  const { label, singular, keyPattern, allowNewlines, maxValue } = options;
  if (value === undefined || value === null || value === '') return {};
  if (!isRecord(value)) throw new McpServersError(`${label} must be name and value pairs.`);
  const entries = Object.entries(value);
  if (entries.length > MAX_PAIRS) throw new McpServersError(`Use at most ${MAX_PAIRS} ${label.toLowerCase()}.`);
  const out = {};
  for (const [rawKey, rawValue] of entries) {
    const key = String(rawKey).trim();
    if (!key || UNSAFE_KEYS.has(key.toLowerCase()) || !keyPattern.test(key)) {
      throw new McpServersError(`${singular} "${key.slice(0, 60) || String(rawKey).slice(0, 60)}" is not valid.`);
    }
    let val = null;
    if (typeof rawValue === 'string') val = rawValue;
    else if (typeof rawValue === 'number' || typeof rawValue === 'boolean') val = String(rawValue);
    if (val === null) throw new McpServersError(`${label} values must be text.`);
    if (val.length > maxValue) {
      throw new McpServersError(`${label} values can be at most ${maxValue} characters.`);
    }
    const hasControl = allowNewlines ? /[\u0000]/.test(val) : containsControl(val);
    if (hasControl) throw new McpServersError(`${label} values cannot contain control characters.`);
    out[key] = val;
  }
  return out;
}

export function listMcpServers() {
  const { file, exists, config } = readConfig();
  return { ok: true, file, exists, servers: summarizeConfig(config) };
}

function prepareServerEntry(input, existingKeys, options = {}) {
  if (!isRecord(input)) throw new McpServersError('Server details are required.');
  const rawName = typeof input.name === 'string' ? input.name.trim() : '';
  if (!rawName) throw new McpServersError('Enter an MCP server name.');
  const name = rawName.replace(/\s+/g, '-');
  const reserved = Array.from(RESERVED_SERVERS).find((entry) => canonicalName(entry) === canonicalName(name));
  if (reserved) {
    if (reserved === 'xqc-swarm') throw new McpServersError('The name xqc-swarm is reserved. Choose another name.');
    throw new McpServersError(`${name} is managed by Harbor. Choose another name.`);
  }
  if (!NAME_PATTERN.test(name)) {
    throw new McpServersError('Use 1 to 48 letters, numbers, dashes or underscores. Spaces become dashes. Start with a letter or number.');
  }
  const rawType = typeof input.type === 'string' ? input.type.trim().toLowerCase() : '';
  const type = rawType || (typeof input.url === 'string' && input.url.trim() ? 'http' : 'stdio');
  if (type !== 'stdio' && type !== 'http') throw new McpServersError('Choose a local command or an HTTP URL.');
  const existingName = existingKeys.find((entry) => canonicalName(entry) === canonicalName(name));
  const replace = Boolean(options && options.replace === true);
  if (existingName && !replace) {
    throw new McpServersError(`An MCP server named ${existingName} already exists. Remove it first.`, 409);
  }
  let entry;
  if (type === 'stdio') {
    const command = typeof input.command === 'string' ? input.command.trim() : '';
    if (!command) throw new McpServersError('Enter the command that starts the server.');
    if (command.length > MAX_COMMAND_LENGTH) {
      throw new McpServersError(`The command can be at most ${MAX_COMMAND_LENGTH} characters.`);
    }
    if (containsControl(command)) {
      throw new McpServersError('The command cannot contain line breaks or control characters.');
    }
    const args = normalizeArgs(input.args);
    const env = normalizePairs(input.env, {
      label: 'Environment variables',
      singular: 'Environment variable name',
      keyPattern: ENV_KEY_PATTERN,
      allowNewlines: true,
      maxValue: MAX_VALUE_LENGTH,
    });
    const cwd = typeof input.cwd === 'string' ? input.cwd.trim() : '';
    if (cwd.length > MAX_CWD_LENGTH) {
      throw new McpServersError(`The working folder can be at most ${MAX_CWD_LENGTH} characters.`);
    }
    if (cwd && containsControl(cwd)) {
      throw new McpServersError('The working folder cannot contain line breaks or control characters.');
    }
    entry = { command };
    if (args.length) entry.args = args;
    if (Object.keys(env).length) entry.env = env;
    if (cwd) entry.cwd = cwd;
  } else {
    const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';
    if (!rawUrl) throw new McpServersError('Enter the server URL.');
    if (rawUrl.length > MAX_URL_LENGTH) {
      throw new McpServersError(`The URL can be at most ${MAX_URL_LENGTH} characters.`);
    }
    if (containsControl(rawUrl) || /\s/.test(rawUrl)) {
      throw new McpServersError('Enter a full URL that starts with http:// or https://.');
    }
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new McpServersError('Enter a full URL that starts with http:// or https://.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new McpServersError('Enter a full URL that starts with http:// or https://.');
    }
    const headers = normalizePairs(input.headers, {
      label: 'Headers',
      singular: 'Header name',
      keyPattern: HEADER_NAME_PATTERN,
      allowNewlines: false,
      maxValue: MAX_VALUE_LENGTH,
    });
    entry = { type: 'http', url: rawUrl };
    if (Object.keys(headers).length) entry.headers = headers;
  }
  return { targetName: existingName || name, entry, replaced: Boolean(existingName) };
}

export function addMcpServers(inputs, options = {}) {
  if (!Array.isArray(inputs) || !inputs.length) throw new McpServersError('Server details are required.');
  const { file, config } = readConfig();
  const existingKeys = Object.keys(config.mcpServers);
  const seen = new Set();
  const prepared = [];
  for (const input of inputs) {
    const item = prepareServerEntry(input, existingKeys, options);
    const canonical = canonicalName(item.targetName);
    if (seen.has(canonical)) {
      throw new McpServersError(`Duplicate MCP server name ${item.targetName} in the request.`, 409);
    }
    seen.add(canonical);
    prepared.push(item);
  }
  for (const item of prepared) config.mcpServers[item.targetName] = item.entry;
  writeConfig(file, config);
  return {
    ok: true,
    file,
    exists: true,
    results: prepared.map((item) => ({
      server: summarizeServer(item.targetName, item.entry),
      replaced: item.replaced,
    })),
    servers: summarizeConfig(config),
    deepai: safeSyncDeepAi(config.mcpServers),
  };
}

export function addMcpServer(input, options = {}) {
  const batch = addMcpServers([input], options);
  const first = batch.results[0];
  return {
    ok: true,
    file: batch.file,
    exists: true,
    server: first.server,
    servers: batch.servers,
    replaced: first.replaced,
    deepai: batch.deepai,
  };
}

export function removeMcpServer(rawName) {
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name) throw new McpServersError('Enter an MCP server name.');
  const managed = Array.from(BUILTIN_SERVERS).find((entry) => canonicalName(entry) === canonicalName(name));
  if (managed) {
    throw new McpServersError(`${managed} is managed by Harbor. It cannot be removed here.`);
  }
  const { file, config } = readConfig();
  const actualName = hasOwn(config.mcpServers, name)
    ? name
    : Object.keys(config.mcpServers).find((entry) => canonicalName(entry) === canonicalName(name));
  if (!actualName) {
    throw new McpServersError(`MCP server ${name} was not found.`, 404);
  }
  delete config.mcpServers[actualName];
  writeConfig(file, config);
  const verified = readConfig().config;
  if (hasOwn(verified.mcpServers, actualName)) {
    throw new McpServersError(`Could not remove MCP server ${actualName} from ${file}.`, 500);
  }
  return {
    ok: true,
    file,
    exists: true,
    removed: actualName,
    servers: summarizeConfig(verified),
    deepai: safeSyncDeepAi(verified.mcpServers),
  };
}

function cleanError(error, fallback) {
  return String(error && error.message || fallback || 'unknown error').replace(/\s+/g, ' ').trim().slice(0, 240);
}

function writeTextAtomic(file, text) {
  let temp = '';
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, text, { mode: 0o600 });
    fs.renameSync(temp, file);
  } catch (error) {
    if (temp) {
      try { fs.rmSync(temp, { force: true }); } catch { /* ignore */ }
    }
    throw error;
  }
}

function safeStringPairs(value) {
  const pairs = [];
  if (!isRecord(value)) return pairs;
  for (const [rawKey, rawValue] of Object.entries(value)) {
    const key = String(rawKey);
    if (!key || UNSAFE_KEYS.has(key.toLowerCase()) || rawValue === undefined || rawValue === null) continue;
    pairs.push([key, String(rawValue)]);
  }
  return pairs;
}

function serverTransport(entry) {
  if (!isRecord(entry) || entry.enabled === false) return null;
  if (typeof entry.command === 'string' && entry.command.trim()) {
    return {
      kind: 'stdio',
      command: entry.command.trim(),
      args: Array.isArray(entry.args) ? entry.args.filter((arg) => typeof arg === 'string') : [],
      env: safeStringPairs(entry.env),
      cwd: typeof entry.cwd === 'string' ? entry.cwd.trim() : '',
    };
  }
  if (typeof entry.url === 'string' && entry.url.trim()) {
    return {
      kind: 'http',
      url: entry.url.trim(),
      headers: safeStringPairs(entry.headers),
    };
  }
  return null;
}

function dshServerName(name) {
  if (DSH_SERVER_NAME_PATTERN.test(name)) return name;
  const hash = createHash('sha1').update(name).digest('hex').slice(0, 6);
  return `${name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 25)}_${hash}`;
}

function yamlScalar(value) {
  return JSON.stringify(String(value));
}

function dshEntryLines(name, transport) {
  const serverName = dshServerName(name);
  const lines = [
    `    - id: mcp-${serverName}`,
    `      name: '${DSH_PACKAGE}'`,
    '      config:',
    `        serverName: ${serverName}`,
  ];
  if (transport.kind === 'stdio') {
    lines.push('        transport: stdio');
    lines.push(`        command: ${yamlScalar(transport.command)}`);
    if (transport.args.length) {
      lines.push('        args:');
      for (const arg of transport.args) lines.push(`          - ${yamlScalar(arg)}`);
    }
    if (transport.env.length) {
      lines.push('        env:');
      for (const [key, value] of transport.env) lines.push(`          ${yamlScalar(key)}: ${yamlScalar(value)}`);
    }
    if (transport.cwd) lines.push(`        cwd: ${yamlScalar(transport.cwd)}`);
  } else {
    lines.push('        transport: streamable-http');
    lines.push(`        url: ${yamlScalar(transport.url)}`);
    if (transport.headers.length) {
      lines.push('        headers:');
      for (const [key, value] of transport.headers) lines.push(`          ${yamlScalar(key)}: ${yamlScalar(value)}`);
    }
  }
  lines.push('        toolLoading: on-demand');
  lines.push('        toolCallTimeoutMs: 900000');
  lines.push('        startupTimeoutMs: 60000');
  return lines;
}

function dshConfiguredEntries(text) {
  const names = new Set();
  const ids = new Set();
  const serverPattern = /^[ \t]*serverName:[ \t]*(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([A-Za-z0-9_-]+))[ \t]*(?:#.*)?$/gm;
  for (const match of text.matchAll(serverPattern)) {
    let value = '';
    if (match[1] !== undefined) {
      try { value = JSON.parse(`"${match[1]}"`); } catch { value = match[1]; }
    } else if (match[2] !== undefined) {
      value = match[2].replace(/''/g, "'");
    } else {
      value = match[3];
    }
    if (value) names.add(value);
  }
  const idPattern = /^[ \t]*(?:-[ \t]+)?id:[ \t]*([A-Za-z0-9_-]+)/gm;
  for (const match of text.matchAll(idPattern)) ids.add(match[1]);
  return { names, ids };
}

function stripDshBlock(raw) {
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const start = lines.findIndex((line) => line.trim() === DSH_BLOCK_START);
  const end = lines.findIndex((line) => line.trim() === DSH_BLOCK_END);
  if (start < 0 && end < 0) return { ok: true, text: normalized };
  if (start < 0 || end < 0 || end < start) {
    return {
      ok: false,
      error: 'The Harbor MCP block in DeepAI Code cordis.patch.yml is incomplete. Fix or remove that block, then try again.',
    };
  }
  lines.splice(start, end - start + 1);
  const text = lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\s+$/, '');
  return { ok: true, text: text ? `${text}\n` : '' };
}

function buildDshConfig(raw, servers) {
  const stripped = stripDshBlock(raw);
  if (!stripped.ok) return { error: stripped.error };
  const existing = dshConfiguredEntries(stripped.text);
  const entryLines = [];
  const configured = [];
  const external = [];
  for (const [name, entry] of Object.entries(servers)) {
    const transport = serverTransport(entry);
    if (!transport) continue;
    const serverName = dshServerName(name);
    const id = `mcp-${serverName}`;
    if (existing.names.has(serverName) || existing.ids.has(id)) {
      external.push(name);
      continue;
    }
    entryLines.push(...dshEntryLines(name, transport));
    configured.push(name);
  }
  const base = stripped.text.replace(/\s+$/, '');
  let text = base ? `${base}\n` : '';
  if (entryLines.length) {
    const block = [
      DSH_BLOCK_START,
      '# Harbor updates this block when MCP servers change. Restart DeepAI Code after a change.',
      '- insert:',
      ...entryLines,
      DSH_BLOCK_END,
    ].join('\n');
    text = `${base ? `${base}\n\n` : ''}${block}\n`;
  }
  return { text, configured, external };
}

function syncDshConfig(servers) {
  const file = deepaiDshConfigPath();
  const dir = path.dirname(file);
  const result = { file, skipped: false, changed: false, configured: [], external: [], error: '' };
  if (!fs.existsSync(dir)) {
    result.skipped = true;
    return result;
  }
  let raw = '';
  try {
    raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  } catch (error) {
    result.error = `Could not read ${file}: ${cleanError(error)}`;
    return result;
  }
  const built = buildDshConfig(raw, servers);
  if (built.error) {
    result.error = built.error;
    return result;
  }
  result.configured = built.configured;
  result.external = built.external;
  const next = raw.includes('\r\n') ? built.text.replace(/\n/g, '\r\n') : built.text;
  if (next !== raw) {
    try {
      writeTextAtomic(file, next);
      result.changed = true;
    } catch (error) {
      result.error = `Could not update ${file}: ${cleanError(error)}`;
    }
  }
  return result;
}

function piLiteralValue(value) {
  let text = String(value).replace(/\$/g, () => '$$');
  if (text.startsWith('!')) text = `$!${text.slice(1)}`;
  return text;
}

function piEntry(entry) {
  const transport = serverTransport(entry);
  if (!transport) return null;
  const out = {};
  if (transport.kind === 'stdio') {
    out.command = transport.command;
    if (transport.args.length) out.args = transport.args;
    if (transport.env.length) out.env = Object.fromEntries(transport.env.map(([key, value]) => [key, piLiteralValue(value)]));
    if (transport.cwd) out.cwd = transport.cwd;
  } else {
    out.url = transport.url;
    if (transport.headers.length) out.headers = Object.fromEntries(transport.headers.map(([key, value]) => [key, piLiteralValue(value)]));
  }
  out.exposure = PI_DEFAULT_EXPOSURE;
  out.timeout = PI_DEFAULT_TIMEOUT;
  return out;
}

function readDeepAiSyncState() {
  const file = path.join(harborDataDir(), DEEP_AI_SYNC_STATE_FILE);
  let raw = '';
  try {
    raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    const keys = Array.isArray(parsed && parsed.piManaged) ? parsed.piManaged.filter((key) => typeof key === 'string') : [];
    return { file, raw, keys };
  } catch {
    return { file, raw, keys: [] };
  }
}

function syncPiConfig(servers) {
  const file = deepaiPiMcpConfigPath();
  const dir = path.dirname(file);
  const result = { file, skipped: false, changed: false, added: [], updated: [], removed: [], external: [], error: '' };
  if (!fs.existsSync(dir)) {
    result.skipped = true;
    return result;
  }
  let raw = '';
  try {
    raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  } catch (error) {
    result.error = `Could not read ${file}: ${cleanError(error)}`;
    return result;
  }
  let config;
  if (!raw.trim()) {
    config = { mcpServers: {} };
  } else {
    try {
      config = JSON.parse(raw);
    } catch {
      result.error = `Fix ${file} first: it is not valid JSON.`;
      return result;
    }
    if (!isRecord(config)) {
      result.error = `Fix ${file} first: it must contain a JSON object.`;
      return result;
    }
    if (config.mcpServers === undefined || config.mcpServers === null) config.mcpServers = {};
    else if (!isRecord(config.mcpServers)) {
      result.error = `Fix ${file} first: mcpServers must be a JSON object.`;
      return result;
    }
  }
  const entries = config.mcpServers;
  const state = readDeepAiSyncState();
  const managed = new Set(state.keys);
  const active = new Map();
  for (const [name, entry] of Object.entries(servers)) {
    const next = piEntry(entry);
    if (next) active.set(canonicalName(name), { name, entry: next });
  }
  for (const key of Array.from(managed)) {
    if (active.has(canonicalName(key))) continue;
    if (hasOwn(entries, key)) {
      delete entries[key];
      result.removed.push(key);
    }
    managed.delete(key);
  }
  for (const [canonical, { name, entry }] of active) {
    const existingKey = Object.keys(entries).find((key) => canonicalName(key) === canonical);
    if (existingKey) {
      if (!managed.has(existingKey)) {
        result.external.push(existingKey);
        continue;
      }
      const current = isRecord(entries[existingKey]) ? entries[existingKey] : {};
      const next = { ...entry };
      if (typeof current.exposure === 'string' && current.exposure) next.exposure = current.exposure;
      if (Number.isFinite(current.timeout)) next.timeout = current.timeout;
      if (typeof current.description === 'string' && current.description.trim()) next.description = current.description;
      if (JSON.stringify(next) !== JSON.stringify(current)) {
        entries[existingKey] = next;
        result.updated.push(existingKey);
      }
      continue;
    }
    entries[name] = entry;
    managed.add(name);
    result.added.push(name);
  }
  const changed = result.added.length > 0 || result.updated.length > 0 || result.removed.length > 0
    || (!raw.trim() && Object.keys(entries).length > 0);
  if (changed) {
    try {
      writeTextAtomic(file, `${JSON.stringify(config, null, 2)}\n`);
      result.changed = true;
    } catch (error) {
      result.error = `Could not update ${file}: ${cleanError(error)}`;
      return result;
    }
  }
  const sortedKeys = Array.from(managed).sort();
  const stateChanged = JSON.stringify(sortedKeys) !== JSON.stringify(state.keys.slice().sort());
  if (stateChanged) {
    try {
      writeTextAtomic(state.file, `${JSON.stringify({ piManaged: sortedKeys }, null, 2)}\n`);
    } catch (error) {
      result.error = result.error || `Could not save ${state.file}: ${cleanError(error)}`;
    }
  }
  return result;
}

function syncDeepAiConfigs(servers) {
  const dsh = syncDshConfig(servers);
  const pi = syncPiConfig(servers);
  const errors = [dsh.error, pi.error].filter(Boolean);
  return {
    ok: errors.length === 0,
    changed: Boolean(dsh.changed || pi.changed),
    targets: { dsh, pi },
    error: errors.join(' '),
  };
}

function safeSyncDeepAi(servers) {
  try {
    return syncDeepAiConfigs(servers);
  } catch (error) {
    return { ok: false, changed: false, targets: {}, error: cleanError(error) };
  }
}

export function syncMcpServersToDeepAi() {
  let config;
  try {
    config = readConfig().config;
  } catch (error) {
    return { ok: false, changed: false, targets: {}, error: cleanError(error) };
  }
  return safeSyncDeepAi(config.mcpServers);
}

#!/usr/bin/env node
// harbor MCP stdio server (no dependencies).
// One call to swarm_spawn launches 3-10 top-level DeepAI Code conversations.
// Tools: swarm_spawn, swarm_status, swarm_wait, swarm_read, swarm_send, swarm_stop,
// mcp_install_server, mcp_list_servers, mcp_remove_server.
// CLI fallback: install-mcp '<json>', list-mcp-servers, remove-mcp-server <name>.

import { createInterface } from 'node:readline';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  MIN_AGENTS, MAX_AGENTS, ROLE_NAMES, MODELS, EFFORTS, buildSpawnTasks, spawnBatch, statusInfo,
  waitThreads, readThreads, sendThread, interruptThreads, normalizeThreadIds,
} from './deepai-swarm.mjs';

const VERSION = '1.2.0';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const THREAD_IDS_SCHEMA = { type: 'array', minItems: 1, maxItems: MAX_AGENTS, items: { type: 'string' } };
const MAX_CONFIG_SERVERS = 50;

const TOOLS = [
  {
    name: 'swarm_spawn',
    description: 'Spawn 3-10 top-level DeepAI Code agents in ONE call. Give a goal (optional count 3-10) or explicit agents. Enforces minimum 3, maximum 10, and the 10-agent running cap. cwd is required and must be the absolute project folder.',
    inputSchema: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: 'Overall goal. The helper writes a role brief for each selected agent.' },
        count: { type: 'integer', minimum: MIN_AGENTS, maximum: MAX_AGENTS, description: 'Number of agents: 3 to 10 (default 3).' },
        roles: { type: 'array', items: { type: 'string', enum: ROLE_NAMES }, minItems: MIN_AGENTS, maxItems: MAX_AGENTS, uniqueItems: true, description: 'Explicit roles. Must match count and contain 3-10 unique roles.' },
        agents: {
          type: 'array', minItems: MIN_AGENTS, maxItems: MAX_AGENTS,
          items: {
            type: 'object',
            properties: {
              role: { type: 'string', enum: ROLE_NAMES },
              title: { type: 'string' },
              prompt: { type: 'string' },
            },
            required: ['prompt'],
          },
          description: 'Explicit jobs {role?, title?, prompt}. Use this instead of goal/count/roles.',
        },
        cwd: { type: 'string', description: 'REQUIRED absolute project folder for the agents.' },
        projectTitle: { type: 'string', description: 'Title for a newly registered project.' },
        model: { type: 'string', enum: Object.keys(MODELS), description: 'Default deepseek-v4.1-flash (DeepSeek V4.1 Flash 1017).' },
        effort: { type: 'string', enum: EFFORTS, description: 'Thinking effort. Default max.' },
        parent: { type: 'string', description: 'Parent agent reference as provider:threadId (for example deepai:<your own threadId>) when you spawn agents from inside your conversation. Harbor hangs the new agents under that parent in the tree.' },
      },
      required: ['cwd'],
      additionalProperties: false,
    },
  },
  {
    name: 'swarm_status',
    description: 'Check the DeepAI Code app, sign-in, running agents, free slots and valid roles.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'swarm_wait',
    description: 'Wait for one or more agent threads in one call. timeoutMs is 0 to 900000 (default 100000). Timed out agents keep working.',
    inputSchema: {
      type: 'object',
      properties: {
        threadIds: THREAD_IDS_SCHEMA,
        timeoutMs: { type: 'integer', minimum: 0, maximum: 900000 },
      },
      required: ['threadIds'],
      additionalProperties: false,
    },
  },
  {
    name: 'swarm_read',
    description: 'Read the last assistant reply from one or more agent threads in one call.',
    inputSchema: {
      type: 'object',
      properties: {
        threadIds: THREAD_IDS_SCHEMA,
        all: { type: 'boolean', description: 'Include all text messages.' },
      },
      required: ['threadIds'],
      additionalProperties: false,
    },
  },
  {
    name: 'swarm_send',
    description: 'Send a follow-up message to an existing agent conversation.',
    inputSchema: {
      type: 'object',
      properties: {
        threadId: { type: 'string' },
        prompt: { type: 'string' },
        title: { type: 'string' },
      },
      required: ['threadId', 'prompt'],
      additionalProperties: false,
    },
  },
  {
    name: 'swarm_stop',
    description: 'Interrupt one or more running agent threads in one call.',
    inputSchema: {
      type: 'object',
      properties: {
        threadIds: THREAD_IDS_SCHEMA,
        reason: { type: 'string' },
      },
      required: ['threadIds'],
      additionalProperties: false,
    },
  },
  {
    name: 'mcp_install_server',
    description: 'Install an MCP server into Harbor (Settings > MCP servers). Use this when the user says "install this MCP", "add this MCP to Harbor", or gives an MCP config, URL or command to install. Do not write a custom MCP client. Writes ~/.agents/mcp.json and syncs DeepAI Code DSH and Pi configs. Pass direct fields, or paste the full config JSON in config. Existing servers are kept unless replace is true. Restart DeepAI Code or the MCP client after install.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Server name (letters, numbers, dashes or underscores). Required for direct fields or a single-server config with no name.' },
        type: { type: 'string', enum: ['stdio', 'http'], description: 'stdio for a local command, http for a remote URL. Inferred when omitted.' },
        command: { type: 'string', description: 'Program that starts a stdio server, for example npx, uvx or node.' },
        args: { anyOf: [{ type: 'array', items: { type: 'string' } }, { type: 'string' }], description: 'Arguments for a stdio server.' },
        env: { type: 'object', description: 'Environment variables for a stdio server as name and value pairs.' },
        cwd: { type: 'string', description: 'Working folder for a stdio server.' },
        url: { type: 'string', description: 'URL of a remote streamable HTTP MCP server.' },
        headers: { type: 'object', description: 'HTTP headers for a remote server as name and value pairs.' },
        config: { anyOf: [{ type: 'object' }, { type: 'string' }], description: 'Full MCP config JSON as text or an object, for example { "mcpServers": { "name": { "command": "npx", "args": [] } } }.' },
        replace: { type: 'boolean', description: 'Replace an existing server with the same name.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'mcp_list_servers',
    description: 'List the MCP servers installed in Harbor (~/.agents/mcp.json). Saved environment and header values are not returned.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'mcp_remove_server',
    description: 'Remove an MCP server from Harbor (~/.agents/mcp.json) and from the DeepAI Code DSH and Pi configs. Harbor-managed servers cannot be removed.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Name of the MCP server to remove.' },
      },
      required: ['name'],
      additionalProperties: false,
    },
  },
];

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function errorText(error) {
  return String((error && error.message) || error || 'unknown error').slice(0, 1500);
}

function harborManagerCandidates() {
  const roots = [];
  if (typeof process.env.HARBOR_ROOT === 'string' && process.env.HARBOR_ROOT.trim()) {
    roots.push(path.resolve(process.env.HARBOR_ROOT.trim()));
  }
  roots.push(path.resolve(__dirname, '..', '..', '..'));
  try {
    const mcpFile = process.env.HARBOR_AGENTS_MCP || path.join(os.homedir(), '.agents', 'mcp.json');
    const parsed = JSON.parse(fs.readFileSync(mcpFile, 'utf8'));
    const env = parsed && parsed.mcpServers && parsed.mcpServers.harbor && parsed.mcpServers.harbor.env;
    if (env && typeof env.HARBOR_ROOT === 'string' && env.HARBOR_ROOT.trim()) {
      roots.push(path.resolve(env.HARBOR_ROOT.trim()));
    }
  } catch { /* mcp.json may not exist yet */ }
  return Array.from(new Set(roots));
}

async function loadHarborMcpManager() {
  for (const root of harborManagerCandidates()) {
    const file = path.join(root, 'mcp-servers.mjs');
    try {
      if (!fs.statSync(file).isFile()) continue;
      const manager = await import(pathToFileURL(file).href);
      if (typeof manager.addMcpServers === 'function'
        && typeof manager.removeMcpServer === 'function'
        && typeof manager.listMcpServers === 'function') {
        return manager;
      }
    } catch { /* try the next candidate */ }
  }
  throw new Error('Harbor MCP manager was not found. Open Harbor > Settings > Harbor skill and dependencies > Install dependencies, then restart DeepAI Code or the MCP client.');
}

function parseConfigInput(raw) {
  if (typeof raw !== 'string') return raw;
  const text = raw.trim();
  if (!text) throw new Error('config is empty. Paste the full MCP config JSON.');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('config is not valid JSON. Paste the full MCP config from the setup guide, including { and }.');
  }
}

function normalizeConfigType(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!raw) return '';
  if (raw === 'streamable-http' || raw === 'http') return 'http';
  if (raw === 'stdio') return 'stdio';
  return raw;
}

function configEntryPayload(name, value) {
  const payload = { name };
  const type = normalizeConfigType(value.type !== undefined ? value.type : value.transport);
  if (type) payload.type = type;
  if (typeof value.command === 'string') payload.command = value.command;
  if (value.args !== undefined) payload.args = value.args;
  if (isRecord(value.env)) payload.env = value.env;
  if (typeof value.cwd === 'string') payload.cwd = value.cwd;
  if (typeof value.url === 'string') payload.url = value.url;
  if (isRecord(value.headers)) payload.headers = value.headers;
  return payload;
}

function directServerPayload(args) {
  const payload = {};
  if (typeof args.name === 'string') payload.name = args.name;
  if (args.type !== undefined) payload.type = args.type;
  if (args.command !== undefined) payload.command = args.command;
  if (args.args !== undefined) payload.args = args.args;
  if (args.env !== undefined) payload.env = args.env;
  if (args.cwd !== undefined) payload.cwd = args.cwd;
  if (args.url !== undefined) payload.url = args.url;
  if (args.headers !== undefined) payload.headers = args.headers;
  return payload;
}

function serverEntriesFromArgs(rawArgs) {
  let args = isRecord(rawArgs) ? rawArgs : {};
  if (args.config === undefined && (isRecord(args.mcpServers) || isRecord(args.servers))) {
    args = { ...args, config: args };
  }
  if (args.config === undefined || args.config === null) {
    return [{ name: typeof args.name === 'string' ? args.name.trim() : '', payload: directServerPayload(args) }];
  }
  const parsed = parseConfigInput(args.config);
  if (!isRecord(parsed)) throw new Error('config must be a JSON object with mcpServers.');
  let source = null;
  if (isRecord(parsed.mcpServers)) source = parsed.mcpServers;
  else if (isRecord(parsed.servers)) source = parsed.servers;
  else if (typeof parsed.command === 'string' || typeof parsed.url === 'string') {
    const name = (typeof args.name === 'string' && args.name.trim()) || (typeof parsed.name === 'string' && parsed.name.trim()) || '';
    if (!name) throw new Error('This config has no server name. Pass name with the server config.');
    source = { [name]: parsed };
  } else {
    throw new Error('No mcpServers found in config. Paste the full MCP config or pass name with command or url.');
  }
  const entries = [];
  for (const [rawName, value] of Object.entries(source)) {
    if (entries.length >= MAX_CONFIG_SERVERS) throw new Error(`Install at most ${MAX_CONFIG_SERVERS} MCP servers in one call.`);
    if (!isRecord(value)) throw new Error(`Server ${rawName} config must be a JSON object.`);
    const name = String(rawName).trim();
    entries.push({ name, payload: configEntryPayload(name, value) });
  }
  if (!entries.length) throw new Error('The config has no MCP servers.');
  return entries;
}

async function installMcpServerTool(rawArgs = {}) {
  const args = isRecord(rawArgs) ? rawArgs : {};
  const manager = await loadHarborMcpManager();
  const entries = serverEntriesFromArgs(args);
  const batch = manager.addMcpServers(entries.map((entry) => entry.payload), { replace: args.replace === true });
  const warning = batch.deepai && batch.deepai.ok === false
    ? `Server saved, but DeepAI Code config sync failed: ${batch.deepai.error || 'unknown error'}`
    : '';
  if (entries.length === 1) {
    const first = batch.results[0];
    const result = {
      ok: true,
      file: batch.file,
      exists: batch.exists,
      server: first.server,
      servers: batch.servers,
      replaced: first.replaced,
      deepai: batch.deepai,
    };
    if (warning) result.warning = warning;
    return result;
  }
  const installed = batch.results.map((item) => item.server.name).filter(Boolean);
  return {
    ok: true,
    installed,
    replaced: batch.results.filter((item) => item.replaced).map((item) => item.server.name),
    servers: batch.servers,
    deepai: batch.deepai,
    ...(warning ? { warning } : {}),
  };
}

async function removeMcpServerTool(args = {}) {
  const name = typeof args.name === 'string' ? args.name.trim() : '';
  if (!name) throw new Error('Enter the MCP server name to remove.');
  const manager = await loadHarborMcpManager();
  return manager.removeMcpServer(name);
}

async function callSwarmTool(name, args = {}) {
  if (name === 'swarm_spawn') {
    if (!args.cwd || !path.isAbsolute(String(args.cwd))) throw new Error('cwd is required: pass the absolute project folder.');
    let stat = null;
    try { stat = fs.statSync(String(args.cwd)); } catch {}
    if (!stat || !stat.isDirectory()) throw new Error('cwd is not an existing folder: ' + args.cwd);
    if (!args.agents && !args.tasks && !args.goal) throw new Error('Provide goal (+ optional count 3-10 or roles), or agents with 3-10 items.');
    const tasks = buildSpawnTasks({ agents: args.agents, goal: args.goal, count: args.count, roles: args.roles });
    return spawnBatch({
      tasks,
      cwd: String(args.cwd),
      model: args.model,
      effort: args.effort,
      'project-title': args.projectTitle,
      parent: args.parent,
    });
  }
  if (name === 'swarm_status') return statusInfo();
  if (name === 'swarm_wait') return waitThreads(normalizeThreadIds(args.threadIds), { timeoutMs: args.timeoutMs });
  if (name === 'swarm_read') return readThreads(normalizeThreadIds(args.threadIds), { all: !!args.all });
  if (name === 'swarm_send') return sendThread(args.threadId, args.prompt, { title: args.title });
  if (name === 'swarm_stop') return interruptThreads(normalizeThreadIds(args.threadIds), { reason: args.reason });
  if (name === 'mcp_install_server') return installMcpServerTool(args);
  if (name === 'mcp_list_servers') {
    const manager = await loadHarborMcpManager();
    return manager.listMcpServers();
  }
  if (name === 'mcp_remove_server') return removeMcpServerTool(args);
  throw new Error('Unknown tool "' + name + '".');
}

function writeMessage(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handleMessage(msg) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return;
  if (msg.id === undefined || msg.id === null) return; // notification
  const id = msg.id;
  try {
    if (msg.method === 'initialize') {
      const params = msg.params || {};
      writeMessage({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params.protocolVersion || '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'harbor', version: VERSION },
          instructions: 'Harbor swarm and MCP control. Swarm size is ' + MIN_AGENTS + '-' + MAX_AGENTS + ' agents; max ' + MAX_AGENTS + ' running at once. Use swarm_spawn with cwd set to the project folder. Use mcp_install_server when the user says "install this MCP" or asks to add an MCP server to Harbor.',
        },
      });
      return;
    }
    if (msg.method === 'ping') {
      writeMessage({ jsonrpc: '2.0', id, result: {} });
      return;
    }
    if (msg.method === 'tools/list') {
      writeMessage({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }
    if (msg.method === 'tools/call') {
      const params = msg.params || {};
      try {
        const out = await callSwarmTool(params.name, params.arguments || {});
        const result = { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
        if (out && typeof out === 'object' && !Array.isArray(out)) result.structuredContent = out;
        if (out && out.ok === false) result.isError = true;
        writeMessage({ jsonrpc: '2.0', id, result });
      } catch (err) {
        const error = errorText(err);
        writeMessage({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ ok: false, error }, null, 2) }],
            isError: true,
          },
        });
      }
      return;
    }
    writeMessage({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + msg.method } });
  } catch (err) {
    writeMessage({ jsonrpc: '2.0', id, error: { code: -32603, message: String((err && err.message) || err) } });
  }
}

async function runCli(argv) {
  const command = argv[0];
  if (command === 'install-mcp') {
    const raw = argv.slice(1).join(' ').trim();
    if (!raw) throw new Error('Pass a JSON object with the MCP server config, or use the mcp_install_server MCP tool.');
    let args;
    try {
      args = JSON.parse(raw);
    } catch {
      throw new Error('The install-mcp argument must be valid JSON.');
    }
    return installMcpServerTool(args);
  }
  if (command === 'list-mcp-servers') {
    const manager = await loadHarborMcpManager();
    return manager.listMcpServers();
  }
  if (command === 'remove-mcp-server') {
    return removeMcpServerTool({ name: argv.slice(1).join(' ') });
  }
  throw new Error('Unknown command. Use install-mcp <json>, list-mcp-servers, remove-mcp-server <name>, or start with no arguments for MCP stdio.');
}

const cliArgs = process.argv.slice(2);
if (cliArgs.length) {
  runCli(cliArgs)
    .then((out) => {
      process.stdout.write(JSON.stringify(out, null, 2) + '\n');
      if (out && out.ok === false) process.exitCode = 1;
    })
    .catch((err) => {
      process.stdout.write(JSON.stringify({ ok: false, error: errorText(err) }, null, 2) + '\n');
      process.exitCode = 1;
    });
} else {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try { msg = JSON.parse(trimmed); } catch { return; }
    handleMessage(msg).catch(() => {});
  });
}

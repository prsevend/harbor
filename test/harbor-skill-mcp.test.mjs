import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills', 'harbor', 'scripts', 'swarm-mcp.mjs');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-skill-mcp-'));

after(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

function makeCase(name) {
  const dir = path.join(tempRoot, name);
  const agentsMcp = path.join(dir, '.agents', 'mcp.json');
  const dataDir = path.join(dir, 'data');
  const deepaiDb = path.join(dir, 'deepai', 'userdata', 'statev2.sqlite');
  const userData = path.dirname(deepaiDb);
  const dshFile = path.join(userData, 'deepai', 'dsh', 'cordis.patch.yml');
  const piFile = path.join(userData, 'deepai', 'pi', 'deepai', 'mcp.json');
  fs.mkdirSync(path.dirname(dshFile), { recursive: true });
  fs.mkdirSync(path.dirname(piFile), { recursive: true });
  fs.writeFileSync(dshFile, [
    '# User patch layer.',
    '- insert:',
    '    - id: mcp-ext',
    "      name: '@deepseek-ai/dsh-mcp-client'",
    '      config:',
    '        serverName: ext',
    '        transport: stdio',
    '        command: "ext"',
    '',
  ].join('\n'));
  fs.writeFileSync(piFile, `${JSON.stringify({
    mcpServers: {
      ext: { command: 'ext', args: ['x'], exposure: 'deferred', timeout: 900 },
    },
  }, null, 2)}\n`);
  return {
    dir,
    agentsMcp,
    dataDir,
    deepaiDb,
    dshFile,
    piFile,
    env: {
      ...process.env,
      HARBOR_ROOT: ROOT,
      HARBOR_AGENTS_MCP: agentsMcp,
      HARBOR_DATA_DIR: dataDir,
      HARBOR_DEEPAI_DB: deepaiDb,
    },
  };
}

function startMcp(env) {
  const child = spawn(process.execPath, [SCRIPT], { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let nextId = 1;
  let buffer = '';
  let stderr = '';
  const pending = new Map();
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      const resolver = pending.get(message.id);
      if (resolver) {
        pending.delete(message.id);
        resolver(message);
      }
    }
  });
  function request(method, params = {}, timeoutMs = 15000) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP timeout for ${method}. stderr: ${stderr}`));
      }, timeoutMs);
      pending.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }
  function close() {
    try { child.stdin.end(); } catch { /* ignore */ }
    try { child.kill(); } catch { /* ignore */ }
  }
  return { request, close };
}

test('harbor MCP tools install, list, replace, and remove MCP servers', async () => {
  const ctx = makeCase('mcp-tools');
  const client = startMcp(ctx.env);
  try {
    const init = await client.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'harbor-test', version: '1.0.0' },
    });
    assert.equal(init.result.serverInfo.name, 'harbor');
    assert.match(init.result.instructions, /mcp_install_server/);

    const listedTools = await client.request('tools/list');
    const names = listedTools.result.tools.map((tool) => tool.name);
    for (const name of ['swarm_spawn', 'mcp_install_server', 'mcp_list_servers', 'mcp_remove_server']) {
      assert.ok(names.includes(name), `${name} should be listed`);
    }

    const configText = JSON.stringify({
      mcpServers: {
        demo: {
          command: 'cmd.exe',
          args: ['/c', 'demo.bat'],
          env: { DEMO_TOKEN: 'secret-env-value' },
        },
      },
    });
    const installed = await client.request('tools/call', {
      name: 'mcp_install_server',
      arguments: { config: configText },
    });
    assert.notEqual(installed.result.isError, true, installed.result.content[0].text);
    assert.equal(installed.result.structuredContent.ok, true);
    assert.equal(installed.result.structuredContent.server.name, 'demo');
    assert.equal(installed.result.structuredContent.replaced, false);
    assert.equal(installed.result.structuredContent.deepai.ok, true);
    assert.equal(installed.result.content[0].text.includes('secret-env-value'), false);

    const saved = JSON.parse(fs.readFileSync(ctx.agentsMcp, 'utf8'));
    assert.deepEqual(saved.mcpServers.demo, {
      command: 'cmd.exe',
      args: ['/c', 'demo.bat'],
      env: { DEMO_TOKEN: 'secret-env-value' },
    });
    const dshText = fs.readFileSync(ctx.dshFile, 'utf8');
    assert.match(dshText, /^\s*serverName: demo$/m);
    assert.match(dshText, /^\s*serverName: ext$/m);
    const piConfig = JSON.parse(fs.readFileSync(ctx.piFile, 'utf8'));
    assert.equal(piConfig.mcpServers.demo.command, 'cmd.exe');
    assert.equal(piConfig.mcpServers.ext.command, 'ext');

    const listed = await client.request('tools/call', { name: 'mcp_list_servers', arguments: {} });
    assert.notEqual(listed.result.isError, true, listed.result.content[0].text);
    assert.ok(listed.result.structuredContent.servers.some((server) => server.name === 'demo' && server.kind === 'stdio'));
    assert.equal(listed.result.content[0].text.includes('secret-env-value'), false);

    const duplicate = await client.request('tools/call', {
      name: 'mcp_install_server',
      arguments: { name: 'demo', command: 'node' },
    });
    assert.equal(duplicate.result.isError, true);
    assert.match(duplicate.result.content[0].text, /already exists/);

    const replaced = await client.request('tools/call', {
      name: 'mcp_install_server',
      arguments: {
        name: 'demo',
        type: 'http',
        url: 'https://example.com/mcp',
        headers: { Authorization: 'Bearer secret-header' },
        replace: true,
      },
    });
    assert.notEqual(replaced.result.isError, true, replaced.result.content[0].text);
    assert.equal(replaced.result.structuredContent.replaced, true);
    assert.equal(replaced.result.structuredContent.server.kind, 'http');
    assert.equal(replaced.result.content[0].text.includes('secret-header'), false);
    const piReplaced = JSON.parse(fs.readFileSync(ctx.piFile, 'utf8'));
    assert.equal(piReplaced.mcpServers.demo.url, 'https://example.com/mcp');
    assert.equal(piReplaced.mcpServers.demo.headers.Authorization, 'Bearer secret-header');

    const removed = await client.request('tools/call', {
      name: 'mcp_remove_server',
      arguments: { name: 'demo' },
    });
    assert.notEqual(removed.result.isError, true, removed.result.content[0].text);
    assert.equal(removed.result.structuredContent.removed, 'demo');
    const savedAfter = JSON.parse(fs.readFileSync(ctx.agentsMcp, 'utf8'));
    assert.equal(savedAfter.mcpServers.demo, undefined);
    assert.doesNotMatch(fs.readFileSync(ctx.dshFile, 'utf8'), /serverName: demo/);
    const piAfter = JSON.parse(fs.readFileSync(ctx.piFile, 'utf8'));
    assert.equal(piAfter.mcpServers.demo, undefined);
    assert.equal(piAfter.mcpServers.ext.command, 'ext');
  } finally {
    client.close();
  }
});

test('swarm-mcp CLI fallback installs, lists, and removes MCP servers', () => {
  const ctx = makeCase('cli-fallback');
  const config = JSON.stringify({
    mcpServers: {
      'cli-demo': {
        url: 'https://example.com/cli-mcp',
        headers: { 'X-Key': 'cli-secret' },
      },
    },
  });
  const install = spawnSync(process.execPath, [SCRIPT, 'install-mcp', config], {
    env: ctx.env,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(install.status, 0, install.stderr + install.stdout);
  const installed = JSON.parse(install.stdout);
  assert.equal(installed.ok, true);
  assert.equal(installed.server.name, 'cli-demo');
  assert.equal(installed.server.kind, 'http');
  assert.equal(install.stdout.includes('cli-secret'), false);

  const list = spawnSync(process.execPath, [SCRIPT, 'list-mcp-servers'], {
    env: ctx.env,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(list.status, 0, list.stderr + list.stdout);
  assert.ok(JSON.parse(list.stdout).servers.some((server) => server.name === 'cli-demo'));

  const duplicate = spawnSync(process.execPath, [SCRIPT, 'install-mcp', config], {
    env: ctx.env,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(duplicate.status, 1);
  assert.equal(JSON.parse(duplicate.stdout).ok, false);
  assert.match(JSON.parse(duplicate.stdout).error, /already exists/);

  const remove = spawnSync(process.execPath, [SCRIPT, 'remove-mcp-server', 'cli-demo'], {
    env: ctx.env,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(remove.status, 0, remove.stderr + remove.stdout);
  assert.equal(JSON.parse(remove.stdout).removed, 'cli-demo');
  const piConfig = JSON.parse(fs.readFileSync(ctx.piFile, 'utf8'));
  assert.equal(piConfig.mcpServers['cli-demo'], undefined);
});

test('a multi-server config with one invalid entry writes nothing', () => {
  const ctx = makeCase('atomic-config');
  const config = JSON.stringify({
    mcpServers: {
      good: { command: 'node', args: ['good.js'] },
      bad: { args: ['missing-command.js'] },
    },
  });
  const install = spawnSync(process.execPath, [SCRIPT, 'install-mcp', config], {
    env: ctx.env,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(install.status, 1);
  const result = JSON.parse(install.stdout);
  assert.equal(result.ok, false);
  assert.match(result.error, /Enter the command/);
  assert.equal(fs.existsSync(ctx.agentsMcp), false, 'mcp.json must not be created on a failed batch');
  assert.equal(fs.existsSync(path.join(ctx.dataDir, 'mcp-deepai-sync.json')), false);
  assert.doesNotMatch(fs.readFileSync(ctx.dshFile, 'utf8'), /serverName: good/);
  const piConfig = JSON.parse(fs.readFileSync(ctx.piFile, 'utf8'));
  assert.equal(piConfig.mcpServers.good, undefined);
});

test('the installed skill copy uses only the harbor entry env, including custom paths', () => {
  const ctx = makeCase('installed-entry-env');
  const fakeHome = path.join(ctx.dir, 'home');
  fs.mkdirSync(fakeHome, { recursive: true });
  const skillDir = path.join(ctx.dir, 'installed-skill');
  fs.cpSync(path.join(ROOT, 'skills', 'harbor'), skillDir, { recursive: true });
  const installedScript = path.join(skillDir, 'scripts', 'swarm-mcp.mjs');
  const entryEnv = {
    HARBOR_ROOT: ROOT,
    HARBOR_AGENTS_MCP: ctx.agentsMcp,
    HARBOR_DATA_DIR: ctx.dataDir,
    HARBOR_DEEPAI_DB: ctx.deepaiDb,
  };
  fs.mkdirSync(path.dirname(ctx.agentsMcp), { recursive: true });
  fs.writeFileSync(ctx.agentsMcp, `${JSON.stringify({
    mcpServers: {
      harbor: { command: process.execPath, args: [installedScript], env: entryEnv },
    },
  }, null, 2)}\n`);
  const env = { ...process.env };
  for (const key of ['HARBOR_ROOT', 'HARBOR_AGENTS_MCP', 'HARBOR_DATA_DIR', 'HARBOR_DEEPAI_DB']) delete env[key];
  env.HOME = fakeHome;
  env.USERPROFILE = fakeHome;
  Object.assign(env, entryEnv);
  const config = JSON.stringify({
    mcpServers: {
      'env-demo': { command: 'node', args: ['srv.js'], env: { TOKEN: 'custom-secret' } },
    },
  });
  const install = spawnSync(process.execPath, [installedScript, 'install-mcp', config], {
    env,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(install.status, 0, install.stderr + install.stdout);
  assert.equal(JSON.parse(install.stdout).ok, true);
  assert.equal(install.stdout.includes('custom-secret'), false);
  const saved = JSON.parse(fs.readFileSync(ctx.agentsMcp, 'utf8'));
  assert.equal(saved.mcpServers['env-demo'].command, 'node');
  assert.equal(fs.existsSync(path.join(fakeHome, '.agents', 'mcp.json')), false, 'must not write the default mcp.json');
  assert.equal(fs.existsSync(path.join(fakeHome, '.deepai-code')), false, 'must not write default DeepAI configs');
  assert.match(fs.readFileSync(ctx.dshFile, 'utf8'), /^\s*serverName: env-demo$/m);
  const piConfig = JSON.parse(fs.readFileSync(ctx.piFile, 'utf8'));
  assert.equal(piConfig.mcpServers['env-demo'].command, 'node');
});

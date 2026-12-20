import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-mcp-servers-'));
const configFile = path.join(tempRoot, '.agents', 'mcp.json');
const dataDir = path.join(tempRoot, 'data');
const deepaiDb = path.join(tempRoot, 'deepai', 'userdata', 'statev2.sqlite');
const deepaiUserDir = path.dirname(deepaiDb);
const dshFile = path.join(deepaiUserDir, 'deepai', 'dsh', 'cordis.patch.yml');
const piFile = path.join(deepaiUserDir, 'deepai', 'pi', 'deepai', 'mcp.json');
const savedEnv = {};
for (const key of ['HARBOR_AGENTS_MCP', 'HARBOR_DATA_DIR', 'HARBOR_DEEPAI_DB']) savedEnv[key] = process.env[key];
process.env.HARBOR_AGENTS_MCP = configFile;
process.env.HARBOR_DATA_DIR = dataDir;
process.env.HARBOR_DEEPAI_DB = deepaiDb;

after(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

const servers = await import('../mcp-servers.mjs');

const dshHeader = '# User patch layer for every DSH profile (DeepAI Code).\n';
const dshSeed = `${dshHeader}- insert:\n    - id: mcp-freebuff\n      name: '@deepseek-ai/dsh-mcp-client'\n      config:\n        serverName: freebuff\n        transport: stdio\n        command: "node"\n        args:\n          - "bridge.js"\n          - "serve"\n    - id: mcp-other\n      name: '@deepseek-ai/dsh-mcp-client'\n      config:\n        serverName: other\n        transport: stdio\n        command: "other-bin"\n`;
const freebuffPi = {
  command: 'node',
  args: ['bridge.js', 'serve'],
  description: 'Keep this Freebuff entry',
  exposure: 'deferred',
  timeout: 900,
};
const otherPi = {
  command: 'other-bin',
  args: ['x'],
  description: 'Keep this user entry',
  exposure: 'deferred',
  timeout: 900,
};

function seedDeepAi() {
  fs.mkdirSync(path.dirname(dshFile), { recursive: true });
  fs.mkdirSync(path.dirname(piFile), { recursive: true });
  fs.writeFileSync(dshFile, dshSeed);
  fs.writeFileSync(piFile, `${JSON.stringify({ mcpServers: { freebuff: freebuffPi, other: otherPi } }, null, 2)}\n`);
}

test('listMcpServers returns an empty list when mcp.json does not exist', () => {
  const result = servers.listMcpServers();
  assert.equal(result.ok, true);
  assert.equal(result.file, configFile);
  assert.equal(result.exists, false);
  assert.deepEqual(result.servers, []);
  assert.equal(result.presets, undefined);
});

test('DeepAI config sync is a no-op when DeepAI Code folders do not exist', () => {
  const result = servers.syncMcpServersToDeepAi();
  assert.equal(result.ok, true);
  assert.equal(result.changed, false);
  assert.equal(result.targets.dsh.skipped, true);
  assert.equal(result.targets.pi.skipped, true);
  assert.equal(fs.existsSync(path.dirname(dshFile)), false);
  assert.equal(fs.existsSync(path.dirname(piFile)), false);
});

test('addMcpServer saves stdio and HTTP servers, syncs DeepAI Code, and hides secret values in summaries', () => {
  seedDeepAi();
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify({
    mcpServers: {
      other: { command: 'other-bin', args: ['x'] },
      harbor: { command: process.execPath, args: ['swarm-mcp.mjs'] },
      freebuff: { command: process.execPath, args: ['bridge.js', 'serve'], env: { FREEBUFF_MCP_CLI_MODE: 'pty' } },
    },
    keep: true,
  }, null, 2));

  const stdio = servers.addMcpServer({
    name: 'filesystem',
    type: 'stdio',
    command: ' npx ',
    args: [' -y ', '@modelcontextprotocol/server-filesystem', 'C:\\projects'],
    env: { GITHUB_TOKEN: 'secret-token', DEBUG: '1' },
    cwd: 'C:\\projects',
  });
  assert.equal(stdio.ok, true);
  assert.equal(stdio.server.kind, 'stdio');
  assert.equal(stdio.server.command, 'npx');
  assert.equal(stdio.server.argCount, 3);
  assert.equal(stdio.server.cwd, 'C:\\projects');
  assert.deepEqual(stdio.server.envKeys.slice().sort(), ['DEBUG', 'GITHUB_TOKEN']);
  assert.equal(JSON.stringify(stdio).includes('secret-token'), false, 'env values should not be returned');
  assert.equal(stdio.deepai.ok, true);
  assert.equal(stdio.deepai.changed, true);
  assert.equal(stdio.deepai.targets.dsh.changed, true);
  assert.equal(stdio.deepai.targets.pi.changed, true);
  assert.deepEqual(stdio.deepai.targets.dsh.configured.slice().sort(), ['filesystem', 'harbor']);
  assert.deepEqual(stdio.deepai.targets.dsh.external.slice().sort(), ['freebuff', 'other']);
  assert.deepEqual(stdio.deepai.targets.pi.external.slice().sort(), ['freebuff', 'other']);

  let dshText = fs.readFileSync(dshFile, 'utf8');
  assert.equal(dshText.startsWith(dshSeed.trimEnd()), true, 'existing DSH entries should stay');
  assert.equal((dshText.match(/^\s*serverName: freebuff$/gm) || []).length, 1, 'freebuff must not be duplicated');
  assert.equal((dshText.match(/^\s*serverName: other$/gm) || []).length, 1, 'existing other entry must not be duplicated');
  assert.match(dshText, /^# Harbor-managed MCP servers: start$/m);
  assert.match(dshText, /^# Harbor-managed MCP servers: end$/m);
  assert.match(dshText, /^\s*- id: mcp-filesystem$/m);
  assert.match(dshText, /^\s*serverName: filesystem$/m);
  assert.match(dshText, /^\s*serverName: harbor$/m);
  assert.match(dshText, /^\s*command: "npx"$/m);
  assert.match(dshText, /^\s*- "@modelcontextprotocol\/server-filesystem"$/m);
  assert.match(dshText, /^\s*- "C:\\\\projects"$/m);
  assert.match(dshText, /^\s*"GITHUB_TOKEN": "secret-token"$/m);
  assert.match(dshText, /^\s*cwd: "C:\\\\projects"$/m);
  assert.match(dshText, /^\s*toolLoading: on-demand$/m);

  let piConfig = JSON.parse(fs.readFileSync(piFile, 'utf8'));
  assert.deepEqual(piConfig.mcpServers.freebuff, freebuffPi);
  assert.deepEqual(piConfig.mcpServers.other, otherPi);
  assert.deepEqual(piConfig.mcpServers.filesystem, {
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\projects'],
    env: { GITHUB_TOKEN: 'secret-token', DEBUG: '1' },
    cwd: 'C:\\projects',
    exposure: 'deferred',
    timeout: 900,
  });
  assert.deepEqual(piConfig.mcpServers.harbor.command, process.execPath);
  const piState = JSON.parse(fs.readFileSync(path.join(dataDir, 'mcp-deepai-sync.json'), 'utf8'));
  assert.deepEqual(piState.piManaged.slice().sort(), ['filesystem', 'harbor']);

  const http = servers.addMcpServer({
    name: 'docs',
    type: 'http',
    url: 'https://user:pass@example.com/mcp?token=secret-query',
    headers: { Authorization: 'Bearer secret-header' },
  });
  assert.equal(http.ok, true);
  assert.equal(http.server.kind, 'http');
  assert.equal(http.server.url, 'https://example.com/mcp');
  assert.deepEqual(http.server.headerKeys, ['Authorization']);
  assert.equal(JSON.stringify(http).includes('secret-header'), false, 'header values should not be returned');
  assert.equal(JSON.stringify(http).includes('secret-query'), false, 'URL query values should not be returned');
  assert.equal(http.deepai.ok, true);

  dshText = fs.readFileSync(dshFile, 'utf8');
  assert.match(dshText, /^\s*serverName: docs$/m);
  assert.match(dshText, /^\s*transport: streamable-http$/m);
  assert.match(dshText, /^\s*url: "https:\/\/user:pass@example\.com\/mcp\?token=secret-query"$/m);
  assert.match(dshText, /^\s*"Authorization": "Bearer secret-header"$/m);

  piConfig = JSON.parse(fs.readFileSync(piFile, 'utf8'));
  assert.deepEqual(piConfig.mcpServers.docs, {
    url: 'https://user:pass@example.com/mcp?token=secret-query',
    headers: { Authorization: 'Bearer secret-header' },
    exposure: 'deferred',
    timeout: 900,
  });
  assert.equal(piConfig.mcpServers.freebuff.description, 'Keep this Freebuff entry');

  const saved = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.equal(saved.keep, true, 'other top-level keys should be kept');
  assert.deepEqual(saved.mcpServers.other, { command: 'other-bin', args: ['x'] });
  assert.deepEqual(saved.mcpServers.filesystem, {
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\projects'],
    env: { GITHUB_TOKEN: 'secret-token', DEBUG: '1' },
    cwd: 'C:\\projects',
  });
  assert.deepEqual(saved.mcpServers.docs, {
    type: 'http',
    url: 'https://user:pass@example.com/mcp?token=secret-query',
    headers: { Authorization: 'Bearer secret-header' },
  });

  const list = servers.listMcpServers();
  assert.deepEqual(list.servers.map((server) => server.name), ['harbor', 'freebuff', 'docs', 'filesystem', 'other']);
  const harbor = list.servers.find((server) => server.name === 'harbor');
  assert.equal(harbor.managed, true);
  assert.equal(harbor.removable, false);
  const freebuff = list.servers.find((server) => server.name === 'freebuff');
  assert.equal(freebuff.managed, true);
  assert.equal(freebuff.removable, false);
  const other = list.servers.find((server) => server.name === 'other');
  assert.equal(other.managed, false);
  assert.equal(other.removable, true);

  assert.throws(
    () => servers.addMcpServer({ name: 'filesystem', command: 'npx' }),
    (error) => error.status === 409 && /already exists/.test(error.message),
  );

  const underscored = servers.addMcpServer({ name: 'my_tool', command: 'node' });
  assert.equal(underscored.ok, true);
  assert.throws(
    () => servers.addMcpServer({ name: 'my-tool', command: 'node' }),
    (error) => error.status === 409 && /my_tool already exists/.test(error.message),
  );

  const replaced = servers.addMcpServer({ name: 'my_tool', command: 'node', args: ['new.js'] }, { replace: true });
  assert.equal(replaced.ok, true);
  assert.equal(replaced.replaced, true);
  assert.equal(replaced.server.name, 'my_tool');
  const afterReplace = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.deepEqual(afterReplace.mcpServers.my_tool, { command: 'node', args: ['new.js'] });
});

test('addMcpServer validates names, fields and built-in protection', () => {
  assert.throws(() => servers.addMcpServer(null), /Server details are required/);
  assert.throws(() => servers.addMcpServer({ name: '   ', command: 'npx' }), /Enter an MCP server name/);
  assert.throws(() => servers.addMcpServer({ name: 'harbor', command: 'npx' }), /managed by Harbor/);
  assert.throws(() => servers.addMcpServer({ name: 'Freebuff', command: 'npx' }), /managed by Harbor/);
  assert.throws(() => servers.addMcpServer({ name: 'xqc_swarm', command: 'npx' }), /reserved/);
  assert.throws(() => servers.addMcpServer({ name: 'xqc-swarm', command: 'npx' }), /reserved/);
  assert.throws(() => servers.addMcpServer({ name: 'xqc swarm', command: 'npx' }), /reserved/);
  const spaced = servers.addMcpServer({ name: 'Spaced Tool Name', command: 'node', args: ['server.js'] });
  assert.equal(spaced.server.name, 'Spaced-Tool-Name');
  assert.throws(() => servers.addMcpServer({ name: 'bad/name', command: 'npx' }), /letters, numbers/);
  assert.throws(() => servers.addMcpServer({ name: 'a'.repeat(49), command: 'npx' }), /letters, numbers/);
  assert.throws(() => servers.addMcpServer({ name: 'x' }), /Enter the command/);
  assert.throws(() => servers.addMcpServer({ name: 'x', command: 'npx', args: [1] }), /argument must be text/);
  assert.throws(() => servers.addMcpServer({ name: 'x', command: 'npx', env: { 'BAD KEY': '1' } }), /not valid/);
  assert.throws(() => servers.addMcpServer({ name: 'x', command: 'npx', env: JSON.parse('{"__proto__":"1"}') }), /not valid/);
  assert.throws(() => servers.addMcpServer({ name: 'x', type: 'sse', url: 'https://example.com' }), /local command or an HTTP URL/);
  assert.throws(() => servers.addMcpServer({ name: 'x', type: 'http' }), /Enter the server URL/);
  assert.throws(() => servers.addMcpServer({ name: 'x', type: 'http', url: 'ftp://example.com' }), /starts with http/);
  assert.throws(() => servers.addMcpServer({ name: 'x', type: 'http', url: 'https://example.com/a b' }), /starts with http/);
  assert.throws(
    () => servers.addMcpServer({ name: 'x', type: 'http', url: 'https://example.com', headers: { Authorization: 'Bearer\r\nX: y' } }),
    /control characters/,
  );
  assert.throws(
    () => servers.addMcpServer({ name: 'x', type: 'http', url: 'https://example.com', headers: { 'Bad Header': 'x' } }),
    /not valid/,
  );
});

test('addMcpServer accepts newline strings for arguments and fills defaults', () => {
  const added = servers.addMcpServer({
    name: 'newline-args',
    command: 'npx',
    args: '-y\n\n  server-one  \n',
  });
  assert.equal(added.ok, true);
  assert.deepEqual(added.server.envKeys, []);
  const saved = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.deepEqual(saved.mcpServers['newline-args'], { command: 'npx', args: ['-y', 'server-one'] });
  const dshText = fs.readFileSync(dshFile, 'utf8');
  assert.match(dshText, /^\s*serverName: newline-args$/m);
  assert.match(dshText, /^\s*- "server-one"$/m);
});

test('removeMcpServer deletes custom servers from mcp.json and DeepAI Code, and protects built-ins', () => {
  const removed = servers.removeMcpServer('docs');
  assert.equal(removed.ok, true);
  assert.equal(removed.removed, 'docs');
  assert.equal(removed.servers.some((server) => server.name === 'docs'), false);
  assert.equal(removed.deepai.ok, true);
  assert.equal(removed.deepai.changed, true);
  const saved = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.equal(saved.mcpServers.docs, undefined);
  assert.ok(saved.mcpServers.filesystem);
  let dshText = fs.readFileSync(dshFile, 'utf8');
  assert.doesNotMatch(dshText, /serverName: docs/);
  assert.doesNotMatch(dshText, /id: mcp-docs/);
  let piConfig = JSON.parse(fs.readFileSync(piFile, 'utf8'));
  assert.equal(piConfig.mcpServers.docs, undefined);
  assert.deepEqual(piConfig.mcpServers.freebuff, freebuffPi);
  assert.deepEqual(piConfig.mcpServers.other, otherPi);

  const aliasRemoved = servers.removeMcpServer('MY-TOOL');
  assert.equal(aliasRemoved.removed, 'my_tool');
  const afterAlias = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  assert.equal(afterAlias.mcpServers.my_tool, undefined);
  assert.equal(servers.listMcpServers().servers.some((server) => server.name === 'my_tool'), false);
  piConfig = JSON.parse(fs.readFileSync(piFile, 'utf8'));
  assert.equal(piConfig.mcpServers.my_tool, undefined);
  dshText = fs.readFileSync(dshFile, 'utf8');
  assert.doesNotMatch(dshText, /serverName: my_tool/);
  assert.throws(
    () => servers.removeMcpServer('my-tool'),
    (error) => error.status === 404 && /was not found/.test(error.message),
  );

  assert.throws(() => servers.removeMcpServer('harbor'), /managed by Harbor/);
  assert.throws(() => servers.removeMcpServer('Freebuff'), /managed by Harbor/);
  assert.throws(
    () => servers.removeMcpServer('missing'),
    (error) => error.status === 404 && /was not found/.test(error.message),
  );
  assert.throws(() => servers.removeMcpServer(''), /Enter an MCP server name/);
});

test('DeepAI Code entries are removed cleanly and external entries stay when Harbor removes its last server', () => {
  const ownRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-mcp-deepai-clean-'));
  const ownConfig = path.join(ownRoot, '.agents', 'mcp.json');
  const ownData = path.join(ownRoot, 'data');
  const ownDb = path.join(ownRoot, 'deepai', 'userdata', 'statev2.sqlite');
  const ownDsh = path.join(path.dirname(ownDb), 'deepai', 'dsh', 'cordis.patch.yml');
  const ownPi = path.join(path.dirname(ownDb), 'deepai', 'pi', 'deepai', 'mcp.json');
  const previous = {
    mcp: process.env.HARBOR_AGENTS_MCP,
    data: process.env.HARBOR_DATA_DIR,
    db: process.env.HARBOR_DEEPAI_DB,
  };
  process.env.HARBOR_AGENTS_MCP = ownConfig;
  process.env.HARBOR_DATA_DIR = ownData;
  process.env.HARBOR_DEEPAI_DB = ownDb;
  try {
    seedDeepAiAt(ownDsh, ownPi);
    fs.mkdirSync(path.dirname(ownConfig), { recursive: true });
    fs.writeFileSync(ownConfig, JSON.stringify({ mcpServers: { only_tool: { command: 'node', args: ['tool.js'] } } }, null, 2));
    const synced = servers.syncMcpServersToDeepAi();
    assert.equal(synced.ok, true);
    assert.equal(synced.changed, true);
    assert.deepEqual(synced.targets.dsh.configured, ['only_tool']);
    assert.equal((fs.readFileSync(ownDsh, 'utf8').match(/^\s*serverName: freebuff$/gm) || []).length, 1);
    assert.match(fs.readFileSync(ownDsh, 'utf8'), /serverName: only_tool/);
    assert.equal(JSON.parse(fs.readFileSync(ownPi, 'utf8')).mcpServers.only_tool.exposure, 'deferred');

    const again = servers.syncMcpServersToDeepAi();
    assert.equal(again.ok, true);
    assert.equal(again.changed, false);

    const removed = servers.removeMcpServer('only_tool');
    assert.equal(removed.deepai.ok, true);
    assert.equal(removed.deepai.changed, true);
    assert.equal(fs.readFileSync(ownDsh, 'utf8'), `${dshSeed}`);
    assert.deepEqual(JSON.parse(fs.readFileSync(ownPi, 'utf8')).mcpServers, { freebuff: freebuffPi });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ownData, 'mcp-deepai-sync.json'), 'utf8')), { piManaged: [] });
  } finally {
    process.env.HARBOR_AGENTS_MCP = previous.mcp;
    process.env.HARBOR_DATA_DIR = previous.data;
    process.env.HARBOR_DEEPAI_DB = previous.db;
    fs.rmSync(ownRoot, { recursive: true, force: true });
  }
});

function seedDeepAiAt(dshPath, piPath) {
  fs.mkdirSync(path.dirname(dshPath), { recursive: true });
  fs.mkdirSync(path.dirname(piPath), { recursive: true });
  fs.writeFileSync(dshPath, dshSeed);
  fs.writeFileSync(piPath, `${JSON.stringify({ mcpServers: { freebuff: freebuffPi } }, null, 2)}\n`);
}

test('DeepAI sync shortens long DSH names and reports a broken Pi config without blocking mcp.json', () => {
  const ownRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-mcp-deepai-errors-'));
  const ownConfig = path.join(ownRoot, '.agents', 'mcp.json');
  const ownData = path.join(ownRoot, 'data');
  const ownDb = path.join(ownRoot, 'deepai', 'userdata', 'statev2.sqlite');
  const ownDsh = path.join(path.dirname(ownDb), 'deepai', 'dsh', 'cordis.patch.yml');
  const ownPi = path.join(path.dirname(ownDb), 'deepai', 'pi', 'deepai', 'mcp.json');
  const previous = {
    mcp: process.env.HARBOR_AGENTS_MCP,
    data: process.env.HARBOR_DATA_DIR,
    db: process.env.HARBOR_DEEPAI_DB,
  };
  process.env.HARBOR_AGENTS_MCP = ownConfig;
  process.env.HARBOR_DATA_DIR = ownData;
  process.env.HARBOR_DEEPAI_DB = ownDb;
  try {
    seedDeepAiAt(ownDsh, ownPi);
    fs.writeFileSync(ownPi, '{ not valid json');
    const longName = 'long_server_name_that_exceeds_the_dsh_limit';
    const added = servers.addMcpServer({ name: longName, command: 'node', args: ['server.js'] });
    assert.equal(added.ok, true);
    assert.equal(added.deepai.ok, false);
    assert.match(added.deepai.error, /not valid JSON/);
    assert.equal(added.deepai.targets.dsh.error, '');
    const dshText = fs.readFileSync(ownDsh, 'utf8');
    const match = dshText.match(/^\s*serverName: (long_[A-Za-z0-9_-]+)$/m);
    assert.ok(match);
    assert.equal(match[1].length, 32);
    assert.match(match[1], /^long_server_name_that_exc_[0-9a-f]{6}$/);
    assert.equal(fs.readFileSync(ownPi, 'utf8'), '{ not valid json', 'broken Pi config must not be overwritten');
    const saved = JSON.parse(fs.readFileSync(ownConfig, 'utf8'));
    assert.ok(saved.mcpServers[longName]);
  } finally {
    process.env.HARBOR_AGENTS_MCP = previous.mcp;
    process.env.HARBOR_DATA_DIR = previous.data;
    process.env.HARBOR_DEEPAI_DB = previous.db;
    fs.rmSync(ownRoot, { recursive: true, force: true });
  }
});

test('Pi sync escapes literal template and command prefixes in env and header values', () => {
  const ownRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-mcp-pi-escape-'));
  const ownConfig = path.join(ownRoot, '.agents', 'mcp.json');
  const ownData = path.join(ownRoot, 'data');
  const ownDb = path.join(ownRoot, 'deepai', 'userdata', 'statev2.sqlite');
  const ownDsh = path.join(path.dirname(ownDb), 'deepai', 'dsh', 'cordis.patch.yml');
  const ownPi = path.join(path.dirname(ownDb), 'deepai', 'pi', 'deepai', 'mcp.json');
  const previous = {
    mcp: process.env.HARBOR_AGENTS_MCP,
    data: process.env.HARBOR_DATA_DIR,
    db: process.env.HARBOR_DEEPAI_DB,
  };
  process.env.HARBOR_AGENTS_MCP = ownConfig;
  process.env.HARBOR_DATA_DIR = ownData;
  process.env.HARBOR_DEEPAI_DB = ownDb;
  try {
    seedDeepAiAt(ownDsh, ownPi);
    servers.addMcpServer({
      name: 'literal_env',
      command: 'node',
      env: { TOKEN: '!secret$value${HOME}', OTHER: '$$x' },
    });
    servers.addMcpServer({
      name: 'literal_http',
      type: 'http',
      url: 'https://example.com/mcp',
      headers: { Authorization: '!curl evil', 'X-Template': '${PATH}' },
    });
    const piConfig = JSON.parse(fs.readFileSync(ownPi, 'utf8'));
    assert.equal(piConfig.mcpServers.literal_env.env.TOKEN, '$!secret$$value$${HOME}');
    assert.equal(piConfig.mcpServers.literal_env.env.OTHER, '$$$$x');
    assert.equal(piConfig.mcpServers.literal_http.headers.Authorization, '$!curl evil');
    assert.equal(piConfig.mcpServers.literal_http.headers['X-Template'], '$${PATH}');
    const dshText = fs.readFileSync(ownDsh, 'utf8');
    assert.match(dshText, /^\s*"TOKEN": "!secret\$value\$\{HOME\}"$/m);
    assert.match(dshText, /^\s*"Authorization": "!curl evil"$/m);
  } finally {
    process.env.HARBOR_AGENTS_MCP = previous.mcp;
    process.env.HARBOR_DATA_DIR = previous.data;
    process.env.HARBOR_DEEPAI_DB = previous.db;
    fs.rmSync(ownRoot, { recursive: true, force: true });
  }
});

test('addMcpServers writes a valid batch once and leaves the file unchanged on any error', () => {
  const ownRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-mcp-batch-'));
  const ownConfig = path.join(ownRoot, '.agents', 'mcp.json');
  const previous = {
    mcp: process.env.HARBOR_AGENTS_MCP,
    data: process.env.HARBOR_DATA_DIR,
    db: process.env.HARBOR_DEEPAI_DB,
  };
  process.env.HARBOR_AGENTS_MCP = ownConfig;
  process.env.HARBOR_DATA_DIR = path.join(ownRoot, 'data');
  process.env.HARBOR_DEEPAI_DB = path.join(ownRoot, 'deepai', 'userdata', 'statev2.sqlite');
  try {
    const batch = servers.addMcpServers([
      { name: 'batch-one', command: 'node', args: ['one.js'] },
      { name: 'batch-two', type: 'http', url: 'https://example.com/mcp' },
    ]);
    assert.equal(batch.ok, true);
    assert.deepEqual(batch.results.map((item) => item.server.name), ['batch-one', 'batch-two']);
    const saved = JSON.parse(fs.readFileSync(ownConfig, 'utf8'));
    assert.equal(saved.mcpServers['batch-one'].command, 'node');
    assert.equal(saved.mcpServers['batch-two'].type, 'http');

    const before = fs.readFileSync(ownConfig, 'utf8');
    assert.throws(
      () => servers.addMcpServers([
        { name: 'batch-three', command: 'node' },
        { name: 'batch-four', args: ['missing-command.js'] },
      ]),
      /Enter the command/,
    );
    assert.equal(fs.readFileSync(ownConfig, 'utf8'), before);
    assert.throws(
      () => servers.addMcpServers([
        { name: 'batch-five', command: 'node' },
        { name: 'batch_five', command: 'node' },
      ]),
      /Duplicate MCP server name/,
    );
    assert.equal(fs.readFileSync(ownConfig, 'utf8'), before);
  } finally {
    process.env.HARBOR_AGENTS_MCP = previous.mcp;
    process.env.HARBOR_DATA_DIR = previous.data;
    process.env.HARBOR_DEEPAI_DB = previous.db;
    fs.rmSync(ownRoot, { recursive: true, force: true });
  }
});

test('invalid mcp.json is reported and never overwritten', () => {
  const badFile = path.join(tempRoot, 'bad-mcp.json');
  fs.writeFileSync(badFile, '{ not valid json');
  process.env.HARBOR_AGENTS_MCP = badFile;
  try {
    assert.throws(() => servers.listMcpServers(), /not valid JSON/);
    assert.throws(() => servers.addMcpServer({ name: 'x', command: 'npx' }), /not valid JSON/);
    assert.throws(() => servers.removeMcpServer('x'), /not valid JSON/);
    assert.equal(fs.readFileSync(badFile, 'utf8'), '{ not valid json');

    fs.writeFileSync(badFile, JSON.stringify({ mcpServers: [] }));
    assert.throws(() => servers.listMcpServers(), /mcpServers must be a JSON object/);
  } finally {
    process.env.HARBOR_AGENTS_MCP = configFile;
  }
});

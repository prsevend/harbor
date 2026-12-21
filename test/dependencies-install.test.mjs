import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-dependencies-'));
const fakeHome = path.join(tempRoot, 'home');
fs.mkdirSync(fakeHome, { recursive: true });

const npmMock = path.join(tempRoot, 'npm-mock.mjs');
fs.writeFileSync(npmMock, [
  "import fs from 'node:fs';",
  "import path from 'node:path';",
  "const args = process.argv.slice(2);",
  "if (process.env.HARBOR_TEST_CALLS) fs.appendFileSync(process.env.HARBOR_TEST_CALLS, JSON.stringify(args) + '\\n');",
  "function writeFile(file, data) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); }",
  "if (args[0] === 'root') { console.log(''); process.exit(0); }",
  "const spec = args[args.length - 1] || '';",
  "const prefixIndex = args.indexOf('--prefix');",
  "if (prefixIndex >= 0) {",
  "  const root = path.join(args[prefixIndex + 1], 'node_modules', 'freebuff-mcp');",
  "  writeFile(path.join(root, 'dist', 'src', 'cli.js'), 'console.log(\"mcp\");\\n');",
  "  writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'freebuff-mcp', version: '8.8.8' }));",
  "  process.exit(0);",
  "}",
  "if (spec.startsWith('freebuff-mcp')) {",
  "  if (process.env.HARBOR_TEST_FAIL === 'mcp') { console.error('mcp install denied'); process.exit(1); }",
  "  writeFile(process.env.HARBOR_FREEBUFF_BRIDGE, 'console.log(\"mcp\");\\n');",
  "  writeFile(process.env.HARBOR_FREEBUFF_PACKAGE, JSON.stringify({ name: 'freebuff-mcp', version: '9.9.9' }));",
  "  process.exit(0);",
  "}",
  "if (spec.startsWith('freebuff@')) {",
  "  if (process.env.HARBOR_TEST_FAIL === 'cli') { console.error('freebuff install denied'); process.exit(1); }",
  "  writeFile(process.env.HARBOR_FREEBUFF_CLI, '#!/bin/sh\\n');",
  "  process.exit(0);",
  "}",
  "console.error('unexpected npm args: ' + args.join(' '));",
  "process.exit(1);",
].join('\n'));

const managedKeys = [
  'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HARBOR_DATA_DIR',
  'HARBOR_SKILL_DIR', 'HARBOR_AGENTS_MCP', 'HARBOR_FREEBUFF_CLI', 'HARBOR_FREEBUFF_BRIDGE',
  'HARBOR_FREEBUFF_PACKAGE', 'HARBOR_DEEPAI_APP', 'HARBOR_FREEBUFF_DESKTOP_APP', 'HARBOR_TEST_CALLS', 'HARBOR_TEST_FAIL',
  'HARBOR_MCP_NPM_CLI', 'HARBOR_MCP_AUTO_INSTALL', 'HARBOR_DEPS_AUTO_INSTALL',
  'HARBOR_DEEPAI_DB', 'npm_config_prefix', 'NPM_CONFIG_PREFIX',
];
const saved = {};
for (const key of managedKeys) saved[key] = process.env[key];

function resetEnv(name) {
  const dir = path.join(tempRoot, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const key of managedKeys) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  const home = path.join(dir, 'home');
  fs.mkdirSync(path.join(home, '.agents'), { recursive: true });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.APPDATA = path.join(home, 'AppData', 'Roaming');
  process.env.LOCALAPPDATA = path.join(home, 'AppData', 'Local');
  delete process.env.npm_config_prefix;
  delete process.env.NPM_CONFIG_PREFIX;
  process.env.HARBOR_DATA_DIR = path.join(dir, 'data');
  process.env.HARBOR_TEST_CALLS = path.join(dir, 'npm-calls.jsonl');
  process.env.HARBOR_MCP_NPM_CLI = npmMock;
  process.env.HARBOR_FREEBUFF_CLI = path.join(dir, 'bin', 'freebuff.exe');
  process.env.HARBOR_FREEBUFF_BRIDGE = path.join(dir, 'global', 'node_modules', 'freebuff-mcp', 'dist', 'src', 'cli.js');
  process.env.HARBOR_FREEBUFF_PACKAGE = path.join(dir, 'global', 'node_modules', 'freebuff-mcp', 'package.json');
  process.env.HARBOR_DEEPAI_APP = path.join(dir, 'Programs', 'deepai-code-desktop', 'DeepAI Code.exe');
  process.env.HARBOR_FREEBUFF_DESKTOP_APP = path.join(dir, 'Programs', '@codebufffreebuff-desktop', 'Freebuff.exe');
  return { dir, home };
}

function npmCalls(dir) {
  const file = path.join(dir, 'npm-calls.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

function mockDeepai(appPath, calls) {
  return {
    platform: 'win32',
    arch: 'x64',
    waitMs: 200,
    download: async (url, dest) => {
      calls.push({ type: 'download', url });
      fs.writeFileSync(dest, 'fake installer');
    },
    runInstaller: async (file, args) => {
      calls.push({ type: 'run', file, args });
      fs.mkdirSync(path.dirname(appPath), { recursive: true });
      fs.writeFileSync(appPath, 'fake app');
      return { code: 0, stdout: '', stderr: '' };
    },
  };
}

function mockFreebuffDesktop(appPath, calls) {
  return {
    platform: 'win32',
    arch: 'x64',
    waitMs: 200,
    download: async (url, dest) => {
      calls.push({ type: 'download', url });
      fs.writeFileSync(dest, 'fake installer');
    },
    runInstaller: async (file, args) => {
      calls.push({ type: 'run', file, args });
      fs.mkdirSync(path.dirname(appPath), { recursive: true });
      fs.writeFileSync(appPath, 'fake app');
      return { code: 0, stdout: '', stderr: '' };
    },
  };
}

after(() => {
  for (const key of managedKeys) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

const deps = await import('../dependencies.mjs');
const paths = await import('../paths.mjs');

test('ensureHarborSkill renames the legacy skill, keeps state, and updates MCP config and docs', async () => {
  const { home, dir } = resetEnv('rename');
  const legacy = path.join(home, '.agents', 'skills', 'xqc-swarm');
  fs.mkdirSync(path.join(legacy, '.state'), { recursive: true });
  fs.writeFileSync(path.join(legacy, '.state', 'deepai-auth.json'), JSON.stringify({ token: 'test-state-token' }));
  fs.writeFileSync(path.join(legacy, 'SKILL.md'), 'legacy xqc-swarm skill\n');
  const agentsFile = path.join(home, '.agents', 'AGENTS.md');
  fs.writeFileSync(agentsFile, 'Run node ~/.agents/skills/xqc-swarm/scripts/deepai-swarm.mjs and XQC-SWARM.\n');
  const freebuffSkill = path.join(home, '.agents', 'skills', 'freebuff', 'SKILL.md');
  fs.mkdirSync(path.dirname(freebuffSkill), { recursive: true });
  fs.writeFileSync(freebuffSkill, 'Fallback: node C:/Users/me/.agents/skills/xqc-swarm/scripts/freebuff-contact.mjs\n');
  const generatedAgents = path.join(home, '.deepai-code', 'userdata', 'deepai', 'opencode', 'AGENTS.md');
  fs.mkdirSync(path.dirname(generatedAgents), { recursive: true });
  fs.writeFileSync(generatedAgents, 'Use C:/Users/me/.agents/skills/xqc-swarm/scripts/deepai-swarm.mjs\nXQC Swarm agents\n');
  const generatedCache = path.join(home, '.deepai-code', 'caches', 'deepai.json');
  fs.mkdirSync(path.dirname(generatedCache), { recursive: true });
  fs.writeFileSync(generatedCache, JSON.stringify({ helper: 'C:/Users/me/.agents/skills/xqc-swarm/scripts/deepai-swarm.mjs', token: 'keep-this-value' }));
  const mcpFile = path.join(home, '.agents', 'mcp.json');
  fs.writeFileSync(mcpFile, JSON.stringify({
    mcpServers: {
      other: { command: 'other-bin', args: ['x'] },
      'xqc-swarm': { command: 'old-node', args: ['old-swarm-mcp.mjs'] },
    },
  }, null, 2));
  fs.mkdirSync(path.dirname(process.env.HARBOR_FREEBUFF_CLI), { recursive: true });
  fs.writeFileSync(process.env.HARBOR_FREEBUFF_CLI, '#!/bin/sh\n');
  fs.mkdirSync(path.dirname(process.env.HARBOR_FREEBUFF_BRIDGE), { recursive: true });
  fs.writeFileSync(process.env.HARBOR_FREEBUFF_BRIDGE, 'console.log("mcp");\n');
  fs.mkdirSync(path.dirname(process.env.HARBOR_FREEBUFF_PACKAGE), { recursive: true });
  fs.writeFileSync(process.env.HARBOR_FREEBUFF_PACKAGE, JSON.stringify({ name: 'freebuff-mcp', version: '1.2.3' }));

  const before = deps.harborSkillStatus();
  assert.equal(before.installed, false);
  assert.equal(before.legacyPresent, true);

  const result = await deps.ensureHarborSkill();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.migrated, true);
  assert.equal(result.changed, true);
  assert.equal(result.installed, true);
  assert.equal(result.generatedUpdated, 2);
  const generatedText = fs.readFileSync(generatedAgents, 'utf8');
  assert.match(generatedText, /skills\/harbor\/scripts\/deepai-swarm\.mjs/);
  assert.match(generatedText, /Harbor agents/);
  assert.doesNotMatch(generatedText, /xqc/i);
  const generatedCacheText = fs.readFileSync(generatedCache, 'utf8');
  assert.match(generatedCacheText, /skills\/harbor\/scripts\/deepai-swarm\.mjs/);
  assert.match(generatedCacheText, /keep-this-value/);
  assert.doesNotMatch(generatedCacheText, /xqc/i);
  const target = paths.harborSkillDir();
  assert.equal(fs.existsSync(legacy), false, 'legacy xqc-swarm folder should be renamed');
  assert.equal(fs.readFileSync(path.join(target, '.state', 'deepai-auth.json'), 'utf8'), JSON.stringify({ token: 'test-state-token' }));
  const skillText = fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8');
  assert.match(skillText, /^---\r?\nname: harbor\r?\n/);
  assert.doesNotMatch(skillText, /xqc-swarm/i);
  for (const file of ['scripts/deepai-swarm.mjs', 'scripts/freebuff-contact.mjs', 'scripts/swarm-mcp.mjs', 'FREEBUFF-CONTACT.md']) {
    assert.equal(fs.existsSync(path.join(target, file)), true, `${file} should be installed`);
  }
  const agentsText = fs.readFileSync(agentsFile, 'utf8');
  assert.doesNotMatch(agentsText, /xqc-swarm/i);
  assert.match(agentsText, /skills\/harbor\/scripts\/deepai-swarm\.mjs/);
  assert.match(agentsText, /HARBOR/);
  const freebuffText = fs.readFileSync(freebuffSkill, 'utf8');
  assert.doesNotMatch(freebuffText, /xqc-swarm/i);
  assert.match(freebuffText, /skills\/harbor\/scripts\/freebuff-contact\.mjs/);

  const config = JSON.parse(fs.readFileSync(mcpFile, 'utf8'));
  assert.equal(config.mcpServers['xqc-swarm'], undefined);
  assert.deepEqual(config.mcpServers.other, { command: 'other-bin', args: ['x'] });
  assert.deepEqual(config.mcpServers.harbor, {
    command: process.execPath,
    args: [path.join(target, 'scripts', 'swarm-mcp.mjs')],
    env: { HARBOR_ROOT: paths.harborRootDir(), HARBOR_DATA_DIR: process.env.HARBOR_DATA_DIR },
  });
  assert.equal(config.mcpServers.freebuff.args[0], process.env.HARBOR_FREEBUFF_BRIDGE);
  assert.equal(config.mcpServers.freebuff.env.FREEBUFF_MCP_CLI_MODE, 'pty');
  assert.equal(config.mcpServers.freebuff.env.FREEBUFF_CLI_PATH, process.env.HARBOR_FREEBUFF_CLI);
  assert.equal(npmCalls(dir).length, 0, 'skill install should not run npm');

  const status = deps.harborSkillStatus();
  assert.equal(status.installed, true);
  assert.equal(status.mcpRegistered, true);
  assert.equal(status.legacyPresent, false);
  assert.equal(status.upToDate, true);

  const second = await deps.ensureHarborSkill();
  assert.equal(second.ok, true);
  assert.equal(second.changed, false);
  assert.equal(second.alreadyInstalled, true);
});

test('autoEnsureHarborDependencies refreshes outdated skill files and the harbor MCP env', async () => {
  const { home } = resetEnv('outdated-skill');
  process.env.HARBOR_DEPS_AUTO_INSTALL = '1';
  process.env.HARBOR_MCP_AUTO_INSTALL = '0';
  for (const [file, data] of [
    [process.env.HARBOR_FREEBUFF_CLI, '#!/bin/sh\n'],
    [process.env.HARBOR_FREEBUFF_BRIDGE, 'console.log("mcp");\n'],
    [process.env.HARBOR_FREEBUFF_PACKAGE, JSON.stringify({ name: 'freebuff-mcp', version: '1.2.3' })],
    [process.env.HARBOR_DEEPAI_APP, 'app'],
    [process.env.HARBOR_FREEBUFF_DESKTOP_APP, 'app'],
  ]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  }
  const first = await deps.ensureHarborSkill();
  assert.equal(first.ok, true, JSON.stringify(first));
  const target = paths.harborSkillDir();
  const skillFile = path.join(target, 'SKILL.md');
  fs.writeFileSync(skillFile, 'old skill\n');
  const mcpFile = path.join(home, '.agents', 'mcp.json');
  const config = JSON.parse(fs.readFileSync(mcpFile, 'utf8'));
  delete config.mcpServers.harbor.env;
  fs.writeFileSync(mcpFile, `${JSON.stringify(config, null, 2)}\n`);

  const before = deps.harborSkillStatus();
  assert.equal(before.installed, true);
  assert.equal(before.upToDate, false);
  assert.deepEqual(before.outdated, ['SKILL.md']);

  const result = await deps.autoEnsureHarborDependencies();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.changed, true);
  assert.equal(result.components.skill.filesChanged, true);
  assert.equal(result.components.skill.mcpUpdated, true);
  assert.equal(fs.readFileSync(skillFile, 'utf8'), fs.readFileSync(path.join(paths.harborSkillSourceDir(), 'SKILL.md'), 'utf8'));
  assert.equal(deps.harborSkillStatus().upToDate, true);
  const updated = JSON.parse(fs.readFileSync(mcpFile, 'utf8'));
  assert.deepEqual(updated.mcpServers.harbor.env, {
    HARBOR_ROOT: paths.harborRootDir(),
    HARBOR_DATA_DIR: process.env.HARBOR_DATA_DIR,
  });
});

test('installHarborDependencies installs Freebuff CLI, MCP bridge, Freebuff Desktop, DeepAI Code, and the Harbor skill', async () => {
  const { home, dir } = resetEnv('full-install');
  const deepaiCalls = [];
  const desktopCalls = [];
  const before = deps.harborDependencyStatus();
  assert.equal(before.ready, false);
  assert.equal(before.skill.installed, false);
  assert.equal(before.freebuff.cliInstalled, false);
  assert.equal(before.freebuff.desktopInstalled, false);
  assert.equal(before.freebuff.mcpInstalled, false);
  assert.equal(before.deepai.installed, false);

  const result = await deps.installHarborDependencies({
    deepai: mockDeepai(process.env.HARBOR_DEEPAI_APP, deepaiCalls),
    desktop: mockFreebuffDesktop(process.env.HARBOR_FREEBUFF_DESKTOP_APP, desktopCalls),
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.ready, true);
  assert.equal(result.changed, true);
  assert.equal(result.message, 'Installed Harbor skill, Freebuff CLI, Freebuff MCP bridge, Freebuff Desktop, and DeepAI Code.');
  assert.equal(result.components.freebuffCli.installed, true);
  assert.equal(result.components.freebuffMcp.installed, true);
  assert.equal(result.components.freebuffDesktop.installed, true);
  assert.equal(result.components.deepai.installed, true);
  assert.equal(result.components.skill.installed, true);
  assert.equal(result.components.skill.changed, true);
  assert.deepEqual(npmCalls(dir), [
    ['install', '--global', 'freebuff@latest'],
    ['install', '--global', 'freebuff-mcp@latest'],
  ]);
  assert.equal(desktopCalls.length, 2);
  assert.equal(desktopCalls[0].type, 'download');
  assert.equal(desktopCalls[0].url, 'https://freebuff.com/api/desktop/download/windows');
  assert.deepEqual(desktopCalls[1].args, ['/S']);
  assert.equal(deepaiCalls.length, 2);
  assert.equal(deepaiCalls[0].type, 'download');
  assert.equal(deepaiCalls[0].url, 'https://deepai.org/download/deepai-code/windows-x64');
  assert.deepEqual(deepaiCalls[1].args, ['/S']);
  assert.equal(fs.existsSync(process.env.HARBOR_FREEBUFF_CLI), true);
  assert.equal(fs.existsSync(process.env.HARBOR_FREEBUFF_DESKTOP_APP), true);
  assert.equal(fs.existsSync(process.env.HARBOR_DEEPAI_APP), true);
  assert.equal(fs.existsSync(path.join(home, '.agents', 'skills', 'harbor', 'SKILL.md')), true);
  const config = JSON.parse(fs.readFileSync(path.join(home, '.agents', 'mcp.json'), 'utf8'));
  assert.ok(config.mcpServers.harbor);
  assert.ok(config.mcpServers.freebuff);
  assert.equal(config.mcpServers.freebuff.env.FREEBUFF_CLI_PATH, process.env.HARBOR_FREEBUFF_CLI);

  const second = await deps.installHarborDependencies({
    deepai: mockDeepai(process.env.HARBOR_DEEPAI_APP, deepaiCalls),
    desktop: mockFreebuffDesktop(process.env.HARBOR_FREEBUFF_DESKTOP_APP, desktopCalls),
  });
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.equal(second.changed, false);
  assert.equal(second.alreadyInstalled, true);
  assert.equal(second.message, 'All dependencies are already installed.');
  assert.equal(npmCalls(dir).length, 2, 'second run should not call npm');
  assert.equal(desktopCalls.length, 2, 'second run should not download Freebuff Desktop');
  assert.equal(deepaiCalls.length, 2, 'second run should not download DeepAI Code');
});

test('installDeepAiCode handles an existing app, Linux AppImage install, and download errors', async () => {
  const { dir } = resetEnv('deepai-cases');
  const existing = path.join(dir, 'existing', 'DeepAI Code.exe');
  fs.mkdirSync(path.dirname(existing), { recursive: true });
  fs.writeFileSync(existing, 'app');
  let downloads = 0;
  const skipped = await deps.installDeepAiCode({
    platform: 'win32',
    appPath: existing,
    download: async () => { downloads += 1; },
    runInstaller: async () => ({ code: 0 }),
  });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.alreadyInstalled, true);
  assert.equal(downloads, 0);

  const linuxPath = path.join(dir, 'local-bin', 'deepai-code');
  let linuxUrl = '';
  const linux = await deps.installDeepAiCode({
    platform: 'linux',
    arch: 'x64',
    appPath: linuxPath,
    download: async (url, dest) => {
      linuxUrl = url;
      fs.writeFileSync(dest, 'fake appimage');
    },
  });
  assert.equal(linux.ok, true, JSON.stringify(linux));
  assert.equal(linux.installed, true);
  assert.equal(linux.url, 'https://deepai.org/download/deepai-code/linux-x64');
  assert.equal(linuxUrl, 'https://deepai.org/download/deepai-code/linux-x64');
  assert.equal(fs.readFileSync(linuxPath, 'utf8'), 'fake appimage');

  const failed = await deps.installDeepAiCode({
    platform: 'win32',
    arch: 'x64',
    appPath: path.join(dir, 'missing-app', 'DeepAI Code.exe'),
    download: async () => { throw new Error('network offline'); },
  });
  assert.equal(failed.ok, false);
  assert.match(failed.error, /DeepAI Code install failed: network offline/);

  const arm = deps.deepAiDownloadUrl('win32', 'arm64');
  assert.equal(arm, 'https://deepai.org/download/deepai-code/windows-arm64');

  const local = path.join(dir, 'LocalAppData');
  const candidates = deps.deepAiAppCandidates('win32', { LOCALAPPDATA: local, HARBOR_DEEPAI_APP: '' });
  assert.deepEqual(candidates, [path.join(local, 'Programs', 'deepai-code-desktop', 'DeepAI Code.exe')]);
});

test('installFreebuffDesktop handles an existing app, Linux AppImage install, and download errors', async () => {
  const { dir } = resetEnv('freebuff-desktop-cases');
  const existing = path.join(dir, 'existing', 'Freebuff.exe');
  fs.mkdirSync(path.dirname(existing), { recursive: true });
  fs.writeFileSync(existing, 'app');
  let downloads = 0;
  const skipped = await deps.installFreebuffDesktop({
    platform: 'win32',
    appPath: existing,
    download: async () => { downloads += 1; },
    runInstaller: async () => ({ code: 0 }),
  });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.alreadyInstalled, true);
  assert.equal(downloads, 0);

  const linuxPath = path.join(dir, 'local-bin', 'freebuff-desktop');
  let linuxUrl = '';
  const linux = await deps.installFreebuffDesktop({
    platform: 'linux',
    arch: 'x64',
    appPath: linuxPath,
    download: async (url, dest) => {
      linuxUrl = url;
      fs.writeFileSync(dest, 'fake appimage');
    },
  });
  assert.equal(linux.ok, true, JSON.stringify(linux));
  assert.equal(linux.installed, true);
  assert.equal(linux.url, 'https://freebuff.com/api/desktop/download/linux');
  assert.equal(linuxUrl, 'https://freebuff.com/api/desktop/download/linux');
  assert.equal(fs.readFileSync(linuxPath, 'utf8'), 'fake appimage');

  const failed = await deps.installFreebuffDesktop({
    platform: 'win32',
    arch: 'x64',
    appPath: path.join(dir, 'missing-app', 'Freebuff.exe'),
    download: async () => { throw new Error('network offline'); },
  });
  assert.equal(failed.ok, false);
  assert.match(failed.error, /Freebuff Desktop install failed: network offline/);

  const arm = deps.freebuffDesktopDownloadUrl('win32', 'arm64');
  assert.equal(arm, 'https://freebuff.com/api/desktop/download/windows-arm64');

  const local = path.join(dir, 'LocalAppData');
  const candidates = deps.freebuffDesktopCandidates('win32', { LOCALAPPDATA: local, HARBOR_FREEBUFF_DESKTOP_APP: '' });
  assert.equal(candidates[0], path.join(local, 'Programs', '@codebufffreebuff-desktop', 'Freebuff.exe'));
});

test('ensureHarborSkill forwards custom MCP and DeepAI paths to the harbor MCP server', async () => {
  const { home, dir } = resetEnv('custom-env-paths');
  const customMcp = path.join(dir, 'custom', 'mcp.json');
  const customDeepaiDb = path.join(dir, 'custom-deepai', 'userdata', 'statev2.sqlite');
  process.env.HARBOR_AGENTS_MCP = customMcp;
  process.env.HARBOR_DEEPAI_DB = customDeepaiDb;
  const customDsh = path.join(path.dirname(customDeepaiDb), 'deepai', 'dsh', 'cordis.patch.yml');
  const customPi = path.join(path.dirname(customDeepaiDb), 'deepai', 'pi', 'deepai', 'mcp.json');
  fs.mkdirSync(path.dirname(customDsh), { recursive: true });
  fs.mkdirSync(path.dirname(customPi), { recursive: true });
  fs.writeFileSync(customDsh, '# custom DSH\n');
  fs.writeFileSync(customPi, `${JSON.stringify({ mcpServers: {} }, null, 2)}\n`);

  const result = await deps.ensureHarborSkill();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.mcpUpdated, true);
  const config = JSON.parse(fs.readFileSync(customMcp, 'utf8'));
  assert.deepEqual(config.mcpServers.harbor.env, {
    HARBOR_ROOT: paths.harborRootDir(),
    HARBOR_DATA_DIR: process.env.HARBOR_DATA_DIR,
    HARBOR_AGENTS_MCP: customMcp,
    HARBOR_DEEPAI_DB: customDeepaiDb,
  });
  assert.equal(fs.existsSync(path.join(home, '.agents', 'mcp.json')), false, 'default mcp.json must not be written');
  assert.match(fs.readFileSync(customDsh, 'utf8'), /^\s*serverName: harbor$/m);
  const piConfig = JSON.parse(fs.readFileSync(customPi, 'utf8'));
  assert.equal(piConfig.mcpServers.harbor.env.HARBOR_AGENTS_MCP, customMcp);
  assert.equal(piConfig.mcpServers.harbor.env.HARBOR_DEEPAI_DB, customDeepaiDb);
});

test('ensureHarborSkill reports invalid mcp.json as a failure', async () => {
  const { home, dir } = resetEnv('bad-mcp');
  fs.mkdirSync(path.dirname(process.env.HARBOR_FREEBUFF_CLI), { recursive: true });
  fs.writeFileSync(process.env.HARBOR_FREEBUFF_CLI, '#!/bin/sh\n');
  fs.mkdirSync(path.dirname(process.env.HARBOR_FREEBUFF_BRIDGE), { recursive: true });
  fs.writeFileSync(process.env.HARBOR_FREEBUFF_BRIDGE, 'console.log("mcp");\n');
  const mcpFile = path.join(home, '.agents', 'mcp.json');
  fs.writeFileSync(mcpFile, '{ not valid json');
  const result = await deps.ensureHarborSkill();
  assert.equal(result.ok, false);
  assert.equal(result.installed, true);
  assert.equal(result.mcpUpdated, false);
  assert.match(result.error, /MCP server was not registered: mcp\.json is not valid JSON\./);
  assert.equal(fs.readFileSync(mcpFile, 'utf8'), '{ not valid json');
  const status = deps.harborSkillStatus();
  assert.equal(status.installed, true);
  assert.equal(status.mcpRegistered, false);
  assert.match(status.mcpError, /not valid JSON/);
});

test('ensureHarborSkill syncs its MCP servers into DeepAI Code configs and keeps external entries', async () => {
  const { home } = resetEnv('deepai-mcp-sync');
  fs.mkdirSync(path.dirname(process.env.HARBOR_FREEBUFF_CLI), { recursive: true });
  fs.writeFileSync(process.env.HARBOR_FREEBUFF_CLI, '#!/bin/sh\n');
  fs.mkdirSync(path.dirname(process.env.HARBOR_FREEBUFF_BRIDGE), { recursive: true });
  fs.writeFileSync(process.env.HARBOR_FREEBUFF_BRIDGE, 'console.log("mcp");\n');
  fs.mkdirSync(path.dirname(process.env.HARBOR_FREEBUFF_PACKAGE), { recursive: true });
  fs.writeFileSync(process.env.HARBOR_FREEBUFF_PACKAGE, JSON.stringify({ name: 'freebuff-mcp', version: '1.2.3' }));
  const mcpFile = path.join(home, '.agents', 'mcp.json');
  fs.writeFileSync(mcpFile, JSON.stringify({ mcpServers: { other: { command: 'other-bin', args: ['x'] } } }, null, 2));
  const userData = path.join(home, '.deepai-code', 'userdata');
  const dshFile = path.join(userData, 'deepai', 'dsh', 'cordis.patch.yml');
  const piFile = path.join(userData, 'deepai', 'pi', 'deepai', 'mcp.json');
  fs.mkdirSync(path.dirname(dshFile), { recursive: true });
  fs.mkdirSync(path.dirname(piFile), { recursive: true });
  const externalFreebuff = { command: 'external-freebuff', args: ['serve'], description: 'Keep me', exposure: 'deferred', timeout: 900 };
  fs.writeFileSync(piFile, `${JSON.stringify({ mcpServers: { freebuff: externalFreebuff } }, null, 2)}\n`);
  fs.writeFileSync(dshFile, `- insert:\n    - id: mcp-freebuff\n      name: '@deepseek-ai/dsh-mcp-client'\n      config:\n        serverName: freebuff\n        transport: stdio\n        command: "external-freebuff"\n`);

  const result = await deps.ensureHarborSkill();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.deepaiMcpUpdated, true);
  const dshText = fs.readFileSync(dshFile, 'utf8');
  for (const name of ['freebuff', 'harbor', 'other']) {
    assert.match(dshText, new RegExp(`^\\s*serverName: ${name}$`, 'm'));
  }
  assert.equal((dshText.match(/^\s*serverName: freebuff$/gm) || []).length, 1, 'external freebuff entry should stay single');
  const piConfig = JSON.parse(fs.readFileSync(piFile, 'utf8'));
  assert.deepEqual(piConfig.mcpServers.freebuff, externalFreebuff);
  assert.equal(piConfig.mcpServers.other.command, 'other-bin');
  assert.match(piConfig.mcpServers.harbor.command, /node/i);
  assert.equal(piConfig.mcpServers.harbor.exposure, 'deferred');
});

test('Freebuff CLI install reports npm failures and auto install can be disabled', async () => {
  const { dir } = resetEnv('failures');
  const customCli = path.join(dir, 'custom-bin', 'freebuff');
  const installed = await deps.installFreebuffCli({
    cliPath: customCli,
    runNpm: async () => {
      fs.mkdirSync(path.dirname(customCli), { recursive: true });
      fs.writeFileSync(customCli, '#!/bin/sh\n');
      return { code: 0, stdout: '', stderr: '' };
    },
  });
  assert.equal(installed.ok, true, JSON.stringify(installed));
  assert.equal(installed.installed, true);
  assert.equal(installed.cli, customCli);

  const failed = await deps.installFreebuffCli({
    cliPath: path.join(dir, 'missing-freebuff'),
    runNpm: async () => ({ code: 1, stdout: '', stderr: 'npm permission denied' }),
  });
  assert.equal(failed.ok, false);
  assert.match(failed.error, /Freebuff CLI install failed: npm permission denied/);

  process.env.HARBOR_DEPS_AUTO_INSTALL = '0';
  process.env.HARBOR_MCP_AUTO_INSTALL = '0';
  assert.equal(deps.harborDepsAutoInstallEnabled(), false);
  const auto = await deps.autoEnsureHarborDependencies();
  assert.equal(auto.skipped, true);
  assert.equal(auto.skippedDependencies, true);
  assert.equal(auto.auto, true);
  assert.equal(npmCalls(dir).length, 0);
});

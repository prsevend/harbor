import fs from 'node:fs';
import path from 'node:path';
import { agentsSkillsDir } from './paths.mjs';

const MAX_SKILLS = 200;
const MAX_SKILL_FILE_BYTES = 256 * 1024;
const MAX_DESCRIPTION_LENGTH = 500;

function collapse(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function yamlScalar(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (value.length >= 2 && value[0] === '"' && value[value.length - 1] === '"') {
    try {
      return String(JSON.parse(value));
    } catch {
      return value.slice(1, -1).replace(/\\"/g, '"');
    }
  }
  if (value.length >= 2 && value[0] === "'" && value[value.length - 1] === "'") {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value.replace(/\s+#.*$/, '').trim();
}

function parseSkillText(text) {
  const normalized = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  let start = 0;
  while (start < lines.length && !lines[start].trim()) start += 1;
  if (start >= lines.length || lines[start].trim() !== '---') return { fields: {}, body: normalized };
  let end = -1;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (lines[index].trim() === '---') {
      end = index;
      break;
    }
  }
  if (end < 0) return { fields: {}, body: normalized };
  const fields = {};
  for (let index = start + 1; index < end; index += 1) {
    const match = /^([A-Za-z0-9_-]+):(.*)$/.exec(lines[index]);
    if (!match) continue;
    const key = match[1];
    const rest = match[2].trim();
    if (/^[|>][+-]?$/.test(rest)) {
      const block = [];
      let next = index + 1;
      while (next < end) {
        const line = lines[next];
        if (!line.trim()) {
          block.push('');
          next += 1;
          continue;
        }
        if (!/^[ \t]/.test(line)) break;
        block.push(line);
        next += 1;
      }
      const indents = block
        .filter((line) => line.trim())
        .map((line) => (line.match(/^[ \t]*/) || [''])[0].length);
      const indent = indents.length ? Math.min(...indents) : 0;
      const stripped = block.map((line) => (line.trim() ? line.slice(indent) : ''));
      const value = rest[0] === '|' ? stripped.join('\n') : stripped.join(' ').replace(/\s+/g, ' ');
      fields[key] = value.trim();
      index = next - 1;
    } else {
      fields[key] = yamlScalar(rest);
    }
  }
  return { fields, body: lines.slice(end + 1).join('\n') };
}

function bodyDescription(body) {
  const lines = String(body || '').split('\n');
  const parts = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (parts.length) break;
      continue;
    }
    if (line.startsWith('#') || line.startsWith('```') || line === '---') {
      if (parts.length) break;
      continue;
    }
    if (/^!\[/.test(line)) continue;
    parts.push(line.replace(/^[-*+]\s+/, ''));
  }
  return collapse(parts.join(' '));
}

function readSkill(file, fallbackName) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return null;
  }
  if (!stat.isFile() || stat.size > MAX_SKILL_FILE_BYTES) return null;
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const parsed = parseSkillText(text);
  const name = collapse(parsed.fields.name).slice(0, 120) || fallbackName;
  let description = collapse(parsed.fields.description);
  if (!description) description = bodyDescription(parsed.body);
  return {
    id: fallbackName,
    name,
    description: collapse(description).slice(0, MAX_DESCRIPTION_LENGTH),
  };
}

export function listInstalledSkills() {
  const dir = agentsSkillsDir();
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: true, dir, skills: [] };
    throw error;
  }
  const skills = [];
  for (const entry of entries) {
    if (!entry || !entry.isDirectory() || entry.name.startsWith('.')) continue;
    if (skills.length >= MAX_SKILLS) break;
    const skill = readSkill(path.join(dir, entry.name, 'SKILL.md'), entry.name);
    if (skill) skills.push(skill);
  }
  skills.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.id.localeCompare(b.id));
  return { ok: true, dir, skills };
}

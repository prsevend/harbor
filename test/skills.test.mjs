import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-skills-'));
const skillsDir = path.join(tempRoot, 'skills');
const saved = process.env.HARBOR_SKILLS_DIR;
process.env.HARBOR_SKILLS_DIR = skillsDir;

after(() => {
  if (saved === undefined) delete process.env.HARBOR_SKILLS_DIR;
  else process.env.HARBOR_SKILLS_DIR = saved;
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

const { listInstalledSkills } = await import('../skills.mjs');

function writeSkill(dirName, text) {
  const dir = path.join(skillsDir, dirName);
  fs.mkdirSync(dir, { recursive: true });
  if (typeof text === 'string') fs.writeFileSync(path.join(dir, 'SKILL.md'), text);
}

test('listInstalledSkills returns an empty list when the skills folder is missing', () => {
  const result = listInstalledSkills();
  assert.equal(result.ok, true);
  assert.equal(result.dir, skillsDir);
  assert.deepEqual(result.skills, []);
});

test('listInstalledSkills reads inline, quoted, block and folded descriptions', () => {
  writeSkill('zeta', '---\nname: Zeta\ndescription: "Inline: quoted description"\n---\n# Zeta\n');
  writeSkill('alpha', '---\nname: alpha\ndescription: |\n  First line of a block.\n  Second line of a block.\n---\n# Alpha\n');
  writeSkill('folded', '---\nname: Folded Skill\ndescription: >\n  Folded text across\n  two lines.\n---\n');
  writeSkill('single', "---\nname: 'Single Quoted'\ndescription: 'It''s a single quoted skill.'\n---\n");
  writeSkill('fallback', '# Heading\n\nFallback paragraph for the skill description.\n');
  writeSkill('empty');
  writeSkill('.hidden', '---\nname: Hidden\n---\n');
  writeSkill('bad-file', null);
  fs.mkdirSync(path.join(skillsDir, 'not-a-dir', 'SKILL.md'), { recursive: true });

  const result = listInstalledSkills();
  assert.equal(result.ok, true);
  assert.deepEqual(result.skills.map((skill) => skill.name), [
    'alpha', 'fallback', 'Folded Skill', 'Single Quoted', 'Zeta',
  ]);

  const byId = Object.fromEntries(result.skills.map((skill) => [skill.id, skill]));
  assert.equal(byId.alpha.description, 'First line of a block. Second line of a block.');
  assert.equal(byId.folded.description, 'Folded text across two lines.');
  assert.equal(byId.single.description, "It's a single quoted skill.");
  assert.equal(byId.fallback.name, 'fallback');
  assert.equal(byId.fallback.description, 'Fallback paragraph for the skill description.');
  assert.equal(byId.zeta.description, 'Inline: quoted description');
  assert.equal(byId.empty, undefined);
  assert.equal(byId['.hidden'], undefined);
  assert.equal(byId['not-a-dir'], undefined);
});

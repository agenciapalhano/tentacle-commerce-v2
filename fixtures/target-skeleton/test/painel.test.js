import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store.js';
import { addProject, listProjects } from '../src/painel.js';

test('baseline: projeto sintetico persiste e lista por organizacao', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-base-'));
  const file = path.join(dir, 'store.json');
  const s = openStore(file);
  addProject(s, { id: 'P1', orgId: 'org-a', synthetic: true });
  addProject(s, { id: 'P2', orgId: 'org-b', synthetic: true });
  const again = openStore(file);
  assert.deepEqual(listProjects(again, 'org-a').map((p) => p.id), ['P1']);
});

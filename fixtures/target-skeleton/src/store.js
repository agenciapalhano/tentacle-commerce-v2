// Persistencia em arquivo JSON com escrita atomica (temp + rename).
import fs from 'node:fs';
import path from 'node:path';

export function openStore(file) {
  let data = { projects: {}, placements: {}, ledger: {} };
  if (fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    file,
    data,
    save() {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, file);
    },
  };
}

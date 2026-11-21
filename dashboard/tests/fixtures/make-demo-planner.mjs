// Writes demo/demo-planner.xlsx: a synthetic Smartschool Planner week matching the 3NW2 demo export.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { xlsx, demoPlannerRows } = require('./xlsx-writer.js');
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'demo', 'demo-planner.xlsx');
writeFileSync(out, xlsx(demoPlannerRows()));
console.log('written', out);

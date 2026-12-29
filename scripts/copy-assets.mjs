import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcNodeDir = path.join(root, 'src', 'nodes', 'Turbopuffer');
const distNodeDir = path.join(root, 'dist', 'nodes', 'Turbopuffer');

fs.mkdirSync(distNodeDir, { recursive: true });
for (const asset of ['turbopuffer.svg', 'Turbopuffer.node.json']) {
  fs.copyFileSync(path.join(srcNodeDir, asset), path.join(distNodeDir, asset));
}

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sourceRoots = ['backend', 'frontend', 'admin'];
const sources = [];

function collectJavaScript(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory() && entry.name !== 'node_modules') collectJavaScript(filePath);
    else if (entry.isFile() && filePath.endsWith('.js')) sources.push(filePath);
  }
}

for (const root of sourceRoots) collectJavaScript(path.join(__dirname, '..', root));
for (const source of sources) {
  new vm.Script(fs.readFileSync(source, 'utf8'), { filename: source });
}
if (!fs.existsSync(path.join(__dirname, '..', 'neon.ts'))) throw new Error('neon.ts is missing.');
console.log(`Build checks passed (${sources.length} JavaScript files; Neon config present).`);

'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const output = path.join(root, 'dist');
const files = ['index.html', 'favicon.png', 'assets', 'frontend', 'pages', 'admin'];
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
for (const item of files) {
  const source = path.join(root, item);
  if (!fs.existsSync(source)) throw new Error(`Required public asset is missing: ${item}`);
  fs.cpSync(source, path.join(output, item), { recursive: true });
}

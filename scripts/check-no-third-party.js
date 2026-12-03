'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const allowed = new Set(fs.readFileSync(path.join(__dirname, 'allowed-hosts.txt'), 'utf8').split(/\r?\n/).map(x => x.trim().toLowerCase()).filter(Boolean));
const files = ['index.html', 'pages', 'frontend', 'admin'].flatMap(item => {
  const full = path.join(root, item);
  if (!fs.existsSync(full)) return [];
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(path.join(dir, entry.name)) : /\.(html|css|js)$/i.test(entry.name) ? [path.join(dir, entry.name)] : []);
  return fs.statSync(full).isDirectory() ? walk(full) : [full];
});
const violations = [];
for (const file of files) {
  const relative = path.relative(root, file).replaceAll('\\', '/');
  const source = fs.readFileSync(file, 'utf8');
  const vendored = relative.startsWith('frontend/vendor/');
  // Vendored libraries contain license and XML namespace URLs; inspect their actual network loaders only.
  const candidates = vendored
    ? [...source.matchAll(/(?:fetch|import|Worker|sendBeacon|open)\s*\(?\s*["'`](https?:\/\/[^\s"'<>`)}]+)/gi)].map(match => match[1])
    : [...source.matchAll(/https?:\/\/[^\s"'<>`)}]+/gi)].map(match => match[0]);
  for (const candidate of candidates) {
    const host = new URL(candidate.replace(/[),.;]+$/, '')).hostname.toLowerCase();
    if (host !== 'www.w3.org' && host !== 'localhost' && host !== '127.0.0.1' && !allowed.has(host)) violations.push(`${relative}: ${host}`);
  }
}
for (const file of ['package.json', 'backend/package.json']) {
  if (!fs.existsSync(path.join(root, file))) continue;
  if (/hotjar|clarity|logrocket|rrweb|fullstory|smartlook|mouseflow|posthog|sentry|@vercel\/(analytics|speed-insights)|mixpanel|amplitude|heap|gtag/i.test(fs.readFileSync(path.join(root, file), 'utf8'))) violations.push(`${file}: tracking dependency`);
}
if (violations.length) { console.error(violations.join('\n')); process.exit(1); }
console.log('No unapproved third-party browser hosts or tracking dependencies.');

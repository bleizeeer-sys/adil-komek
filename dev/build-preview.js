// Inlines <?!= include('X'); ?> like Apps Script does, so Index.html can be previewed locally (demo mode).
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'Index.html'), 'utf8')
  .replace(/<\?=\s*(appUrl|startPage)\s*\?>/g, '')
  .replace(/<\?!=\s*include\('([A-Za-z0-9]+)'\);\s*\?>/g, (_, name) => fs.readFileSync(path.join(root, name + '.html'), 'utf8'));
if (/<\?/.test(html)) throw new Error('Unresolved scriptlet left in Index.html');
fs.writeFileSync(path.join(__dirname, 'preview.html'), html);
console.log('dev/preview.html written');

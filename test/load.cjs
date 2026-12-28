const fs = require('fs'), path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, f.startsWith('../') ? '..' : '../src', f.replace(/^\.\.\//, '')), 'utf8')
  .replace(/^export /gm, '').replace(/^import\s+.*$/gm, '');
module.exports = (files, names) => new Function(files.map(src).join('\n') + `;return {${names}}`)();

const fs = require('fs'), path = require('path'); const src = f => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');
module.exports = (files, names) => new Function(files.map(src).join('\n') + `;return {${names}}`)();

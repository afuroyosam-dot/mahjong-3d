// 把 src/ 合成一個 public/index.html。改完原始碼就執行：npm run build
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const D = path.dirname(fileURLToPath(import.meta.url)), r = f => fs.readFileSync(path.join(D, 'src', f), 'utf8');
fs.mkdirSync(path.join(D, 'public'), { recursive: true });
fs.copyFileSync(path.join(D, 'src/fonts/tile-kai.woff2'), path.join(D, 'public/tile-kai.woff2'));
fs.copyFileSync(path.join(D, 'src/fonts/OFL-LXGW.txt'), path.join(D, 'public/OFL-LXGW.txt'));
const pose = r('pose.js').replace(/^export /gm, '');
fs.writeFileSync(path.join(D, 'public/index.html'), `${r('head.html')}${r('sim.js')}\n${r('rules.js')}\n</script>\n<script>\n${r('net.js')}\n</script>\n<script type="module">\n${pose}\n${r('app.js')}\n</script>\n</body>\n</html>\n`);
console.log('public/index.html 完成');

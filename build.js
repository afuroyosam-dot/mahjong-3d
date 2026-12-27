// 把 src/ 合成一個 public/index.html。改完原始碼就執行：npm run build
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const D = path.dirname(fileURLToPath(import.meta.url)), r = f => fs.readFileSync(path.join(D, 'src', f), 'utf8');
fs.mkdirSync(path.join(D, 'public'), { recursive: true });
const pose = r('pose.js').replace(/^export /gm, '');
const predict = r('predict.js').replace(/^export /gm, '');
const autoshuffle = r('autoshuffle.js').replace(/^export /gm, '');
fs.writeFileSync(path.join(D, 'public/index.html'), `${r('head.html')}${r('sim.js')}\n${r('rules.js')}\n${r('hand.js')}\n${r('celebrate.js')}\n${r('phasevoice.js')}\n</script>\n<script>\n${r('net.js')}\n</script>\n<script type="module">\n${pose}\n${predict}\n${autoshuffle}\n${r('app.js')}\n</script>\n</body>\n</html>\n`);
const voices = path.join(D, 'public/voices');
if (!fs.existsSync(path.join(voices, 'manifest.json'))) console.warn('public/voices 還沒放語音包');
console.log('public/index.html 完成');

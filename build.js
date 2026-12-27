// 把 src/ 合成一個 public/index.html。改完原始碼就執行：npm run build
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const D = path.dirname(fileURLToPath(import.meta.url)), r = f => fs.readFileSync(path.join(D, 'src', f), 'utf8');
fs.mkdirSync(path.join(D, 'public'), { recursive: true });
const strip = s => s
  .replace(/^export /gm, '')
  .replace(/^import\s+.*$/gm, '')
  .replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '');
const washBody = strip(fs.readFileSync(path.join(D, 'shared/wash-physics.js'), 'utf8'));
const wash = `const __Wash = (() => {\n${washBody}\nreturn { WASH_N, WASH_HZ, WASH_Q, WASH_ONE, washSeed, washAutoHands, washAutoHandsTick, stirAutoHandTick, emptyInput, cloneInput, quantizeHand, makeWashSim, makeWashLockstep, emptyFrame, frameFromHands, makeStirSim, STIR_WINDS, toQ, fromQ };\n})();\nconst washSeedPhys = __Wash.washSeed;\nconst washAutoHandsPhys = __Wash.washAutoHands;\nconst stirAutoHandTick = __Wash.stirAutoHandTick;\nconst makeWashSim = __Wash.makeWashSim;\nconst makeWashLockstep = __Wash.makeWashLockstep;\nconst emptyFrame = __Wash.emptyFrame;\nconst emptyInput = __Wash.emptyInput;\nconst quantizeHand = __Wash.quantizeHand;\nconst makeStirSim = __Wash.makeStirSim;\nconst toQ = __Wash.toQ;\nconst fromQ = __Wash.fromQ;\n`;
const pose = strip(r('pose.js'));
const predict = strip(r('predict.js'));
const autoshuffle = strip(r('autoshuffle.js'));
const callout = strip(r('callout.js'));
fs.writeFileSync(path.join(D, 'public/index.html'), `${r('head.html')}${r('sim.js')}\n${r('rules.js')}\n${r('hand.js')}\n${r('celebrate.js')}\n${r('phasevoice.js')}\n${r('washsync.js')}\n</script>\n<script>\n${r('net.js')}\n</script>\n<script type="module">\n${wash}\n${pose}\n${predict}\n${autoshuffle}\n${callout}\n${r('app.js')}\n</script>\n</body>\n</html>\n`);
const voices = path.join(D, 'public/voices');
if (!fs.existsSync(path.join(voices, 'manifest.json'))) console.warn('public/voices 還沒放語音包');
console.log('public/index.html 完成');

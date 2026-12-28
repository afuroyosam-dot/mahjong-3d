// 把 src/ 合成一個 public/index.html。改完原始碼就執行：npm run build
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { fileURLToPath } from 'node:url';
const D = path.dirname(fileURLToPath(import.meta.url)), r = f => fs.readFileSync(path.join(D, 'src', f), 'utf8');
fs.mkdirSync(path.join(D, 'public'), { recursive: true });
function listVoiceFiles(dir, rel, out) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name), rpath = rel ? rel + '/' + name : name, st = fs.statSync(full);
    if (st.isDirectory()) listVoiceFiles(full, rpath, out);
    else out.push({ rel: rpath, size: st.size, full });
  }
  return out;
}
function voiceContentHash(voicesDir) {
  const files = listVoiceFiles(voicesDir, '', []).sort((a, b) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0);
  const h = createHash('sha256');
  for (const f of files) { h.update(f.rel); h.update('\0'); h.update(String(f.size)); h.update('\0'); h.update(fs.readFileSync(f.full)); }
  return files.length ? h.digest('hex').slice(0, 8) : '';
}
const VOICE_VER = voiceContentHash(path.join(D, 'public/voices'));
const strip = s => s
  .replace(/^export /gm, '')
  .replace(/^import\s+.*$/gm, '')
  .replace(/^export\s*\{[\s\S]*?\};?\s*$/gm, '');
const washBody = strip(fs.readFileSync(path.join(D, 'shared/wash-physics.js'), 'utf8'));
const wash = `const __Wash = (() => {\n${washBody}\nreturn { WASH_N, WASH_HZ, WASH_Q, WASH_ONE, washSeed, washAutoHands, washAutoHandsTick, stirAutoHandTick, emptyInput, cloneInput, inputsEqual, framesEqual, quantizeHand, makeWashSim, makeWashLockstep, emptyFrame, frameFromHands, makeStirSim, STIR_WINDS, STIR_BOUND_CM, STIR_RP_CM, toQ, fromQ, WASH_MAX_STEP };\n})();\nconst washSeedPhys = __Wash.washSeed;\nconst washAutoHandsPhys = __Wash.washAutoHands;\nconst stirAutoHandTick = __Wash.stirAutoHandTick;\nconst makeWashSim = __Wash.makeWashSim;\nconst makeWashLockstep = __Wash.makeWashLockstep;\nconst emptyFrame = __Wash.emptyFrame;\nconst emptyInput = __Wash.emptyInput;\nconst framesEqual = __Wash.framesEqual;\nconst quantizeHand = __Wash.quantizeHand;\nconst makeStirSim = __Wash.makeStirSim;\nconst toQ = __Wash.toQ;\nconst fromQ = __Wash.fromQ;\n`;
const pose = strip(r('pose.js'));
const predict = strip(r('predict.js'));
const autoshuffle = strip(r('autoshuffle.js'));
const callout = strip(r('callout.js'));
const kickui = strip(r('kickui.js'));
const audioGate = strip(r('audioGate.js'));
const audioMix = strip(r('audioMix.js'));
const voiceChat = strip(r('voiceChat.js'));
const mic = strip(r('mic.js'));
const dicePhys = strip(r('dice-physics.js'));
const diceCam = strip(r('dice-cam.js'));
fs.writeFileSync(path.join(D, 'public/index.html'), `${r('head.html')}${dicePhys}\n${r('sim.js')}\n${r('rules.js')}\n${r('layout.js')}\n${r('hand.js')}\n${r('celebrate.js')}\n${r('phasevoice.js')}\n${r('washsync.js')}\n${r('wash-interp.js')}\n</script>\n<script>\n${r('net.js')}\n</script>\n<script>window.__VOICE_VER__=${JSON.stringify(VOICE_VER)};</script>\n<script type="module">\n${wash}\n${diceCam}\n${pose}\n${predict}\n${autoshuffle}\n${callout}\n${kickui}\n${audioGate}\n${audioMix}\n${voiceChat}\n${mic}\n${r('app.js')}\n</script>\n</body>\n</html>\n`);
const voices = path.join(D, 'public/voices');
if (!fs.existsSync(path.join(voices, 'manifest.json'))) console.warn('public/voices 還沒放語音包');
console.log('public/index.html 完成' + (VOICE_VER ? '  voices ' + VOICE_VER : ''));

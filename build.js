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
function refreshVoiceManifest(voicesDir) {
  const manPath = path.join(voicesDir, 'manifest.json');
  if (!fs.existsSync(manPath)) return;
  const man = JSON.parse(fs.readFileSync(manPath, 'utf8'));
  let totalFiles = 0, totalBytes = 0;
  for (const pack of man.packs || []) {
    const dir = path.join(voicesDir, pack.id), files = {};
    let bytes = 0;
    if (fs.existsSync(dir)) {
      for (const name of fs.readdirSync(dir).sort()) {
        if (!name.endsWith('.mp3')) continue;
        files[name.slice(0, -4)] = pack.id + '/' + name;
        bytes += fs.statSync(path.join(dir, name)).size;
      }
    }
    pack.files = files;
    pack.clip_count = Object.keys(files).length;
    pack.size_mb = Math.round(bytes / 1e6 * 1000) / 1000;
    totalFiles += pack.clip_count;
    totalBytes += bytes;
  }
  man.total_files = totalFiles;
  man.total_size_bytes = totalBytes;
  man.total_size_mb = Math.round(totalBytes / 1e6 * 1000) / 1000;
  fs.writeFileSync(manPath, JSON.stringify(man, null, 1) + '\n');
}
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
const voicePlay = strip(r('voicePlay.js'));
const dealerBadge = strip(r('dealerBadge.js'));
const scorePop = strip(r('scorePop.js'));
const kickui = strip(r('kickui.js'));
const audioGate = strip(r('audioGate.js'));
const audioMix = strip(r('audioMix.js'));
const audioSession = strip(r('audioSession.js'));
const audioEngine = strip(r('audioEngine.js'));
const aiStream = strip(r('aiStream.js'));
const voiceChat = strip(r('voiceChat.js'));
const mic = strip(r('mic.js'));
function copyBackchannels() {
  const srcRoot = '/cursor/stores/bot/backchannels';
  if (!fs.existsSync(srcRoot)) return 0;
  let n = 0;
  for (const actor of ['hardy', 'lucy', 'xiaobao', 'tiffy', 'xiaobai', 'djallen']) {
    const dir = path.join(srcRoot, actor);
    if (!fs.existsSync(dir)) continue;
    const dest = path.join(D, 'public/voices', actor);
    fs.mkdirSync(dest, { recursive: true });
    for (let i = 1; i <= 4; i++) {
      const f = path.join(dir, 'bc_' + i + '.mp3');
      if (!fs.existsSync(f)) continue;
      fs.copyFileSync(f, path.join(dest, 'bc_' + i + '.mp3'));
      n++;
    }
  }
  return n;
}
const bcCopied = copyBackchannels();
refreshVoiceManifest(path.join(D, 'public/voices'));
const VOICE_VER = voiceContentHash(path.join(D, 'public/voices'));
const dicePhys = strip(r('dice-physics.js'));
const diceCam = strip(r('dice-cam.js'));
const decisionTimer = strip(fs.readFileSync(path.join(D, 'shared/decisionTimer.js'), 'utf8'));
const app = r('app.js').replace(/\n\}\s*$/, `\n${r('tingUi.js')}\n${r('archiveUi.js')}\n${scorePop}\n}\n`);
const html = `${r('head.html')}${dicePhys}\n${r('sim.js')}\n${r('rules.js')}\n${r('shared/tingHelper.js')}\n${r('layout.js')}\n${r('hand.js')}\n${r('celebrate.js')}\n${r('phasevoice.js')}\n${r('washsync.js')}\n${r('wash-interp.js')}\n</script>\n<script>\n${r('net.js')}\n</script>\n<script>window.__VOICE_VER__=${JSON.stringify(VOICE_VER)};</script>\n<script>\n${r('pwa.js')}\n</script>\n<script>\n${r('qr.js')}\n</script>\n<script>\n${strip(r('openBrowser.js'))}\n</script>\n<script>\n${r('tutorial.js')}\n</script>\n<script type="module">\n${wash}\n${diceCam}\n${pose}\n${predict}\n${autoshuffle}\n${callout}\n${voicePlay}\n${dealerBadge}\n${kickui}\n${audioGate}\n${audioMix}\n${audioSession}\n${audioEngine}\n${aiStream}\n${voiceChat}\n${mic}\n${decisionTimer}\n${app}\n</script>\n</body>\n</html>\n`;
fs.writeFileSync(path.join(D, 'public/index.html'), html);
fs.mkdirSync(path.join(D, 'public/icons'), { recursive: true });
for (const name of ['icon.svg', 'icon-maskable.svg', 'favicon.svg']) {
  const src = path.join(D, 'src/icons', name);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(D, 'public/icons', name));
}
fs.copyFileSync(path.join(D, 'src/offline.html'), path.join(D, 'public/offline.html'));
const BUILD_HASH = createHash('sha256').update(html).update(VOICE_VER).update(fs.readFileSync(path.join(D, 'src/sw.js'))).digest('hex').slice(0, 12);
fs.writeFileSync(path.join(D, 'public/sw.js'), r('sw.js').replaceAll('__BUILD_HASH__', BUILD_HASH));
const voices = path.join(D, 'public/voices');
if (!fs.existsSync(path.join(voices, 'manifest.json'))) console.warn('public/voices 還沒放語音包');
console.log('public/index.html 完成' + (VOICE_VER ? '  voices ' + VOICE_VER : '') + (bcCopied ? '  backchannels ' + bcCopied : '') + '  pwa ' + BUILD_HASH);

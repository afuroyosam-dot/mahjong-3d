/* 在 Node 載入物理與規則（原本是瀏覽器 script）。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import RAPIER from '@dimforge/rapier3d-compat';
import * as Pose from './pose.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const src = f => fs.readFileSync(path.join(DIR, f), 'utf8');

let cached = null;

export async function loadEngine() {
  if (cached) return cached;
  await RAPIER.init();
  const names = [
    'N', 'TW', 'TL', 'TH', 'HALF', 'WD', 'WS', 'DOWN', 'kindOf', 'freshLayout', 'WINDS', 'spot',
    'wallPlan', 'makeSim', 'neighbours', 'mixed', 'pack', 'unpack', 'upY', 'qy', 'qmul',
    'deal', 'flowerStep', 'options', 'act', 'resolve', 'settle', 'wallOrder', 'bot',
    'encE', 'decE', 'limit', 'isFl', 'byKind', 'kOf'
  ].join(',');
  const M = new Function(`${src('sim.js')}\n${src('rules.js')}\nreturn {${names}}`)();
  cached = { R: RAPIER, Pose, ...M };
  return cached;
}

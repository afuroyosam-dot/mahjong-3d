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
    'N', 'TW', 'TL', 'TH', 'HALF', 'WD', 'WS', 'WALL_YAW', 'WALL_PITCH', 'WALL_RIVER', 'WALL_RIVER_STAY', 'DICE_PLAY_O', 'DOWN', 'kindOf', 'freshLayout', 'WINDS', 'spot',
    'wallTheta', 'wallAxes', 'wallSlotU', 'wallLocal', 'wallPose', 'wallPoseOf', 'wallSlotGuess',
    'wallPlan', 'makeSim', 'neighbours', 'mixed', 'pack', 'unpack', 'upY', 'qy', 'qmul',
    'DICE_ARENA', 'clampDiceThrow', 'containDiceState', 'diceHoldPose', 'diceCluster', 'diceFaceUpAmount', 'diceFlatQuat',
    'deal', 'flowerStep', 'options', 'act', 'resolve', 'settle', 'wallOrder', 'bot',
    'encE', 'decE', 'limit', 'isFl', 'byKind', 'kOf',
    'layoutRow', 'layoutRowTuples', 'layoutHits', 'railHits', 'wallTilesForSeat', 'localHandVisual',
    'discardYawFromQ', 'discardFromPose', 'discardFaceUp', 'discardNeedsNudge', 'nearestDiscardSpot', 'settleDiscardPose',
    'LAY_HAND_BOOST', 'LAY_U_LIM', 'LAY_HAND_O', 'LAY_FLAT_O', 'LAY_FLAT_O1', 'LAY_FLAT_O2', 'LAY_FLAT_U', 'LAY_FLAT_U_SHIFT', 'LAY_SIDE_INNER',
    'stableHandScale', 'stableHandVisual', 'handSpan17', 'fitHandScaleToView'
  ].join(',');
  const strip = s => s.replace(/^export /gm, '').replace(/^import\s+.*$/gm, '');
  const M = new Function(`${strip(src('dice-physics.js'))}\n${src('sim.js')}\n${src('rules.js')}\n${src('layout.js')}\nreturn {${names}}`)();
  cached = { R: RAPIER, Pose, ...M };
  return cached;
}

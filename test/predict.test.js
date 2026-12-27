// 洗牌客戶端預測：掌推即時位移、連鎖碰撞、平滑對帳、144 張效能
import assert from 'node:assert';
import { makePredict, benchPredict, PRED_DT, PRED_TH, wrapPi, yawFromQuat } from '../src/predict.js';
import { washAutoHands, washSeed } from '../src/autoshuffle.js';

function layout() {
  const P = new Float32Array(144 * 7);
  for (let i = 0; i < 144; i++) {
    const b = Math.floor(i / 36), n = i % 36, c = n % 4;
    const col = 2 * (n >> 2) + (c & 1), row = 2 * b + (c >> 1);
    P.set([(col - 8.5) * 2.95, PRED_TH / 2, (row - 3.5) * 3.95, 0, 0, 0, 1], i * 7);
  }
  return P;
}

function isolate(pred, keep) {
  const P = new Float32Array(144 * 7);
  pred.write(P);
  for (let i = 0; i < 144; i++) {
    if (keep.includes(i)) continue;
    P[i * 7] = 80; P[i * 7 + 1] = -20; P[i * 7 + 2] = 80;
  }
  pred.load(P);
  pred.setAuth(P);
}

{
  const pred = makePredict();
  const P = layout();
  pred.load(P); pred.setAuth(P);
  isolate(pred, [0]);
  const x0 = pred.x[0], z0 = pred.z[0];
  pred.setFinger(1);
  pred.setNow(1000);
  pred.setPalm(0, x0 - 4, z0, 1);
  pred.step(PRED_DT);
  pred.setPalm(0, x0 + 5, z0, 1);
  pred.step(PRED_DT);
  const moved = Math.hypot(pred.x[0] - x0, pred.z[0] - z0);
  assert.ok(moved > 0.12, `掌推當幀就該推動牌，位移 ${moved}`);
  const authLag = Math.hypot(pred.x[0] - P[0], pred.z[0] - P[2]);
  assert.ok(authLag > 0.08, '本地預測應超前尚未更新的伺服器牌位');
}

{
  const pred = makePredict();
  const P = layout();
  pred.load(P);
  isolate(pred, [0, 1]);
  pred.x[0] = 0; pred.z[0] = 0; pred.vx[0] = 0; pred.vz[0] = 0;
  pred.x[1] = 3.05; pred.z[1] = 0; pred.vx[1] = 0; pred.vz[1] = 0;
  pred.setFinger(1); pred.setNow(2000);
  pred.setPalm(0, -3.2, 0, 1); pred.step(PRED_DT);
  pred.setPalm(0, 2.4, 0, 1);
  for (let n = 0; n < 8; n++) { pred.setNow(2000 + n * 16); pred.step(PRED_DT); }
  assert.ok(pred.x[0] > 0.2, `被推的牌應往前滑，x=${pred.x[0]}`);
  assert.ok(pred.x[1] > 3.12, `鄰牌應被連鎖撞開，x=${pred.x[1]}`);
}

{
  const pred = makePredict();
  const P = layout();
  pred.load(P); pred.setAuth(P);
  isolate(pred, [0]);
  pred.x[0] += 4.2; pred.z[0] -= 1.6;
  pred.setFinger(0); pred.setConverge(0);
  let prev = Math.hypot(pred.x[0] -  P[0], pred.z[0] - P[2]);
  let maxJump = 0;
  for (let n = 0; n < 36; n++) {
    const bx = pred.x[0], bz = pred.z[0];
    pred.step(PRED_DT);
    maxJump = Math.max(maxJump, Math.hypot(pred.x[0] - bx, pred.z[0] - bz));
    const err = Math.hypot(pred.x[0] - P[0], pred.z[0] - P[2]);
    assert.ok(err <= prev + 0.02, '對帳應單調靠近伺服器牌位');
    prev = err;
  }
  assert.ok(prev < 0.55, `放開手後應平滑回到權威位置，剩餘 ${prev}`);
  assert.ok(maxJump < 1.35, `對帳不可單幀瞬移，最大跳 ${maxJump}`);
}

{
  const pred = makePredict();
  const P = layout();
  pred.load(P); pred.setAuth(P);
  isolate(pred, [0]);
  const x0 = pred.x[0], z0 = pred.z[0];
  pred.setFinger(1); pred.setNow(3000);
  pred.setPalm(0, x0 - 3.5, z0, 1); pred.step(PRED_DT);
  pred.setPalm(0, x0 + 6, z0, 1);
  for (let n = 0; n < 6; n++) { pred.setNow(3000 + n * 16); pred.step(PRED_DT); }
  const localX = pred.x[0];
  pred.setAuthPose(0, [x0, PRED_TH / 2, z0, 0, 0, 0, 1]);
  pred.step(PRED_DT);
  const yanked = Math.abs(pred.x[0] - localX);
  assert.ok(yanked < 0.55, `手指還按著時不可被舊快照拉回，回拉 ${yanked}`);
  assert.ok(pred.x[0] > x0 + 0.4, '掌下的牌應繼續跟著手走');
}

{
  const pred = makePredict();
  const P = layout();
  pred.load(P); pred.setAuth(P);
  isolate(pred, [3, 5]);
  pred.x[3] += 5; pred.z[5] -= 4;
  pred.setFinger(0); pred.setConverge(1);
  for (let n = 0; n < 24; n++) pred.step(PRED_DT);
  const e3 = Math.hypot(pred.x[3] - P[3 * 7], pred.z[3] - P[3 * 7 + 2]);
  const e5 = Math.hypot(pred.x[5] - P[5 * 7], pred.z[5] - P[5 * 7 + 2]);
  assert.ok(e3 < 0.12 && e5 < 0.12, `洗牌結束應對齊伺服器，${e3} ${e5}`);
}

{
  const pred = makePredict();
  const P = layout();
  pred.load(P); pred.setAuth(P);
  isolate(pred, [0]);
  pred.ry[0] = 10;
  const qy = 0.2, hq = [0, Math.sin(qy / 2), 0, Math.cos(qy / 2)];
  pred.setAuthPose(0, [pred.x[0], PRED_TH / 2, pred.z[0], hq[0], hq[1], hq[2], hq[3]]);
  pred.setFinger(0);
  const before = pred.ry[0];
  pred.step(PRED_DT);
  const stepYaw = Math.abs(wrapPi(pred.ry[0] - before));
  assert.ok(stepYaw < 1.2, `偏航對帳應走最短角，單步 ${stepYaw}`);
  assert.ok(Math.abs(wrapPi(pred.ry[0] - yawFromQuat(hq[0], hq[1], hq[2], hq[3]))) < Math.abs(wrapPi(before - 0.2)), '對帳後應靠近伺服器偏航');
}

{
  const pred = makePredict();
  const P = layout();
  pred.load(P); pred.setAuth(P);
  pred.setFinger(1);
  const seed = washSeed(99, 2, 0);
  let maxVr = 0;
  for (let n = 0; n < 240; n++) {
    const hs = washAutoHands(0, seed, n / 60);
    pred.setNow(n * 16);
    pred.setPalm(2, hs[0][0], hs[0][1], 1);
    pred.setPalm(3, hs[1][0], hs[1][1], 1);
    pred.step(PRED_DT);
    for (let i = 0; i < 144; i++) maxVr = Math.max(maxVr, Math.abs(pred.vr[i]));
  }
  pred.clearPalms(); pred.setFinger(0);
  for (let n = 0; n < 36; n++) pred.step(PRED_DT);
  let still = 0, maxStill = 0;
  for (let i = 0; i < 144; i++) { maxStill = Math.max(maxStill, Math.abs(pred.vr[i])); if (Math.abs(pred.vr[i]) > 0.35) still++; }
  assert.ok(maxVr <= 2.45, `洗牌角速度應受限，最大 ${maxVr}`);
  assert.ok(still === 0 && maxStill < 0.35, `停手後牌應很快停轉，仍轉 ${still} 最大 ${maxStill}`);
}

{
  const pred = makePredict();
  const P = layout();
  pred.load(P); pred.setAuth(P);
  isolate(pred, [0]);
  pred.y[0] = 1.18;
  pred.setAuthPose(0, [pred.x[0], 1.07, pred.z[0], 0, 0, 0, 1]);
  pred.setFinger(0);
  pred.step(PRED_DT);
  const out = new Float32Array(144 * 7);
  pred.write(out);
  assert.ok(Math.abs(out[1] - PRED_TH / 2) < 0.02, `平放對帳應鎖在桌面高度，y=${out[1]}`);
}

{
  const b = benchPredict(200);
  console.log('predict bench', b.ms.toFixed(3), 'ms/step', 'total', b.total.toFixed(2));
  assert.ok(b.ms < 2, `144 張預測每步應 < 2ms，實際 ${b.ms.toFixed(3)}ms`);
}

console.log('predict ok');

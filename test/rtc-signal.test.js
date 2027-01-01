// WebRTC 信令：同桌真人之間轉送，跨桌或無效座位要拒絕
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const PORT = 3941;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

function client() {
  return new Promise((ok, bad) => {
    const w = new WebSocket(`ws://localhost:${PORT}/ws`);
    const c = { w, send: m => w.readyState === 1 && w.send(JSON.stringify(m)), last: null, rtc: [], deny: [] };
    w.on('error', bad);
    w.on('open', () => c.send({ t: 'hello' }));
    w.on('message', d => {
      if (typeof d !== 'string' && d[0] !== 0x7b) return;
      const m = JSON.parse(d);
      if (m.t === 'hi') { Object.assign(c, m); ok(c); }
      else if (m.t === 'st') c.last = m;
      else if (m.t === 'no') c.deny.push(m);
      else if (String(m.t || '').startsWith('rtc_') || m.t === 'ai_speak') c.rtc.push(m);
    });
  });
}

async function waitSeat(c, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (c.last?.seat >= 0) return c.last.seat; await nap(40); }
  throw new Error('no seat');
}

try {
  await nap(900);
  const ice = await fetch(`http://localhost:${PORT}/api/rtc-config`);
  assert.equal(ice.status, 200);
  const iceJson = await ice.json();
  assert.ok(Array.isArray(iceJson.iceServers) && iceJson.iceServers.length >= 2);
  assert.equal(typeof iceJson.hasTurn, 'boolean');

  const a = await client(), b = await client(), c = await client();
  a.send({ t: 'join', r: 'table-1111', n: 'A' });
  b.send({ t: 'join', r: 'table-1111', n: 'B' });
  c.send({ t: 'join', r: 'table-2222', n: 'C' });
  const sa = await waitSeat(a), sb = await waitSeat(b);
  await waitSeat(c);
  assert.notEqual(sa, sb);

  a.send({ t: 'rtc_mic_state', on: true });
  await nap(120);
  assert.ok(b.rtc.some(m => m.t === 'rtc_mic_state' && m.seat === sa && m.on === true));
  assert.equal(c.rtc.some(m => m.t === 'rtc_mic_state'), false, '別桌不該收到麥克風狀態');

  a.send({ t: 'rtc_offer', toSeat: sb, sdp: { type: 'offer', sdp: 'v=0-test-offer' } });
  await nap(120);
  const offer = b.rtc.find(m => m.t === 'rtc_offer');
  assert.ok(offer, '同桌應收到 offer');
  assert.equal(offer.fromSeat, sa);
  assert.equal(offer.toSeat, sb);
  assert.equal(offer.sdp.sdp, 'v=0-test-offer');
  assert.equal(c.rtc.some(m => m.t === 'rtc_offer'), false, '跨桌不可轉送 offer');

  b.send({ t: 'rtc_answer', toSeat: sa, sdp: { type: 'answer', sdp: 'v=0-test-answer' } });
  await nap(120);
  assert.ok(a.rtc.some(m => m.t === 'rtc_answer' && m.sdp.sdp === 'v=0-test-answer'));

  a.send({ t: 'rtc_ice', toSeat: sb, candidate: { candidate: 'cand', sdpMid: '0' } });
  await nap(80);
  assert.ok(b.rtc.some(m => m.t === 'rtc_ice' && m.candidate.candidate === 'cand'));

  a.send({ t: 'rtc_offer', toSeat: 3, sdp: { type: 'offer', sdp: 'nope' } });
  await nap(80);
  assert.ok(a.deny.some(m => m.t === 'no'), '空位或無效座位應拒絕');

  a.send({ t: 'in', k: 'ab', i: -1 });
  await nap(150);
  const botSeat = a.last.g.seats.findIndex(id => String(id).startsWith('bot'));
  if (botSeat >= 0) {
    a.deny.length = 0;
    a.send({ t: 'rtc_offer', toSeat: botSeat, sdp: { type: 'offer', sdp: 'bot' } });
    await nap(80);
    assert.ok(a.deny.some(m => m.t === 'no'), '不可把信令轉給電腦座位');
  }

  b.w.close();
  await nap(150);
  a.send({ t: 'player_speech', text: '阿雄你好' });
  await nap(400);
  const speak = a.rtc.find(m => m.t === 'ai_speak');
  if (speak) {
    assert.ok(speak.text);
    assert.equal(speak.audioB64, null);
    assert.ok(['阿雄', '小柔', '阿凱'].includes(speak.name));
  }

  console.log('rtc signal ok');
  a.w.close(); c.w.close();
} finally { sv.kill(); }

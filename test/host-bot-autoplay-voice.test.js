// 只有房主能加減電腦；自動代打可開關；語音依座位保存並在重連後保留
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table, isBot } from '../src/table.js';

const X = await loadEngine();

{
  const clock = { t: 1_000_000 };
  const table = new Table(X, '7101', { fast: true, now: () => clock.t });
  const host = { id: 'h0', token: 'ht0', ws: { readyState: 1 } };
  const guest = { id: 'g0', token: 'gt0', ws: { readyState: 1 } };
  table.join(host, '房主', 'lucy');
  table.join(guest, '客人', 'hardy');
  const denyAdd = table.intent(guest.id, { k: 'ab', i: -1 });
  assert.equal(denyAdd.ok, false);
  assert.equal(denyAdd.why, '只有房主可以新增或移除電腦');
  assert.equal(table.G.seats.filter(isBot).length, 0);
  const add = table.intent(host.id, { k: 'ab', i: -1 });
  assert.equal(add.ok, true, add.why);
  const botSeat = table.G.seats.findIndex(isBot);
  assert.ok(botSeat >= 0, '房主應能加入電腦');
  const denyRm = table.intent(guest.id, { k: 'ab', i: botSeat });
  assert.equal(denyRm.ok, false);
  assert.equal(denyRm.why, '只有房主可以新增或移除電腦');
  assert.ok(isBot(table.G.seats[botSeat]), '非房主不可移除電腦');
  const rm = table.intent(host.id, { k: 'ab', i: botSeat });
  assert.equal(rm.ok, true, rm.why);
  assert.equal(isBot(table.G.seats[botSeat]), false);

  const snapH = table.snapshot(host.id), snapG = table.snapshot(guest.id);
  assert.equal(snapH.g.voices[table.G.seats.indexOf(host.id)], 'lucy');
  assert.equal(snapG.g.voices[table.G.seats.indexOf(guest.id)], 'hardy');
  table.intent(guest.id, { k: 'voice', v: 'tiffy' });
  assert.equal(table.snapshot(host.id).g.voices[table.G.seats.indexOf(guest.id)], 'tiffy');
  table.leave(guest.id, false);
  const back = table.join(guest, '客人', 'tiffy');
  assert.ok(back);
  assert.equal(table.players.get(guest.id).voice, 'tiffy');
  assert.equal(table.snapshot(host.id).g.voices[table.G.seats.indexOf(guest.id)], 'tiffy');
}

{
  const clock = { t: 2_000_000 };
  const table = new Table(X, '7102', { fast: true, now: () => clock.t });
  const users = [0, 1, 2, 3].map(i => ({ id: 'p' + i, token: 'pt' + i, ws: { readyState: 1 } }));
  users.forEach((u, i) => table.join(u, 'P' + i, ['xiaobao', 'lucy', 'tiffy', 'hardy'][i]));
  const voices = table.voices();
  assert.deepEqual(voices, ['xiaobao', 'lucy', 'tiffy', 'hardy']);
  const step = (n = 1) => { for (let i = 0; i < n; i++) { clock.t += 25; table.tick(1 / 40); } };
  const readyAll = () => users.forEach(u => table.intent(u.id, { k: 'rd', on: 1 }));
  readyAll();
  for (let n = 0; n < 30000 && table.G.ph !== 13; n++) {
    if ([0, 10, 2, 14].includes(table.G.ph)) readyAll();
    if (table.G.ph === 8) {
      const b = table.picker();
      if (b >= 0) {
        const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
        table.intent(table.G.seats[b], { k: 'pt', w });
      }
    }
    if (table.G.ph === 11 && !table.rollT) {
      const uid = table.G.seats[table.G.ds];
      if (uid && table.players.get(uid)) table.intent(uid, { k: 'dice', v: [0, 12, 0, -90, clock.t] });
    }
    step();
  }
  assert.equal(table.G.ph, 13, '應進入打牌');
  const me = users[0];
  const seat = table.G.seats.indexOf(me.id);
  assert.equal(table.intent(me.id, { k: 'autoplay', on: 1 }).ok, true);
  assert.equal(table.autoPlaySeat(seat), true);
  assert.equal(table.snapshot(me.id).g.au[seat], 1);
  assert.equal(table.snapshot(me.id).g.names[seat], '代打中');
  const other = users[1];
  const otherSnap = table.snapshot(other.id);
  assert.equal(otherSnap.g.au[seat], 1, '其他玩家也應收到代打旗標');
  assert.equal(otherSnap.g.autoPlay[seat], 1, '其他玩家應收到 autoPlay');
  assert.equal(otherSnap.g.daida[seat], 1, '其他玩家應收到 daida');
  assert.equal(otherSnap.g.names[seat], '代打中', '其他玩家快照名字應是代打中');

  let acted = false;
  for (let n = 0; n < 800 && table.G.ph === 13 && table.E && !table.E.r; n++) {
    const E = table.E;
    if (E.s === 'act' && E.t === seat) {
      const before = E.d.length;
      step(8);
      if (table.E && table.E.d.length > before) { acted = true; break; }
    } else if (E.s === 'act' && E.t !== seat) {
      const uid = table.G.seats[E.t];
      if (table.players.get(uid)) table.perform(E.t, 'd', E.dr >= 0 ? E.dr : E.h[E.t][0]);
    } else if ((E.s === 'claim' || E.s === 'rob')) {
      for (let s = 0; s < 4; s++) if (s !== seat && table.G.seats[s] === users[s]?.id) {
        const opt = X.options(E, s);
        if (opt) table.perform(s, 'pass');
      }
    }
    step(2);
  }
  assert.ok(acted, '開啟自動代打後該座位應自動出牌');

  assert.equal(table.intent(me.id, { k: 'autoplay', on: 0 }).ok, true);
  assert.equal(table.autoPlaySeat(seat), false);
  assert.equal(table.snapshot(users[1].id).g.au[seat], 0, '關閉代打後其他玩家應看到旗標清除');
  assert.notEqual(table.snapshot(users[1].id).g.names[seat], '代打中', '關閉代打後其他玩家應再看到原本名字');
  let blocked = false, humanTurn = false;
  for (let n = 0; n < 600 && table.G.ph === 13 && table.E && !table.E.r; n++) {
    const E = table.E;
    if (E.s === 'act' && E.t === seat) {
      humanTurn = true;
      const before = E.d.length;
      step(10);
      if (table.E && table.E.d.length === before) blocked = true;
      break;
    }
    if (E.s === 'act' && E.t !== seat) {
      table.perform(E.t, 'd', E.dr >= 0 ? E.dr : E.h[E.t][0]);
    }
    step(2);
  }
  assert.ok(humanTurn, '關閉代打後應再輪到自己');
  assert.ok(blocked, '關閉自動代打後不該再自動出牌');
}

console.log('host bot autoplay voice ok');

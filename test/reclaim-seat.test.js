// 離桌後座位託管，沒被踢的人用原 token 或同暱稱應能坐回原位並拿回手牌
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const X = await loadEngine();

async function toPlay(table, users, clock) {
  users.forEach(u => table.intent(u.id, { k: 'rd' }));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { clock.t += 25; table.tick(1 / 40); } };
  const readyIfNeeded = () => {
    if ([0, 10, 2, 14].includes(table.G.ph)) users.forEach(u => { if (table.rdOf(u.id) !== table.G.k) table.intent(u.id, { k: 'rd' }); });
  };
  for (let n = 0; n < 30000 && table.G.ph !== 13; n++) {
    readyIfNeeded();
    if (table.G.ph === 6 || table.G.ph === 2) {
      for (let s = 0; s < 4; s++) table.intent(users[s].id, { k: 'h', h: [[12 * Math.sin(n / 3 + s), 11 * Math.cos(n / 4 + s), 0], [-9 * Math.cos(n / 5 + s), 8 * Math.sin(n / 6 + s), 0]] });
    }
    if (table.G.ph === 8) {
      const b = table.picker();
      if (b >= 0) {
        const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
        const uid = table.G.seats[b];
        if (uid && !String(uid).startsWith('bot')) table.intent(uid, { k: 'pt', w });
      }
    }
    step();
  }
  assert.equal(table.G.ph, 13, '應進入打牌');
  return step;
}

{
  const clock = { t: 7_000_000 };
  const table = new Table(X, '9608', { fast: true, now: () => clock.t });
  const users = [0, 1, 2, 3].map(i => ({ id: 'u' + i, token: 'tok' + i, ws: { readyState: 1 } }));
  users.forEach((u, i) => table.join(u, 'P' + i));
  await toPlay(table, users, clock);
  const victim = users[1];
  const seat = table.G.seats.indexOf(victim.id);
  const handBefore = table.E.h[seat].slice();
  table.leave(victim.id, true);
  assert.ok(String(table.G.seats[seat]).startsWith('ap'), '離桌後應由託管接手');
  assert.equal(table.snapshot(users[0].id).g.ap[seat], 1);

  const back = table.join(victim, 'P1');
  assert.ok(back, '原 token 離桌後應能坐回');
  assert.equal(back.seat, seat);
  assert.equal(table.G.seats[seat], victim.id);
  assert.equal(table.mindlessSeat(seat), false, '坐回後託管應關閉');
  assert.deepEqual(table.E.h[seat], handBefore, '坐回後應拿回原本手牌');
}

{
  const clock = { t: 7_200_000 };
  const table = new Table(X, '9609', { fast: true, now: () => clock.t });
  const users = [0, 1, 2, 3].map(i => ({ id: 'a' + i, token: 'atk' + i, ws: { readyState: 1 } }));
  users.forEach((u, i) => table.join(u, i === 2 ? '山姆哥哥' : 'Q' + i));
  await toPlay(table, users, clock);
  const victim = users[2];
  const seat = table.G.seats.indexOf(victim.id);
  const handBefore = table.E.h[seat].slice();
  table.leave(victim.id, true);
  assert.ok(String(table.G.seats[seat]).startsWith('ap'));

  const fresh = { id: 'new-sam', token: 'new-sam-token', ws: { readyState: 1 } };
  const back = table.join(fresh, '山姆哥哥');
  assert.ok(back, '遺失舊 token 時，同暱稱應能坐回未連線的託管座位');
  assert.equal(back.seat, seat);
  assert.equal(table.G.seats[seat], fresh.id);
  assert.equal(table.mindlessSeat(seat), false);
  assert.deepEqual(table.E.h[seat], handBefore);
}

{
  const clock = { t: 7_400_000 };
  const table = new Table(X, '9610', { fast: true, now: () => clock.t });
  const users = [0, 1, 2, 3].map(i => ({ id: 'k' + i, token: 'kt' + i, ws: { readyState: 1 } }));
  users.forEach((u, i) => table.join(u, i === 3 ? '被踢的人' : 'H' + i));
  await toPlay(table, users, clock);
  const victim = users[3];
  const seat = table.G.seats.indexOf(victim.id);
  assert.equal(table.kick(users[0].id, { seat }).ok, true);
  const again = table.join({ id: 'kicked-again', token: 'kicked-again', ws: { readyState: 1 } }, '被踢的人');
  assert.ok(!again || again.seat < 0, '被踢的人即使用同暱稱也不能坐回');
  assert.notEqual(table.G.seats[seat], 'kicked-again');
  assert.equal(table.join(victim, '被踢的人'), null, '被踢的原 token 也不能坐回');
  assert.ok(String(table.G.seats[seat]).startsWith('ap'), '被踢座位應維持託管');
}

console.log('reclaim seat ok');

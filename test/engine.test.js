const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/engine.js');

function seeded(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const until = (m, done, max = 1e6) => {
  while (!done()) { m.step(); assert.ok(max-- > 0, `stuck in phase ${m.phase}`); }
};
/* Bat one ball as the user, pressing the shot key `err` seconds early (+) or late (-). */
function batBall(m, kind, angle, err) {
  until(m, () => m.phase === 'ball');
  until(m, () => m.phase !== 'ball' || C.predict(m.ball, C.CONTACT_Z).t <= C.SWING + err);
  m.playShot(kind, angle);
}

test('full matches finish with consistent scorecards', () => {
  for (let s = 1; s <= 60; s++) {
    const m = new C.Match({ auto: true, overs: 5, rng: seeded(s) });
    until(m, () => m.phase === 'break');
    m.nextInnings();
    until(m, () => m.result);
    for (const i of m.innings) {
      const sum = (l, k) => l.reduce((n, p) => n + p[k], 0);
      assert.equal(i.runs, sum(i.bats, 'runs') + i.extras);
      assert.equal(i.runs, sum(i.bowls, 'runs'));
      assert.equal(i.balls, sum(i.bowls, 'balls'));
      assert.equal(i.wkts, i.bats.filter(b => b.out).length);
      assert.ok(i.wkts <= 10 && i.balls <= 30);
    }
  }
});

test('deliveries pitch where they were aimed', () => {
  for (const type of C.TYPES) {
    const b = C.makeDelivery(type, 0.4, 5, 1), at = C.predict(b, 5);
    assert.ok(Math.abs(at.x - 0.4) < 0.1 && at.y < 0.3, `${type.name}: ${at.x}, ${at.y}`);
  }
});

test('perfect timing connects; a wild swing misses', () => {
  const m = new C.Match({ level: 'medium', rng: seeded(3) });
  m.planBowl = function () { this.typeIndex = 0; this.aim = { x: 0.3, z: 6 }; this.aiMeter = C.METER_BEST; };
  batBall(m, 'ground', 40, 0);
  until(m, () => m.phase !== 'ball');
  assert.equal(m.contact.timing, 'Perfect');
  until(m, () => m.phase === 'ready');
  batBall(m, 'ground', 40, 0.3);
  until(m, () => m.phase === 'dead');
  assert.equal(m.contact, null);
});

test('missing a straight full ball is bowled', () => {
  const m = new C.Match({ rng: seeded(5) });
  m.planBowl = function () { this.typeIndex = 0; this.aim = { x: 0, z: 1.8 }; this.aiMeter = C.METER_BEST; };
  m.gauss = () => 0;
  until(m, () => m.phase === 'dead');
  assert.equal(m.message.text, 'Bowled!');
  assert.equal(m.inn.wkts, 1);
});

test('overstepping is a no ball and is bowled again', () => {
  const m = new C.Match({ batFirst: false, rng: seeded(7) });
  until(m, () => m.t > 0.3); m.bowlKey();
  until(m, () => m.phase === 'dead'); // never pressed the release key
  assert.equal(m.inn.balls, 0);
  assert.ok(m.inn.runs >= 1);
  assert.match(m.inn.over[0], /^nb|W/);
});

test('user can steal a run, and can be run out', () => {
  const seen = new Set();
  for (let s = 1; s < 40; s++) {
    const m = new C.Match({ level: 'easy', rng: seeded(s) });
    batBall(m, 'ground', (s * 23) % 180 - 90, 0);
    until(m, () => m.phase !== 'ball');
    if (m.phase !== 'live') continue;
    m.callRun(); if (s % 2) m.callRun();
    until(m, () => m.phase === 'dead');
    seen.add(m.inn.over[0]);
  }
  assert.ok([...seen].some(x => x.includes('W')) && [...seen].some(x => /^[12]$/.test(x)), [...seen].join());
});

test('strike rotates on odd runs and at the end of an over', () => {
  const m = new C.Match({ auto: true, overs: 5, rng: seeded(11) });
  let before = null, runs = 0, checked = 0;
  for (let n = 0; n < 3e5 && m.phase !== 'break'; n++) {
    const p = m.phase; m.step();
    if (p !== 'ready' && m.phase === 'ready') {
      if (before && !before.w) { assert.equal(m.ends[0], (before.odd !== before.over) ? before.ends[1] : before.ends[0]); checked++; }
    }
    if (m.phase === 'ready') before = { ends: [...m.ends] };
    if (p !== 'dead' && m.phase === 'dead') {
      const boundary = m.message.big && !m.message.wicket;
      Object.assign(before, { w: m.message.wicket, odd: !boundary && m.message.runs % 2 === 1, over: m.overDone });
    }
  }
  assert.ok(checked > 10);
});

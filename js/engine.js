/* Cricket rules, ball physics and computer players. No DOM here, so it runs in Node for tests.
   World axes in metres: x = off side (+) / leg side (-), y = up, z = from the striker's stumps (0)
   towards the bowler's stumps (20). Everyone bats right-handed. */
const Cricket = (() => {
  const TICK = 1 / 120;
  const PITCH = 20, CONTACT_Z = 1, BOUND_Z = 10, BOUND_R = 62;
  const G = 9.8, RUNUP = 1.5, SWING = 0.13;
  const RUN_TIME = 2.35, PICKUP = 0.45, THROW = 26;
  const METER_BEST = 0.84, METER_LINE = 0.94;

  // pace m/s (slowed from real life so a person can react), swing m/s² in the air, turn m/s off the pitch
  const TYPES = [
    { id: 'fast', name: 'Fast', pace: 23, swing: 0, turn: 0, bounce: 0.6 },
    { id: 'in', name: 'Inswinger', pace: 20.5, swing: -2.6, turn: -0.4, bounce: 0.58 },
    { id: 'out', name: 'Outswinger', pace: 20.5, swing: 2.6, turn: 0.4, bounce: 0.58 },
    { id: 'off', name: 'Off break', pace: 15, swing: 0, turn: -2.0, bounce: 0.5 },
    { id: 'leg', name: 'Leg break', pace: 14.5, swing: 0, turn: 2.2, bounce: 0.5 },
    { id: 'slow', name: 'Slower ball', pace: 16, swing: 0, turn: 0, bounce: 0.54 },
  ];

  // [angle from straight (+ = off side), distance from striker]
  const FIELDS = [
    { name: 'Balanced', at: [[167, 10], [95, 27], [55, 28], [20, 30], [-20, 30], [-58, 27], [-92, 28], [-150, 45], [72, 54]] },
    { name: 'Attacking', at: [[168, 10], [157, 10.5], [125, 14], [88, 25], [50, 26], [18, 27], [-18, 27], [-60, 25], [-150, 45]] },
    { name: 'Defensive', at: [[100, 28], [48, 28], [-48, 28], [18, 63], [-18, 63], [75, 54], [-62, 56], [-145, 46], [148, 46]] },
  ];

  const LEVELS = {
    easy: { name: 'Easy', window: 1.45, pace: 0.85, bowlErr: 0.2, batErr: 0.074 },
    medium: { name: 'Medium', window: 1.1, pace: 1, bowlErr: 0.13, batErr: 0.062 },
    hard: { name: 'Hard', window: 0.85, pace: 1.12, bowlErr: 0.07, batErr: 0.052 },
  };

  const TEAMS = [
    { name: 'India', short: 'IND', shirt: '#1f6fd6', trim: '#ff9a3c' },
    { name: 'Australia', short: 'AUS', shirt: '#f4c81f', trim: '#14643c' },
    { name: 'England', short: 'ENG', shirt: '#c9283a', trim: '#16264f' },
    { name: 'Pakistan', short: 'PAK', shirt: '#17864a', trim: '#e9f5df' },
    { name: 'South Africa', short: 'SA', shirt: '#0f7a5a', trim: '#f2c230' },
    { name: 'New Zealand', short: 'NZ', shirt: '#25282d', trim: '#d9dde2' },
    { name: 'West Indies', short: 'WI', shirt: '#7d1734', trim: '#f0bd3c' },
    { name: 'Sri Lanka', short: 'SL', shirt: '#233e9b', trim: '#f3c62c' },
  ];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rad = d => d * Math.PI / 180;
  const polar = (deg, d) => ({ x: Math.sin(rad(deg)) * d, z: Math.cos(rad(deg)) * d });
  const overs = balls => `${Math.floor(balls / 6)}.${balls % 6}`;

  function flightStep(b, dt) {
    if (b.rolling) {
      const s = Math.hypot(b.vx, b.vz), k = s > 0 ? Math.max(0, s - 4.2 * dt) / s : 0;
      b.vx *= k; b.vz *= k;
    } else {
      const drag = 1 - 0.0045 * Math.hypot(b.vx, b.vy, b.vz) * dt;
      b.vx *= drag; b.vz *= drag;
      b.vy = b.vy * drag - G * dt;
    }
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    if (b.y <= 0.04 && b.vy < 0) {
      b.y = 0.04; b.bounced = true;
      if (b.vy < -1.2) { const k = b.vy < -7 ? 0.8 : 0.93; b.vy *= -0.45; b.vx *= k; b.vz *= k; }
      else { b.vy = 0; b.rolling = true; }
    }
  }
  const fromCentre = p => Math.hypot(p.x, p.z - BOUND_Z);

  /* Works out the whole delivery in advance: launch velocity that lands on the target. */
  function makeDelivery(type, tx, tz, paceScale) {
    const from = { x: 0.35, y: 2.15, z: 18.6 };
    const vz = -type.pace * paceScale, t = (tz - from.z) / vz;
    return {
      ...from, vz, ax: type.swing, type, tx, tz, bounced: false,
      vx: (tx - from.x - 0.5 * type.swing * t * t) / t,
      vy: (0.04 - from.y + 0.5 * G * t * t) / t,
    };
  }
  function deliveryStep(b, dt) {
    if (!b.bounced) b.vx += b.ax * dt;
    b.vy -= G * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    if (b.y <= 0.04 && b.vy < 0) {
      b.y = 0.04; b.vy *= -(b.bounced ? 0.4 : b.type.bounce);
      if (!b.bounced) { b.vx = b.vx * 0.8 + b.type.turn; b.vz *= 0.88; }
      b.bounced = true;
    }
  }
  /* Where and when the delivery crosses plane z. */
  function predict(b, z) {
    const c = { ...b }; let t = 0;
    while (c.z > z && t < 5) { deliveryStep(c, TICK); t += TICK; }
    return { t, x: c.x, y: c.y };
  }

  class Match {
    constructor(o = {}) {
      this.rng = o.rng || Math.random;
      this.user = o.user || TEAMS[0];
      this.opp = o.opp || TEAMS[1];
      this.maxOvers = o.overs || 2;
      this.level = LEVELS[o.level] || LEVELS.medium;
      this.auto = !!o.auto; // computer plays both sides
      this.events = [];
      this.fieldIndex = 0;
      this.aim = { x: 0.15, z: 5.5 };
      this.typeIndex = 0;
      this.innings = [];
      this.result = null;
      this.startInnings(o.batFirst !== false);
    }
    emit(type, data) { this.events.push({ type, ...data }); }
    gauss() {
      return Math.sqrt(-2 * Math.log(1 - this.rng())) * Math.cos(2 * Math.PI * this.rng());
    }
    get inn() { return this.innings[this.innings.length - 1]; }
    get target() { return this.innings.length > 1 ? this.innings[0].runs + 1 : null; }
    get striker() { return this.inn.bats[this.ends[0]]; }
    get nonStriker() { return this.inn.bats[this.ends[1]]; }
    get bowler() { return this.inn.bowls[Math.floor(this.inn.balls / 6) % 5]; }
    get humanBats() { return !this.auto && this.inn.userBats; }
    get humanBowls() { return !this.auto && !this.inn.userBats; }

    startInnings(userBats) {
      const bat = userBats ? this.user : this.opp, bowl = userBats ? this.opp : this.user;
      this.innings.push({
        userBats, team: bat, bowlTeam: bowl, runs: 0, wkts: 0, balls: 0, extras: 0, over: [], overRuns: 0,
        bats: Array.from({ length: 11 }, (_, i) => ({ no: i + 1, name: `${bat.short} ${i + 1}`, runs: 0, balls: 0, fours: 0, sixes: 0, out: null })),
        bowls: Array.from({ length: 5 }, (_, i) => ({ name: `${bowl.short} ${11 - i}`, spin: i === 2 || i === 4, balls: 0, runs: 0, wkts: 0 })),
      });
      this.ends = [0, 1];
      this.lastSpot = null;
      this.newBall();
    }
    placeField() {
      const spots = FIELDS[this.fieldIndex].at.map(([a, d]) => ({ ...polar(a, d), react: d < 16 ? 0.12 : 0.28 }));
      this.fielders = [
        { x: 0.5, z: -9, react: 0.08, keeper: true },
        { x: 0.9, z: 18, react: 0.5, bowler: true },
        ...spots,
      ].map(f => ({ ...f, hx: f.x, hz: f.z, moving: false }));
    }
    newBall() {
      if (!this.humanBowls && this.inn.balls % 6 === 0 && !this.inn.over.length) this.fieldIndex = this.pickField();
      this.placeField();
      this.phase = 'ready'; this.t = 0;
      this.ball = null; this.shot = null; this.contact = null; this.plan = null; this.hold = null;
      this.meter = 0; this.meterHit = null; this.noBall = false; this.bowled = false;
      this.run = { done: 0, active: false, t: 0, queued: false, think: 0.25 };
      this.message = null; this.caller = null;
      if (this.humanBowls) this.typeIndex = clamp(this.typeIndex, 0, TYPES.length - 1);
    }
    pickField() {
      const left = this.maxOvers * 6 - this.inn.balls;
      if (left <= 6) return 2;
      return this.inn.balls < 6 ? 1 : 0;
    }
    cycleField() {
      if (!this.humanBowls || this.phase !== 'ready') return;
      this.fieldIndex = (this.fieldIndex + 1) % FIELDS.length;
      this.placeField();
    }

    /* ---- controls ---- */
    moveAim(dx, dz) {
      if (!this.humanBowls || (this.phase !== 'ready' && this.phase !== 'runup')) return;
      this.aim.x = clamp(this.aim.x + dx, -1.1, 1.3);
      this.aim.z = clamp(this.aim.z + dz, 1.2, 11);
    }
    pickType(i) { if (this.humanBowls && this.phase === 'ready' && TYPES[i]) this.typeIndex = i; }
    bowlKey() {
      if (!this.humanBowls) return;
      if (this.phase === 'ready' && this.t > 0.25) this.startRunup();
      else if (this.phase === 'runup' && this.meterHit === null && this.t > 0.2) this.lockMeter(this.t / RUNUP);
    }
    lockMeter(m) { this.meterHit = m; this.emit('meter', { value: m }); }
    playShot(kind, angle) {
      if (!this.humanBats || this.phase !== 'ball' || this.shot || this.ball.z < CONTACT_Z) return;
      this.swing(kind, angle, predict(this.ball, CONTACT_Z).t - SWING, this.level.window);
    }
    callRun() {
      if (!this.humanBats || this.phase !== 'live') return;
      if (this.run.active) this.run.queued = true; else this.startRun();
    }

    /* ---- ball flow ---- */
    startRunup() {
      this.phase = 'runup'; this.t = 0; this.meterHit = null;
      if (!this.humanBowls) this.planBowl();
      this.emit('runup');
    }
    planBowl() {
      const spin = this.bowler.spin, r = this.rng();
      this.typeIndex = spin ? (r < 0.5 ? 3 : 4) : (r < 0.4 ? 0 : r < 0.62 ? 1 : r < 0.86 ? 2 : 5);
      this.aim = {
        x: clamp(0.18 + this.gauss() * 0.28, -0.6, 0.9),
        z: clamp((spin ? 4.4 : 5.8) + this.gauss() * 1.9, 1.5, 10),
      };
      // choose the line at the stumps, then allow for swing and spin
      const drift = predict(makeDelivery(TYPES[this.typeIndex], this.aim.x, this.aim.z, 0.98), 0).x - this.aim.x;
      this.aim.x = clamp(this.aim.x - drift, -1.1, 1.3);
      this.aiMeter = METER_BEST + this.gauss() * this.level.bowlErr * 0.45;
    }
    release() {
      const m = this.humanBowls ? (this.meterHit ?? 1.01) : this.aiMeter;
      this.noBall = m > (this.humanBowls ? METER_LINE : 1.02);
      const control = clamp(1 - Math.abs(Math.min(m, METER_LINE) - METER_BEST) / 0.5, 0, 1);
      const wild = (1 - control) * 0.75 + 0.04, type = TYPES[this.typeIndex];
      const tx = this.aim.x + this.gauss() * wild * 0.55, tz = clamp(this.aim.z + this.gauss() * wild * 2, 0.8, 12.5);
      const pace = (0.86 + 0.14 * control) * (this.humanBats ? this.level.pace : 1);
      this.ball = makeDelivery(type, tx, tz, pace);
      this.kph = Math.round(type.pace * pace * 6.1);
      this.control = control;
      this.phase = 'ball'; this.t = 0;
      this.emit('release');
      if (!this.humanBats) this.planBat();
    }
    planBat() {
      const at = predict(this.ball, CONTACT_Z), end = predict(this.ball, 0), inn = this.inn;
      const left = Math.max(1, this.maxOvers * 6 - inn.balls), wktsLeft = 10 - inn.wkts;
      const need = this.target ? (this.target - inn.runs) / left : 1.35;
      const attack = clamp(need * 0.3 + (left < 13 ? 0.15 : 0) + (wktsLeft < 4 ? -0.12 : 0), 0.15, 0.9);
      const wide = end.x > 1.1 || end.x < -0.75;
      const threat = Math.abs(end.x) < 0.25 && end.y < 0.85;
      if (wide || (!threat && at.x > 0.75 && this.rng() > attack + 0.35)) return; // leave it
      const b = this.ball;
      let hard = 0.86 + 0.3 * this.control;
      if (b.tz < 2.4) hard *= 1.25;                          // yorker
      else if (b.tz > 4 && b.tz < 7 && Math.abs(at.x) < 0.45) hard *= 1.12; // good length and line
      else if (b.tz > 9) hard *= 1.05; else hard *= 0.92;
      if (b.type.turn || b.type.swing) hard *= 1.06;
      const last = this.lastSpot;
      if (last && last.type === b.type.id && Math.hypot(last.x - b.tx, (last.z - b.tz) / 3) < 0.35) hard *= 0.78; // seen it before
      else if (last && last.type !== b.type.id) hard *= 1.06;
      this.lastSpot = { type: b.type.id, x: b.tx, z: b.tz };
      const err = this.gauss() * this.level.batErr * hard;
      let kind = 'ground';
      const r = this.rng();
      if (r < attack * 0.42) kind = 'loft';
      else if (r > 0.72 + attack * 0.4) kind = 'defend';
      // look for the biggest gap out of a few natural options
      const options = (at.x > 0.25 ? [35, 62, 85, 5, 115] : [-5, -38, -65, -85, 25, -125]).map(a => a + this.gauss() * 8);
      const gap = a => Math.min(...this.fielders.map(f => {
        const p = Math.atan2(f.x, f.z) * 180 / Math.PI, d = Math.abs(((a - p + 540) % 360) - 180);
        return d;
      }));
      const some = options.filter(() => this.rng() < 0.6);
      const angle = (some.length ? some : options).sort((a, c) => gap(c) - gap(a))[0];
      this.aiShot = { kind, angle, err, when: at.t - SWING - err };
    }
    swing(kind, angle, err, window) {
      const at = predict(this.ball, CONTACT_Z);
      if (angle === null || angle === undefined) angle = clamp(at.x * 70 - 8, -50, 65);
      this.shot = { kind, angle, err, window, t: 0, at };
      this.emit('swing');
    }
    /* Turn timing into a result when the ball reaches the bat. */
    resolveShot() {
      const s = this.shot, b = this.ball, e = Math.abs(s.err) / s.window;
      s.timing = e < 0.035 ? 'Perfect' : e < 0.075 ? 'Good' : s.err > 0 ? 'Early' : 'Late';
      const reach = b.x > -1 && b.x < 1.25;
      const limit = s.kind === 'defend' ? 0.2 : 0.15;
      if (!reach || e > limit) { this.emit('miss'); return; }
      const side = clamp(-s.err * 260, -28, 28);
      let angle = s.angle + side, power, vy;
      // playing across the line or reaching for the ball costs power
      const across = clamp(b.x > 0.35 ? (-s.angle - 10) / 90 : b.x < -0.1 ? (s.angle - 10) / 90 : 0, 0, 1) * 0.35;
      if (s.kind === 'defend') {
        power = 4 + this.rng() * 4; vy = -1; angle = angle * 0.6;
      } else if (e > 0.115) { // edge
        s.timing = 'Edged';
        const thin = this.rng() < 0.6;
        angle = thin ? 172 - this.rng() * 32 : -150 + this.rng() * 60;
        power = 12 + this.rng() * 6; vy = thin ? 1.5 + this.rng() * 2.5 : -1;
      } else {
        const q = (e < 0.035 ? 1 : e < 0.075 ? 0.87 : 0.64) * (1 - across);
        if (s.kind === 'loft') {
          power = 27.5 * q * (0.95 + this.rng() * 0.08);
          const lift = rad(e < 0.075 ? 36 + this.rng() * 5 : 45 + this.rng() * 12);
          vy = Math.sin(lift) * power; power *= Math.cos(lift);
        } else {
          power = 27 * q * (0.92 + this.rng() * 0.1);
          vy = e > 0.075 && this.rng() < 0.3 ? 4 + this.rng() * 3 : -1 + this.rng() * 2;
        }
      }
      const d = polar(angle, power);
      this.ball = { x: b.x, y: Math.max(0.1, b.y), z: b.z, vx: d.x, vy, vz: d.z, bounced: false, rolling: false };
      this.contact = { timing: s.timing, power };
      this.phase = 'live'; this.t = 0;
      this.path = [];
      this.makePlan();
      this.emit('hit', { power, loft: s.kind === 'loft', edge: s.timing === 'Edged' });
    }
    /* Look ahead along the ball's path and send whoever can reach it first. */
    makePlan() {
      const c = { ...this.ball }; let t = 0, best = null, near = null, nearD = 1e9;
      while (t < 20 && !best) {
        for (let k = 0; k < 4; k++) { flightStep(c, TICK); t += TICK; }
        if (fromCentre(c) >= BOUND_R) break;
        for (const f of this.fielders) {
          const d = Math.hypot(c.x - f.x, c.z - f.z), late = d - 0.8 - 6.4 * Math.max(0, t - f.react);
          if (c.y < 2.35 && late <= 0 && (!best || late < best.late)) best = { f, late, t, x: c.x, y: c.y, z: c.z, air: !c.bounced };
          if (d < nearD) { nearD = d; near = f; }
        }
      }
      if (!best) { this.plan = { rope: true, f: near, x: c.x, z: c.z, t }; return; }
      const end = best.z > PITCH / 2 ? 1 : 0;
      best.end = end;
      best.arrive = best.t + PICKUP + Math.hypot(best.x, best.z - end * PITCH) / THROW;
      this.plan = best;
      this.plan.start = this.t; this.plan.arrive += this.t; this.plan.t += this.t;
    }
    /* Seconds to spare if the batters set off now; null when there is nothing to judge. */
    runMargin() {
      if (this.phase !== 'live' || !this.plan || this.plan.rope) return null;
      const left = this.run.active ? (1 - this.run.t) * RUN_TIME : 0;
      return this.plan.arrive - this.t - left - RUN_TIME;
    }
    startRun() { this.run.active = true; this.run.t = 0; this.run.queued = false; this.emit('run'); }

    step() {
      if (this.result || this.phase === 'break') return;
      const dt = TICK;
      this.t += dt;
      if (this.shot) this.shot.t += dt;
      this['do_' + this.phase](dt);
    }
    do_ready() { if (!this.humanBowls && this.t > (this.humanBats ? 1.1 : 0.7)) this.startRunup(); }
    do_runup() {
      this.meter = Math.min(1, this.t / RUNUP);
      if (this.t >= RUNUP) this.release();
    }
    do_ball(dt) {
      const b = this.ball, z0 = b.z, x0 = b.x, y0 = b.y;
      if (this.aiShot && this.t >= this.aiShot.when) {
        const a = this.aiShot; this.aiShot = null;
        if (!this.shot) this.swing(a.kind, a.angle, a.err, 1);
      }
      deliveryStep(b, dt);
      if (!this.pitched && b.bounced) { this.pitched = true; this.emit('bounce'); }
      if (z0 > CONTACT_Z && b.z <= CONTACT_Z) {
        // a computer shot timed too late to have started yet still counts as a late swing
        if (this.aiShot) { const a = this.aiShot; this.swing(a.kind, a.angle, a.err, 1); this.aiShot = null; }
        if (this.shot) { this.resolveShot(); if (this.phase !== 'ball') return; }
      }
      if (z0 > 0 && b.z <= 0) {
        const k = z0 / (z0 - b.z), x = x0 + (b.x - x0) * k, y = y0 + (b.y - y0) * k;
        if (Math.abs(x) < 0.155 && y < 0.76) {
          this.bowled = true;
          b.vz *= 0.3; b.vx += 0.6; b.vy = 1.5;
          this.emit('stumps');
          if (this.noBall) return this.finish({ runs: 0 });
          return this.finish({ wicket: 'bowled', who: this.ends[0] });
        }
        this.wide = !this.noBall && (x > 1.1 || x < -0.75);
      }
      if (b.z < -8.5) { b.vx = b.vy = b.vz = 0; this.finish({ runs: 0, wide: this.wide }); }
    }
    do_live(dt) {
      const b = this.ball, p = this.plan, r = this.run;
      // fielders
      for (const f of this.fielders) {
        let tx = f.hx, tz = f.hz;
        if (f === p.f) { tx = p.x; tz = p.z; }
        else if (f.keeper) { tx = 0.4; tz = -1.2; }
        else if (f.bowler) { tx = 0.5; tz = 21; }
        const d = Math.hypot(tx - f.x, tz - f.z), go = 6.6 * dt;
        f.moving = d > 0.7 && this.t > f.react && !(f === p.f && this.hold);
        if (f.moving) { f.x += (tx - f.x) / d * go; f.z += (tz - f.z) / d * go; }
      }
      // running between the wickets
      if (r.active) {
        r.t += dt / RUN_TIME;
        if (r.t >= 1) {
          r.done++; r.active = false; r.t = 0; r.think = this.t + 0.05;
          this.ends.reverse();
          if (r.queued) this.startRun();
        }
      } else if (!this.humanBats && this.t > r.think && !(p.air && !this.hold)) {
        const m = this.runMargin();
        if (m !== null && m > 0.3 + this.gauss() * 0.22) this.startRun();
        r.think = 1e9;
      }
      // ball
      if (!this.hold) {
        flightStep(b, dt);
        if (!p.rope && this.t >= p.t) {
          if (p.air) {
            const speed = Math.hypot(b.vx, b.vy, b.vz);
            const chance = clamp(0.97 - Math.max(0, speed - 17) * 0.03 - (this.t < 0.6 ? 0.12 : 0), 0.35, 0.97);
            if (this.rng() < chance && !this.noBall) {
              this.hold = { t: this.t }; b.vx = b.vy = b.vz = 0;
              return this.finish({ wicket: p.f.keeper ? 'caught behind' : 'caught', who: this.shotBatter() });
            }
            if (!this.noBall) this.emit('drop');
            b.vx *= 0.15; b.vz *= 0.15; b.vy = 0; b.bounced = true;
            p.f.react = this.t + 0.5;
            this.replan(); return;
          }
          this.hold = { t: this.t, x: b.x, y: 1.4, z: b.z };
          this.emit('field');
        }
        if (fromCentre(b) >= BOUND_R) {
          this.ends = this.ends0();
          return this.finish({ runs: b.bounced ? 4 : 6, boundary: true });
        }
        return;
      }
      // throw
      const h = this.hold, start = h.t + PICKUP;
      if (this.t < start) { b.x = h.x; b.z = h.z; b.y = Math.min(1.6, b.y + dt * 4); return; }
      const k = clamp((this.t - start) / Math.max(0.05, p.arrive - start), 0, 1), dist = Math.hypot(h.x, h.z - p.end * PITCH);
      b.x = h.x * (1 - k); b.z = h.z + (p.end * PITCH - h.z) * k;
      b.y = 1.6 + (0.5 - 1.6) * k + Math.sin(k * Math.PI) * dist * 0.07;
      if (k >= 1) {
        if (r.active) {
          this.emit('stumps'); this.brokenEnd = p.end;
          const out = this.ends[1 - p.end]; // the batter running to that end
          return this.finish({ runs: r.done, wicket: 'run out', who: out, outEnd: p.end });
        }
        this.finish({ runs: r.done });
      }
    }
    /* makePlan works from time 0 of the shot; after a dropped catch restart relative to now. */
    replan() {
      const t = this.t, saved = this.fielders.map(f => f.react);
      this.fielders.forEach(f => { f.react = Math.max(0, f.react - t); });
      this.makePlan();
      this.fielders.forEach((f, i) => { f.react = saved[i]; });
      this.run.think = t + 0.1;
    }
    shotBatter() { return this.ends0()[0]; }
    ends0() { return this.run.done % 2 ? [...this.ends].reverse() : [...this.ends]; }

    /* ---- scoring ---- */
    finish({ runs = 0, wicket = null, who, wide = false, boundary = false, outEnd }) {
      const inn = this.inn, bowler = this.bowler, bat = inn.bats[this.shotBatter()];
      if (wicket && wicket !== 'run out') { this.ends = this.ends0(); runs = 0; }
      const extra = wide || this.noBall ? 1 : 0, legal = !extra;
      inn.runs += runs + extra; inn.extras += extra; inn.overRuns += runs + extra;
      bowler.runs += runs + extra;
      bat.runs += runs;
      if (!wide) bat.balls++;
      if (boundary) runs === 4 ? bat.fours++ : bat.sixes++;
      if (legal) { inn.balls++; bowler.balls++; }
      let mark = wicket ? (runs ? `${runs}W` : 'W') : wide ? 'wd' : this.noBall ? (runs ? `nb${runs}` : 'nb') : String(runs || '•');
      if (wicket) {
        inn.wkts++; inn.bats[who].out = wicket;
        if (wicket !== 'run out') bowler.wkts++;
        const next = Math.max(...this.ends) + 1;
        if (inn.wkts < 10) {
          if (wicket === 'run out') { const stay = this.ends.find(i => i !== who); this.ends = outEnd === 0 ? [next, stay] : [stay, next]; }
          else this.ends[0] = next;
        }
      }
      inn.over.push(mark);
      const word = wicket ? { bowled: 'Bowled!', caught: 'Caught!', 'caught behind': 'Caught behind!', 'run out': 'Run out!' }[wicket]
        : runs === 6 && boundary ? 'Six!' : boundary ? 'Four!' : wide ? 'Wide' : this.noBall ? 'No ball'
          : runs ? `${runs} run${runs > 1 ? 's' : ''}` : 'No run';
      this.message = { text: word, big: !!(wicket || boundary), wicket: !!wicket, runs };
      this.lastWicket = wicket ? inn.bats[who] : null;
      this.emit('result', { runs, wicket, boundary, wide, noBall: this.noBall });
      this.overDone = legal && inn.balls % 6 === 0;
      this.phase = 'dead'; this.t = 0;
      this.pause = wicket || boundary ? 2.4 : 1.3;
    }
    do_dead(dt) {
      const b = this.ball;
      if (this.bowled || (this.message.big && !this.message.wicket)) flightStep(b, dt); // let it run on
      if (this.t < this.pause) return;
      this.aiShot = null; this.pitched = false; this.wide = false; this.brokenEnd = undefined;
      const inn = this.inn;
      if (this.target && inn.runs >= this.target) return this.end();
      if (inn.wkts >= 10 || inn.balls >= this.maxOvers * 6) {
        if (this.innings.length === 1) { this.phase = 'break'; this.emit('break'); return; }
        return this.end();
      }
      if (this.overDone) { this.ends.reverse(); inn.over = []; inn.overRuns = 0; }
      this.newBall();
      if (this.overDone) this.emit('over');
      this.overDone = false;
    }
    nextInnings() { if (this.phase === 'break') { this.overDone = false; this.startInnings(!this.inn.userBats); } }
    end() {
      const [a, b] = this.innings, diff = a.runs - b.runs;
      const s = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
      this.result = diff === 0 ? { tie: true, text: 'Match tied' }
        : diff > 0 ? { userWon: a.userBats, text: `${a.team.name} won by ${s(diff, 'run')}` }
          : { userWon: b.userBats, text: `${b.team.name} won by ${s(10 - b.wkts, 'wicket')}` };
      this.phase = 'over'; this.emit('end');
    }
  }

  return { Match, TYPES, FIELDS, LEVELS, TEAMS, TICK, PITCH, CONTACT_Z, BOUND_Z, BOUND_R, RUNUP, SWING, METER_BEST, METER_LINE, clamp, overs, predict, makeDelivery, flightStep };
})();
if (typeof module !== 'undefined') module.exports = Cricket;

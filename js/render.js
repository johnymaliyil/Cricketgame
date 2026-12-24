/* Draws the match on a canvas: a small pinhole camera, billboarded players and a stadium. */
class Renderer {
  constructor(canvas) {
    this.cv = canvas; this.c = canvas.getContext('2d');
    this.cam = { x: 30, y: 16, z: -38, tx: 0, ty: 0, tz: 12, zoom: 1.1 };
    this.trail = [];
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const shirts = ['#f3ead2', '#d8433f', '#2f6fc4', '#f0b83a', '#f7f7f2', '#3a8f62', '#e67a35', '#29324a'];
    this.crowd = Array.from({ length: 48 }, (_, s) => Array.from({ length: 70 }, () => {
      const a = (s + rnd()) / 48 * Math.PI * 2, k = Math.floor(rnd() * 11) / 11;
      return { a, k, col: shirts[Math.floor(rnd() * shirts.length)], hop: rnd() * 6 };
    }));
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }
  resize() {
    const r = this.cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.cv.width = Math.round(this.w * d); this.cv.height = Math.round(this.h * d);
    this.c.setTransform(d, 0, 0, d, 0, 0);
  }

  /* ---- camera ---- */
  aim(m, dt, snap) {
    let g;
    const side = m && (m.auto || m.inn.userBats) ? 1 : -1;
    if (!m) { const a = performance.now() / 22000; g = { x: Math.sin(a) * 44, y: 17, z: 10 - Math.cos(a) * 44, tx: 0, ty: 0, tz: 10, zoom: 1.1 }; }
    else if (m.contact && m.ball) {
      const b = m.ball, bx = Math.max(-62, Math.min(62, b.x));
      g = side > 0
        ? { x: bx * 0.45, y: 15, z: b.z < 0 ? -27 + b.z * 0.9 : -27 + b.z * 0.45, tx: bx * 0.85, ty: 1, tz: b.z * 0.85 + 4, zoom: 1.35 }
        : { x: bx * 0.45, y: 15, z: b.z > 20 ? 47 + (b.z - 20) * 0.9 : 47 - (20 - b.z) * 0.45, tx: bx * 0.85, ty: 1, tz: b.z * 0.85 - 1, zoom: 1.35 };
    } else g = side > 0
      ? { x: 0.25, y: 2.75, z: -6.2, tx: 0.1, ty: 0.75, tz: 9, zoom: 1.5 }
      : { x: -0.5, y: 4.1, z: 34, tx: 0, ty: 0.9, tz: 3, zoom: 2.7 };
    if (side !== this.side && m) { snap = true; this.side = side; }
    const near = m && !m.contact, k = snap ? 1 : 1 - Math.exp(-dt * (near ? 7 : 3.2));
    for (const i in g) this.cam[i] += (g[i] - this.cam[i]) * k;
    const c = this.cam, fx = c.tx - c.x, fy = c.ty - c.y, fz = c.tz - c.z, n = Math.hypot(fx, fy, fz), h = Math.hypot(fx, fz);
    this.f = [fx / n, fy / n, fz / n];
    this.r = [fz / h, 0, -fx / h];
    this.u = [-this.f[1] * this.f[0] / (h / n), h / n, -this.f[1] * this.f[2] / (h / n)];
    this.focal = Math.min(this.h, this.w * 0.8) * c.zoom;
    this.flip = this.r[0] >= 0 ? 1 : -1;
  }
  view(x, y, z) {
    const c = this.cam, a = x - c.x, b = y - c.y, d = z - c.z, { r, u, f } = this;
    return [a * r[0] + d * r[2], a * u[0] + b * u[1] + d * u[2], a * f[0] + b * f[1] + d * f[2]];
  }
  scr(v) { const s = this.focal / v[2]; return [this.w / 2 + v[0] * s, this.h * 0.5 - v[1] * s, s]; }
  at(x, y, z) { const v = this.view(x, y, z); return v[2] < 0.3 ? null : this.scr(v); }
  /* Fills a world-space polygon, clipped against the near plane. */
  poly(pts, fill) {
    const v = pts.map(p => this.view(...p)), out = [], N = 0.3;
    v.forEach((a, i) => {
      const b = v[(i + 1) % v.length];
      if (a[2] >= N) out.push(a);
      if ((a[2] >= N) !== (b[2] >= N)) { const k = (N - a[2]) / (b[2] - a[2]); out.push(a.map((q, j) => q + (b[j] - q) * k)); }
    });
    if (out.length < 3) return;
    const c = this.c; c.beginPath();
    out.forEach((p, i) => { const s = this.scr(p); i ? c.lineTo(s[0], s[1]) : c.moveTo(s[0], s[1]); });
    c.closePath(); c.fillStyle = fill; c.fill();
  }
  flat(x1, z1, x2, z2, fill) { this.poly([[x1, 0, z1], [x2, 0, z1], [x2, 0, z2], [x1, 0, z2]], fill); }

  /* ---- scenery ---- */
  scene(m) {
    const c = this.c, hz = this.at(this.cam.x + this.f[0] * 900, 0, this.cam.z + this.f[2] * 900), y = hz ? hz[1] : 0;
    const sky = c.createLinearGradient(0, Math.min(0, y - this.h), 0, y);
    sky.addColorStop(0, '#2f86cf'); sky.addColorStop(0.65, '#8cc6ea'); sky.addColorStop(1, '#fde3b4');
    c.fillStyle = sky; c.fillRect(0, 0, this.w, this.h);
    c.fillStyle = '#2f6b35'; c.fillRect(0, Math.max(0, y), this.w, this.h);
    this.stands(m);
    // mown outfield
    const R = 66, Z = Cricket.BOUND_Z, W = 6;
    for (let z = -R; z < R; z += W) {
      const pts = [];
      for (let i = 0; i <= 5; i++) { const q = z + W * i / 5; pts.push([Math.sqrt(Math.max(0, R * R - q * q)), 0, Z + q]); }
      for (let i = 5; i >= 0; i--) { const q = z + W * i / 5; pts.push([-Math.sqrt(Math.max(0, R * R - q * q)), 0, Z + q]); }
      this.poly(pts, Math.round((z + R) / W) % 2 ? '#4a9a41' : '#57aa49');
    }
    // rope and inner ring
    for (let i = 0; i < 120; i++) {
      const a = i / 120 * Math.PI * 2, b = (i + 1) / 120 * Math.PI * 2, r = Cricket.BOUND_R;
      this.poly([[Math.sin(a) * r, 0.02, Z + Math.cos(a) * r], [Math.sin(b) * r, 0.02, Z + Math.cos(b) * r], [Math.sin(b) * (r + 0.5), 0.02, Z + Math.cos(b) * (r + 0.5)], [Math.sin(a) * (r + 0.5), 0.02, Z + Math.cos(a) * (r + 0.5)]], '#fffdf3');
      if (i % 3 === 0) { const p = this.at(Math.sin(a) * 29, 0, Z + Math.cos(a) * 29); if (p) { c.fillStyle = '#ffffffa0'; c.fillRect(p[0] - 1.5, p[1] - 0.7, 3, 1.5); } }
    }
    // pitch
    this.flat(-1.75, -2.6, 1.75, 22.6, '#c9ae74');
    this.flat(-0.9, 1.5, 0.9, 18.5, '#d6be88');
    this.flat(-0.5, 3.5, 0.6, 7.5, '#c4a566');
    const L = '#fffef5', t = 0.06;
    for (const [e, s] of [[0, 1], [20, -1]]) {
      this.flat(-1.5, e - t / 2, 1.5, e + t / 2, L);
      this.flat(-1.75, e + s * 1.22 - t / 2, 1.75, e + s * 1.22 + t / 2, L);
      for (const x of [-1.32, 1.32]) this.flat(x - t / 2, e - s * 1.2, x + t / 2, e + s * 1.22, L);
    }
  }
  stands(m) {
    const N = 48, Z = Cricket.BOUND_Z, c = this.c, cheer = m && m.message && m.message.big && m.phase === 'dead', now = performance.now() / 1000;
    const tiers = [[67, 0, 67.2, 1.3, null], [68, 1.3, 82, 8.5, '#5d7488'], [84, 10.5, 97, 19, '#6d8497']];
    const ads = ['#c4202f', '#f6f3e6', '#1d4f91', '#f1d58a'];
    const segs = [];
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2, b = (i + 1) / N * Math.PI * 2, q = (a + b) / 2;
      const nx = Math.sin(q), nz = Math.cos(q), d = (this.cam.x - nx * 67) * -nx + (this.cam.z - Z - nz * 67) * -nz;
      if (d < 0) continue; // seen from behind
      const v = this.view(nx * 80, 5, Z + nz * 80);
      if (v[2] > 0) segs.push({ i, a, b, d: v[2], q });
    }
    segs.sort((s, t) => t.d - s.d);
    const P = (a, r, y) => [Math.sin(a) * r, y, Z + Math.cos(a) * r];
    for (const s of segs) this.poly([P(s.a, 97, 0), P(s.b, 97, 0), P(s.b, 97, 21), P(s.a, 97, 21)], '#47586b'); // back walls first
    for (const s of segs) {
      const sight = Math.abs(Math.sin(s.q)) < 0.09; // sight screens behind both ends
      const shade = Math.sin(s.q) > 0.2;
      for (const [r1, y1, r2, y2, col] of tiers.slice(1).reverse())
        this.poly([P(s.a, r1, y1), P(s.b, r1, y1), P(s.b, r2, y2), P(s.a, r2, y2)], shade ? '#506579' : col);
      this.poly([P(s.a, 84, 8.5), P(s.b, 84, 8.5), P(s.b, 84, 10.5), P(s.a, 84, 10.5)], '#eef1ee');
      for (const p of this.crowd[s.i]) {
        const up = p.hop > 2, r = up ? 84 + p.k * 13 : 68 + p.k * 14, y = up ? 10.5 + p.k * 8.5 : 1.3 + p.k * 7.2;
        const o = this.at(Math.sin(p.a) * r, y + 0.7 + (cheer ? Math.abs(Math.sin(now * 7 + p.hop * 3)) * 0.8 : 0), Z + Math.cos(p.a) * r);
        if (!o || o[0] < -5 || o[0] > this.w + 5) continue;
        const z = Math.max(1.5, o[2] * 0.75);
        c.fillStyle = p.col; c.fillRect(o[0] - z / 2, o[1], z, z * 1.1);
        c.fillStyle = '#8a5a3c'; c.fillRect(o[0] - z * 0.25, o[1] - z * 0.5, z * 0.5, z * 0.5);
      }
      this.poly([P(s.a, 88, 23), P(s.b, 88, 23), P(s.b, 100, 21.5), P(s.a, 100, 21.5)], s.i % 2 ? '#f4efe0' : '#e3dcc8');
      this.poly([P(s.a, 67, 0), P(s.b, 67, 0), P(s.b, 67, 1.5), P(s.a, 67, 1.5)], ads[s.i % 4]);
      if (sight) this.poly([P(s.a, 66.5, 0), P(s.b, 66.5, 0), P(s.b, 66.5, 5.5), P(s.a, 66.5, 5.5)], '#fbfbf7');
    }
  }

  /* ---- players ---- */
  shadow(x, z, w) {
    this.poly(Array.from({ length: 10 }, (_, i) => { const a = i / 10 * Math.PI * 2; return [x + 0.35 + Math.cos(a) * w * 1.5, 0.01, z + Math.sin(a) * w * 0.7]; }), '#0b2a1466');
  }
  /* pose: hands and feet in metres relative to the body, before facing is applied */
  man(x, z, pose, kit, dir = 1) {
    const o = this.at(x, 0, z); if (!o) return;
    const c = this.c, s = o[2], X = u => o[0] + u * s * dir, Y = v => o[1] - v * s * (this.cam.y > 8 ? 0.94 : 1);
    if (o[0] < -80 || o[0] > this.w + 80) return;
    const lean = pose.lean || 0, dip = pose.dip || 0;
    const hip = [0, 0.92 - dip], neck = [lean, 1.45 - dip];
    const limb = (a, b, bend, w, col) => {
      c.strokeStyle = col; c.lineWidth = Math.max(1, w * s); c.beginPath(); c.moveTo(X(a[0]), Y(a[1]));
      c.lineTo(X((a[0] + b[0]) / 2 + bend), Y((a[1] + b[1]) / 2)); c.lineTo(X(b[0]), Y(b[1])); c.stroke();
    };
    c.lineCap = c.lineJoin = 'round';
    const skin = kit.skin || '#a56b45', dark = kit.shirt;
    const bat = () => {
      if (!pose.bat) return;
      const h = pose.hands[0], a = pose.bat, dx = Math.sin(a), dy = -Math.cos(a);
      c.lineCap = 'butt';
      c.strokeStyle = '#3a2a20'; c.lineWidth = 0.045 * s; c.beginPath(); c.moveTo(X(h[0] - dx * 0.1), Y(h[1] - dy * 0.1)); c.lineTo(X(h[0] + dx * 0.25), Y(h[1] + dy * 0.25)); c.stroke();
      c.strokeStyle = '#ead09a'; c.lineWidth = 0.125 * s; c.beginPath(); c.moveTo(X(h[0] + dx * 0.22), Y(h[1] + dy * 0.22)); c.lineTo(X(h[0] + dx * 0.84), Y(h[1] + dy * 0.84)); c.stroke();
      c.strokeStyle = '#c4a264'; c.lineWidth = 0.03 * s; c.beginPath(); c.moveTo(X(h[0] + dx * 0.22), Y(h[1] + dy * 0.22)); c.lineTo(X(h[0] + dx * 0.84), Y(h[1] + dy * 0.84)); c.stroke();
      c.lineCap = 'round';
    };
    limb([neck[0], neck[1] - 0.05], pose.hands[1], -0.06, 0.1, skin);
    if (pose.batBehind) bat();
    pose.feet.forEach((f, i) => {
      limb([hip[0] + (i ? -0.08 : 0.08), hip[1]], f, pose.knee ?? 0.05, 0.17, kit.trouser || kit.shirt);
      if (kit.pads) { c.strokeStyle = '#f7f5ea'; c.lineWidth = 0.2 * s; c.beginPath(); c.moveTo(X(f[0] * 0.75 + 0.04), Y(0.55 - dip * 0.5)); c.lineTo(X(f[0]), Y(f[1] + 0.1)); c.stroke(); }
      c.strokeStyle = '#fbfaf4'; c.lineWidth = Math.max(1, 0.1 * s); c.beginPath(); c.moveTo(X(f[0] - 0.02), Y(f[1] + 0.04)); c.lineTo(X(f[0] + 0.13), Y(f[1] + 0.04)); c.stroke();
    });
    c.strokeStyle = dark; c.lineWidth = 0.36 * s; c.beginPath(); c.moveTo(X(hip[0]), Y(hip[1] + 0.12)); c.lineTo(X(neck[0]), Y(neck[1] - 0.14)); c.stroke();
    c.strokeStyle = kit.trim; c.lineWidth = 0.07 * s; c.beginPath(); c.moveTo(X(hip[0] - 0.17), Y(hip[1] + 0.16)); c.lineTo(X(hip[0] + 0.17), Y(hip[1] + 0.16)); c.stroke();
    if (kit.no && s > 45) { c.save(); c.fillStyle = kit.trim; c.font = `700 ${0.27 * s}px "Barlow Condensed",sans-serif`; c.textAlign = 'center'; c.fillText(kit.no, X(neck[0] * 0.6), Y(neck[1] - 0.33)); c.restore(); }
    const hd = [neck[0] * 1.25 + 0.02, neck[1] + 0.2];
    c.fillStyle = skin; c.beginPath(); c.arc(X(hd[0]), Y(hd[1]), 0.125 * s, 0, 7); c.fill();
    c.fillStyle = kit.hat || kit.shirt; c.beginPath(); c.arc(X(hd[0]), Y(hd[1] + 0.03), 0.145 * s, Math.PI, 0); c.fill();
    c.fillRect(X(hd[0]) + (dir > 0 ? 0 : -0.24 * s), Y(hd[1] + 0.05), 0.24 * s, 0.04 * s);
    if (kit.pads) { c.fillStyle = kit.shirt; c.beginPath(); c.arc(X(hd[0] - 0.02), Y(hd[1] - 0.01), 0.14 * s, dir > 0 ? 1.6 : -1.5, dir > 0 ? 4.8 : 1.6); c.fill(); }
    limb([neck[0], neck[1] - 0.05], pose.hands[0], 0.04, 0.115, dark);
    c.fillStyle = kit.pads ? '#f7f5ea' : skin; for (const h of pose.hands) { c.beginPath(); c.arc(X(h[0]), Y(h[1]), 0.065 * s, 0, 7); c.fill(); }
    if (!pose.batBehind) bat();
  }
  runPose(t, bat) {
    const k = Math.sin(t * 13), l = Math.cos(t * 13);
    return { feet: [[k * 0.36, Math.max(0, l) * 0.25], [-k * 0.36, Math.max(0, -l) * 0.25]], hands: [[-k * 0.3 + 0.12, 1.1], [k * 0.3 + 0.12, 1.1]], lean: 0.12, knee: 0.1, bat: bat ? 1.3 : 0 };
  }
  stumps(z, broken, t) {
    const c = this.c, o = this.at(0, 0, z); if (!o) return;
    const s = o[2], f = this.flip; c.lineCap = 'round';
    [-0.1, 0, 0.1].forEach((x, i) => {
      const fall = broken ? Math.min(1, t * 4) * [0.9, 0.35, -0.7][i] : 0, a = this.at(x, 0, z), b = this.at(x + Math.sin(fall) * 0.72 * f, Math.cos(fall) * 0.72, z);
      if (!a || !b) return;
      c.strokeStyle = '#8f6a2f'; c.lineWidth = Math.max(1.4, 0.055 * s); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      c.strokeStyle = '#f7dfa2'; c.lineWidth = Math.max(1, 0.032 * s); c.stroke();
    });
    for (const d of [-1, 1]) {
      const y = broken ? Math.max(0.03, 0.74 + 2.6 * t - 4.9 * t * t) : 0.74, x = d * 0.052 + (broken ? d * Math.min(t, 0.7) * 0.9 : 0), p = this.at(x, y, z);
      if (p) { c.strokeStyle = '#f7dfa2'; c.lineWidth = Math.max(1, 0.035 * s); c.beginPath(); c.moveTo(p[0] - 0.05 * s, p[1]); c.lineTo(p[0] + 0.05 * s, p[1] + (broken ? 0.03 * s : 0)); c.stroke(); }
    }
  }

  batterPose(m) {
    const idle = { feet: [[0.2, 0], [-0.2, 0]], hands: [[0.26, 0.86], [0.2, 0.93]], bat: 0.12, lean: 0.12, dip: 0.08 };
    if (m.phase === 'ready' || (m.phase === 'runup' && m.t < 1)) { idle.bat += Math.max(0, Math.sin(m.t * 9)) * 0.12; return idle; }
    const sh = m.shot, back = { ...idle, hands: [[0.12, 1.12], [0.08, 1.06]], bat: -2.5, batBehind: true };
    if (!sh) return m.phase === 'runup' || m.phase === 'ball' ? back : idle;
    const mix = (a, b, k) => a + (b - a) * k, S = Cricket.SWING, leg = (sh.angle ?? 0) < 0;
    const dx = Math.max(0.15, sh.at.x - this.bx), hit = { hand: [dx * 0.45 + 0.1, Math.max(0.75, sh.at.y + 0.35)] };
    hit.bat = Math.atan2(dx - hit.hand[0], hit.hand[1] - sh.at.y);
    if (sh.kind === 'defend') {
      const k = Math.min(1, sh.t / S), h = [mix(0.12, hit.hand[0], k), mix(1.12, hit.hand[1], k)];
      return { ...idle, hands: [h, [h[0] - 0.05, h[1] + 0.07]], bat: mix(-2.5, hit.bat, k) || 0.01 };
    }
    let h, a;
    if (sh.t < S) { const k = sh.t / S; h = [mix(0.12, hit.hand[0], k), mix(1.12, hit.hand[1], k)]; a = mix(-2.5, hit.bat, k); }
    else { const k = Math.min(1, (sh.t - S) / 0.16), up = sh.kind === 'loft' ? 1.7 : 1.35; h = [mix(hit.hand[0], leg ? -0.05 : 0.35, k), mix(hit.hand[1], up, k)]; a = mix(hit.bat, leg ? 4.1 : 2.9, k); }
    return { feet: [[0.34, 0], [-0.24, 0]], hands: [h, [h[0] - 0.05, h[1] + 0.05]], bat: a || 0.01, lean: 0.16, dip: 0.05, batBehind: a > 3.4 };
  }

  actors(m) {
    const list = [], T = m.inn.team, F = m.inn.bowlTeam, now = m.t, f = this.flip;
    const skins = ['#a56b45', '#c98f63', '#7b4a2d', '#dba77c', '#8e5a38'];
    const add = (x, z, draw, w = 0.3) => list.push({ d: this.view(x, 1, z)[2], x, z, draw, w });
    const field = (i, no) => ({ shirt: F.shirt, trim: F.trim, skin: skins[i % 5], no });
    const live = m.phase === 'live' || (m.phase === 'dead' && m.contact);

    m.fielders.forEach((p, i) => {
      if (p.bowler && !live) return;
      if (p.keeper && !m.contact && this.side > 0) return; // would block the batting camera
      const kit = field(i, 0), holding = m.hold && m.plan.f === p, tx = m.ball ? m.ball.x - p.x : -p.x;
      const pose = p.moving && m.phase === 'live' ? this.runPose(now + i, false)
        : holding && m.message && m.message.wicket ? { feet: [[0.2, 0], [-0.2, 0]], hands: [[0.3, 1.95], [-0.25, 1.95]] }
          : p.keeper ? { feet: [[0.25, 0], [-0.25, 0]], hands: [[0.14, 0.55], [0, 0.55]], dip: 0.35, lean: 0.1 }
            : { feet: [[0.22, 0], [-0.22, 0]], hands: [[0.25, 0.75], [0.12, 0.72]], dip: 0.12, lean: 0.14 };
      add(p.x, p.z, () => this.man(p.x, p.z, pose, kit, (tx * f >= 0 ? 1 : -1)));
    });

    if (!live) { // bowler: run-up, gather, delivery stride, follow-through
      const R = Cricket.RUNUP; let z = 30, pose = { feet: [[0.12, 0], [-0.12, 0]], hands: [[0.18, 1.05], [0.05, 1]] }, x = 0.8;
      if (m.phase === 'runup') {
        const k = m.t / R; z = 30 - 10.8 * k;
        pose = k < 0.82 ? this.runPose(m.t, false) : { feet: [[0.4, 0], [-0.4, 0.12]], hands: [this.armAt((k - 0.82) / 0.18 * 3.4 - 0.6), [0.45, 1.5 - (k - 0.82) * 3]], lean: 0.05 };
      } else if (m.phase === 'ball' || m.phase === 'dead') {
        const k = m.phase === 'dead' ? 1 : Math.min(1, m.t / 0.5); z = 19.2 - k * 1.6; x = 0.8 + k * 0.5;
        pose = k < 0.7 ? { feet: [[0.38, 0], [-0.3, 0.3]], hands: [this.armAt(2.8 + k * 3), [-0.2, 1]], lean: 0.25 } : { feet: [[0.2, 0], [-0.2, 0]], hands: [[0.3, 0.9], [0, 0.9]], lean: 0.1 };
        if (m.message && m.message.wicket) pose = { feet: [[0.25, 0], [-0.25, 0]], hands: [[0.45, 1.95], [-0.4, 1.95]] };
      }
      const kit = field(3, m.bowler.name.split(' ')[1]);
      add(x, z, () => {
        this.man(x, z, pose, kit, f);
        if (m.phase === 'runup' || m.phase === 'ready') this.ballAt(x + pose.hands[0][0], pose.hands[0][1] + 0.05, z);
      });
    }

    // batters
    const r = m.run, going = live && r.active, k = r.t, kit = i => ({ shirt: T.shirt, trim: T.trim, skin: skins[(i + 2) % 5], pads: true, no: String(i + 1) });
    const [a, b] = m.ends;
    const sx = m.shot ? Math.max(-1.05, Math.min(-0.2, m.shot.at.x - 0.75)) : -0.6;
    if (m.phase === 'ready') this.bx = -0.6; else if (!m.contact || m.t < 0.05) this.bx += (sx - this.bx) * 0.25;
    if (going) {
      add(-0.95, 1 + 18 * k, () => this.man(-0.95, 1 + 18 * k, this.runPose(now, true), kit(a), 1));
      add(-1.6, 19 - 18 * k, () => this.man(-1.6, 19 - 18 * k, this.runPose(now + 0.2, true), kit(b), -1));
    } else {
      const moved = r.done > 0;
      if (moved) add(-0.9, 0.7, () => this.man(-0.9, 0.7, { feet: [[0.15, 0], [-0.15, 0]], hands: [[0.25, 0.95], [0.1, 1]], bat: 0.4 }, kit(a), f));
      else { const pose = this.batterPose(m); add(this.bx, 0.9, () => this.man(this.bx, 0.9, pose, kit(a), f)); }
      add(-1.55, 19.3, () => this.man(-1.55, 19.3, { feet: [[0.15, 0], [-0.15, 0]], hands: [[0.25, 0.95], [0.1, 1]], bat: 0.4, lean: 0.06 }, kit(b), f));
    }
    if (this.side > 0 && !m.contact) add(-0.35, 22.5, () => this.man(-0.35, 22.5, { feet: [[0.13, 0], [-0.13, 0]], hands: [[0.1, 1], [-0.1, 1]] }, { shirt: '#f3efe2', trim: '#20242b', trouser: '#20242b', hat: '#fffdf3' }, 1));
    add(0, 0, () => this.stumps(0, (m.bowled && m.phase === 'dead') || (m.phase === 'dead' && m.brokenEnd === 0), m.t), 0);
    add(0, 20, () => this.stumps(20, m.phase === 'dead' && m.brokenEnd === 1, m.t), 0);
    if (m.ball && !(m.phase === 'dead' && m.message.wicket && m.contact && !m.hold)) {
      const q = m.ball; add(q.x, q.z, () => this.ballAt(q.x, q.y, q.z), 0);
    }
    for (const p of list) if (p.w) this.shadow(p.x, p.z, p.w);
    if (m.ball) this.poly(Array.from({ length: 8 }, (_, i) => { const t = i / 8 * 6.283, w = 0.06 + Math.min(0.5, m.ball.y * 0.03); return [m.ball.x + m.ball.y * 0.25 + Math.cos(t) * w, 0.015, m.ball.z + Math.sin(t) * w]; }), '#06180b88');
    list.sort((p, q) => q.d - p.d).forEach(p => p.d > 0.4 && p.draw());
  }
  armAt(a) { return [Math.sin(-a) * -0.62 * -1, 1.42 - Math.cos(a) * 0.68]; }
  ballAt(x, y, z) {
    const p = this.at(x, y, z); if (!p) return;
    const c = this.c, r = Math.max(3, p[2] * 0.055);
    c.fillStyle = '#8d1220'; c.beginPath(); c.arc(p[0], p[1], r, 0, 7); c.fill();
    c.fillStyle = '#e2343f'; c.beginPath(); c.arc(p[0] - r * 0.15, p[1] - r * 0.18, r * 0.75, 0, 7); c.fill();
    c.strokeStyle = '#fff3dd'; c.lineWidth = Math.max(0.8, r * 0.16); c.beginPath(); c.moveTo(p[0] - r * 0.5, p[1] + r * 0.6); c.lineTo(p[0] + r * 0.5, p[1] - r * 0.6); c.stroke();
  }
  ring(x, z, col, size) {
    const n = 24, pt = (i, r) => [x + Math.cos(i / n * 6.2832) * r * 0.7, 0.02, z + Math.sin(i / n * 6.2832) * r * 1.6];
    for (let i = 0; i < n; i++) this.poly([pt(i, size), pt(i + 1, size), pt(i + 1, size * 0.72), pt(i, size * 0.72)], col);
  }
  /* Overhead map of the field. */
  radar(m, aim) {
    const c = this.c, R = Math.min(74, this.w * 0.12, this.h * 0.17), x0 = 14 + R, y0 = 14 + R, k = R / 64, s = this.side;
    const P = (x, z) => [x0 + x * k * s, y0 - (z - Cricket.BOUND_Z) * k * s];
    c.fillStyle = '#0c2b20d0'; c.beginPath(); c.arc(x0, y0, R, 0, 7); c.fill();
    c.strokeStyle = '#f6f3e6'; c.lineWidth = 1.5; c.stroke();
    const a = P(-1.5, 0), b = P(1.5, 20); c.fillStyle = '#d6be88'; c.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]) + 1, Math.abs(b[1] - a[1]));
    if (aim !== null && aim !== undefined) {
      const o = P(0, 0), t = aim * Math.PI / 180; c.strokeStyle = '#f1d58a'; c.lineWidth = 3;
      c.save(); c.beginPath(); c.arc(x0, y0, R, 0, 7); c.clip();
      c.beginPath(); c.moveTo(...o); c.lineTo(o[0] + Math.sin(t) * 2 * R, o[1] - Math.cos(t) * 2 * R); c.stroke(); c.restore();
    }
    for (const f of m.fielders) { const p = P(f.x, f.z); c.fillStyle = '#fff'; c.beginPath(); c.arc(p[0], p[1], 2.8, 0, 7); c.fill(); }
    if (m.ball && m.contact) { const p = P(m.ball.x, m.ball.z); c.fillStyle = '#ff4a55'; c.beginPath(); c.arc(p[0], p[1], 3.6, 0, 7); c.fill(); }
  }
  draw(m, dt, ui = {}) {
    this.aim(m, dt, ui.snap);
    this.scene(m);
    if (!m) return;
    if (m.humanBowls && (m.phase === 'ready' || m.phase === 'runup')) this.ring(m.aim.x, m.aim.z, '#ffe27a', 0.42);
    if (m.humanBats && m.phase === 'ball' && !m.ball.bounced && m.level.name !== 'Hard') this.ring(m.ball.tx, m.ball.tz, '#ff5a4fcc', 0.32);
    this.actors(m);
    this.radar(m, m.humanBats && !m.contact ? ui.aim : null);
  }
}

/* Keyboard, sound, scoreboard and the game loop. */
{
  const $ = id => document.getElementById(id), { TEAMS, TYPES, FIELDS, TICK, overs } = Cricket;
  const view = new Renderer($('view')), held = new Set();
  let match = null, paused = false, last = performance.now(), acc = 0, noteUntil = 0, footer = '';

  /* ---- settings, remembered between visits ---- */
  const KEY = 'keyboard-cricket';
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* storage unavailable */ }
  const remember = o => { Object.assign(saved, o); try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* fine */ } };
  for (const id of ['user', 'opp']) $(id).innerHTML = TEAMS.map((t, i) => `<option value="${i}">${t.name}</option>`).join('');
  $('opp').value = '1';
  for (const id of ['user', 'opp', 'len', 'level']) if (saved[id] && [...$(id).options].some(o => o.value === saved[id])) $(id).value = saved[id];

  /* ---- sound, all synthesised ---- */
  let ac = null, muted = !!saved.muted, crowd = null;
  const sound = () => {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume();
      if (!crowd) {
        const src = noise(3, true), f = ac.createBiquadFilter(); crowd = ac.createGain();
        f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 0.5; crowd.gain.value = muted ? 0 : 0.02;
        src.connect(f).connect(crowd).connect(ac.destination); src.start();
      }
    } catch { ac = null; }
  };
  const noise = (sec, loop) => {
    const b = ac.createBuffer(1, ac.sampleRate * sec, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = ac.createBufferSource(); s.buffer = b; s.loop = !!loop; return s;
  };
  const knock = (freq, vol, len) => {
    if (!ac || muted) return;
    const g = ac.createGain(), f = ac.createBiquadFilter(), s = noise(len), t = ac.currentTime;
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 2.5;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(ac.destination); s.start();
  };
  const roar = (vol, len) => {
    if (!ac || !crowd || muted) return;
    const t = ac.currentTime; crowd.gain.cancelScheduledValues(t); crowd.gain.setValueAtTime(0.02, t);
    crowd.gain.linearRampToValueAtTime(vol, t + 0.25); crowd.gain.linearRampToValueAtTime(0.02, t + len);
  };
  const setMute = v => {
    muted = v; remember({ muted }); $('mute').textContent = `Sound ${muted ? 'off' : 'on'} (M)`;
    if (crowd) { crowd.gain.cancelScheduledValues(0); crowd.gain.value = muted ? 0 : 0.02; }
  };
  setMute(muted);

  /* ---- aiming: arrows combine into eight directions around the bat ---- */
  const aimAngle = () => {
    const l = held.has('ArrowLeft'), r = held.has('ArrowRight'), u = held.has('ArrowUp'), d = held.has('ArrowDown');
    const s = (r ? 1 : 0) - (l ? 1 : 0);
    if (u && !d) return s * 33;
    if (d && !u) return s > 0 ? 115 : s < 0 ? -122 : -150;
    return s ? (s > 0 ? 70 : -68) : null;
  };

  /* ---- keys ---- */
  const press = k => {
    if (k === 'm') return setMute(!muted);
    if (!match) return;
    if (k === 'p' || k === 'Escape') return togglePause();
    if (paused) return;
    if (match.humanBats) {
      const kind = { ' ': 'ground', f: 'loft', d: 'defend' }[k];
      if (kind) match.playShot(kind, aimAngle());
      if (k === 'r') match.callRun();
    } else {
      if (k === ' ') match.bowlKey();
      if (k === 'f') match.cycleField();
      if (k >= '1' && k <= '6') match.pickType(+k - 1);
    }
  };
  const GAME = new Set([' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
  const norm = e => e.key.length === 1 ? e.key.toLowerCase() : e.key;
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = norm(e), sheet = !$('menu').hidden || !$('card').hidden;
    if (GAME.has(k) && !sheet) e.preventDefault();
    if (sheet && k !== 'm' && !(paused && (k === 'p' || k === 'Escape'))) return;
    held.add(k);
    if (!e.repeat) press(k);
  });
  addEventListener('keyup', e => {
    if (norm(e) === ' ' && $('menu').hidden && $('card').hidden) e.preventDefault(); // no stray button clicks
    held.delete(norm(e));
  });
  addEventListener('blur', () => { held.clear(); if (match && !paused && playing()) togglePause(); });

  // the key hints double as buttons for mouse and touch
  $('keys').addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    e.preventDefault(); held.add(b.dataset.k); press(b.dataset.k);
  });
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => held.clear());

  /* ---- sheets ---- */
  const playing = () => match && match.phase !== 'break' && match.phase !== 'over';
  let onCard = null;
  const showCard = (title, text, body, go, action, quit) => {
    $('cardTitle').textContent = title; $('cardText').textContent = text; $('cardBody').innerHTML = body;
    $('cardGo').textContent = go; $('cardQuit').hidden = !quit; onCard = action;
    $('card').hidden = false; 
    setTimeout(() => { if (!$('card').hidden) $('cardGo').focus({ preventScroll: true }); }, 700); // so a stray Space can't skip it
  };
  const hideCard = () => { $('card').hidden = true; document.activeElement?.blur?.(); held.clear(); };
  const togglePause = () => {
    if (!playing()) return;
    paused = !paused;
    if (paused) showCard('Paused', '', '', 'Resume', togglePause, true); else hideCard();
  };
  const toMenu = () => { match = null; paused = false; hideCard(); $('menu').hidden = false; $('board').hidden = $('keys').hidden = $('pause').hidden = true; $('call').textContent = $('note').textContent = ''; $('meter').hidden = true; };
  $('cardGo').onclick = () => onCard();
  $('cardQuit').onclick = toMenu;
  $('pause').onclick = () => { $('pause').blur(); togglePause(); };
  $('mute').onclick = () => { sound(); setMute(!muted); $('mute').blur(); };

  const table = i => {
    const bats = i.bats.filter(b => b.balls || b.out).sort((a, b) => b.runs - a.runs).slice(0, 4);
    const bowls = i.bowls.filter(b => b.balls || b.runs).sort((a, b) => b.wkts - a.wkts || a.runs - b.runs).slice(0, 3);
    return `<div><table><caption>${i.team.name} ${i.runs}/${i.wkts} (${overs(i.balls)} overs)</caption>
      <tr><th>Batting</th><th>Runs</th><th>Balls</th><th>4s</th><th>6s</th></tr>${bats.map(b => `<tr><td>${b.name}${b.out ? '' : ' not out'}</td><td>${b.runs}</td><td>${b.balls}</td><td>${b.fours}</td><td>${b.sixes}</td></tr>`).join('')}
      <tr><th>Bowling</th><th>Overs</th><th>Runs</th><th>Wkts</th><th></th></tr>${bowls.map(b => `<tr><td>${b.name}</td><td>${overs(b.balls)}</td><td>${b.runs}</td><td>${b.wkts}</td><td></td></tr>`).join('')}</table></div>`;
  };

  $('setup').addEventListener('submit', e => {
    e.preventDefault();
    const v = id => $(id).value;
    if (v('user') === v('opp')) $('opp').value = String((+v('user') + 1) % TEAMS.length);
    remember({ user: v('user'), opp: v('opp'), len: v('len'), level: v('level') });
    match = new Cricket.Match({ user: TEAMS[v('user')], opp: TEAMS[v('opp')], overs: +v('len'), level: v('level'), batFirst: e.submitter?.value !== 'bowl' });
    $('menu').hidden = $('install').hidden = true; $('board').hidden = $('keys').hidden = $('pause').hidden = false;
    document.activeElement?.blur?.(); held.clear(); sound(); acc = 0; paused = false; footer = '';
    view.aim(match, 0, true);
    note(match.humanBats ? 'Watch the ball, then press Space as it reaches you' : 'Place the target, then press Space to run in', 4);
  });

  /* ---- scoreboard and hints ---- */
  const note = (text, sec = 1.6) => { $('note').textContent = text; noteUntil = performance.now() + sec * 1000; };
  const say = (text, cls = '') => { $('call').textContent = text; $('call').className = cls; };
  const put = (id, s) => { const e = $(id); if (e.textContent !== s) e.textContent = s; };
  const HINTS = {
    bat: [['ArrowLeft', '←', 'Leg'], ['ArrowUp', '↑', 'Straight'], ['ArrowRight', '→', 'Off'], ['ArrowDown', '↓', 'Behind'], [' ', 'Space', 'Hit'], ['f', 'F', 'Loft'], ['d', 'D', 'Defend'], ['r', 'R', 'Run']],
    bowl: [...TYPES.map((t, i) => [String(i + 1), i + 1, t.name]), ['ArrowLeft', '←', ''], ['ArrowUp', '↑', ''], ['ArrowDown', '↓', ''], ['ArrowRight', '→', ''], [' ', 'Space', 'Bowl'], ['f', 'F', 'Field']],
  };
  const hud = () => {
    const m = match, i = m.inn, mode = m.humanBats ? 'bat' : 'bowl';
    put('team', i.team.short); put('runs', `${i.runs}/${i.wkts}`); put('overs', `${overs(i.balls)} of ${m.maxOvers} overs`);
    const s = m.striker, n = m.nonStriker, w = m.bowler;
    if (s) { put('bat1', `${s.name}: ${s.runs} (${s.balls})`); $('bat1').className = 'on'; }
    if (n) put('bat2', `${n.name}: ${n.runs} (${n.balls})`);
    put('bowl', `${w.name}: ${w.wkts}/${w.runs}`);
    const left = m.maxOvers * 6 - i.balls, need = m.target ? m.target - i.runs : 0;
    put('need', m.target ? (need > 0 ? `Need ${need} from ${left}` : 'Target reached') : `${left} balls left`);
    const o = i.over.map(x => `<i class="${/W/.test(x) ? 'w' : /[46]/.test(x) ? 'b' : ''}">${x}</i>`).join('');
    if ($('over').dataset.o !== o) { $('over').innerHTML = o; $('over').dataset.o = o; }
    if (footer !== mode) {
      footer = mode;
      $('keys').innerHTML = HINTS[mode].map(([k, c, t]) => `<button type="button" tabindex="-1" data-k="${k}" aria-label="${t || k}"><kbd>${c}</kbd>${t}</button>`).join('');
    }
    for (const b of $('keys').children) {
      const k = b.dataset.k;
      b.classList.toggle('on', held.has(k) || (mode === 'bowl' && k === String(m.typeIndex + 1)));
    }
    $('meter').hidden = !(m.humanBowls && m.phase === 'runup');
    $('fill').style.width = `${(m.meterHit ?? m.meter) * 100}%`;
    if (m.humanBats && m.phase === 'live' && !m.plan.rope && !(m.plan.air && !m.hold)) {
      const g = m.runMargin();
      if (m.level.name !== 'Hard') note(g > 0.45 ? 'Run! Press R' : g > 0 ? 'Risky run' : m.run.active ? '' : 'Stay there', 0.2);
    }
    if (performance.now() > noteUntil) put('note', m.humanBowls && m.phase === 'ready' ? `${TYPES[m.typeIndex].name}, ${FIELDS[m.fieldIndex].name.toLowerCase()} field` : '');
  };

  const onEvent = e => {
    if (e.type === 'release') { say(''); note(`${TYPES[match.typeIndex].name}, ${match.kph} km/h`, 1.2); }
    if (e.type === 'bounce') knock(220, 0.25, 0.05);
    if (e.type === 'hit') { knock(e.edge ? 2400 : 1100, e.edge ? 0.35 : 0.9, e.edge ? 0.05 : 0.09); if (e.power > 18) roar(0.07, 2); if (match.humanBats) say(match.contact.timing); }
    if (e.type === 'miss' && match.humanBats) say(match.shot.timing === 'Perfect' ? 'Out of reach' : `${match.shot.timing}, missed`);
    if (e.type === 'stumps') knock(1700, 0.8, 0.14);
    if (e.type === 'drop') { say('Dropped!'); roar(0.08, 1.5); }
    if (e.type === 'meter') note(e.value > Cricket.METER_LINE ? 'Overstepped' : Math.abs(e.value - Cricket.METER_BEST) < 0.06 ? 'Great release' : e.value < Cricket.METER_BEST ? 'Released early' : 'Released late', 1.2);
    if (e.type === 'result') {
      const g = match.message; say(g.text, g.big ? (g.wicket ? 'big w' : 'big') : '');
      if (g.big) roar(0.2, 2.6);
      if (g.wicket && match.lastWicket) note(`${match.lastWicket.name} ${match.lastWicket.out} for ${match.lastWicket.runs}`, 2.4);
      setTimeout(() => { if (match && match.phase !== 'dead') say(''); }, g.big ? 2500 : 1400);
    }
    if (e.type === 'over') note('End of the over', 1.6);
    if (e.type === 'break') {
      const i = match.inn; say('');
      showCard('Innings break', `${match.target ?? i.runs + 1} to win from ${match.maxOvers * 6} balls. ${i.userBats ? 'Your turn to bowl.' : 'Your turn to bat.'}`, table(i), i.userBats ? 'Start bowling' : 'Start batting', () => {
        hideCard(); match.nextInnings(); view.aim(match, 0, true);
        note(match.humanBats ? 'Watch the ball, then press Space as it reaches you' : 'Place the target, then press Space to run in', 4);
      });
    }
    if (e.type === 'end') { say(''); showCard(match.result.text, match.result.tie ? 'Nothing between the sides.' : match.result.userWon ? 'Well played, you won.' : 'You lost this one.', match.innings.map(table).join(''), 'Play again', toMenu); }
  };

  /* ---- installable app: offline cache and install button ---- */
  try { navigator.serviceWorker?.register('sw.js').catch(() => {}); } catch { /* not available when embedded */ }
  let installer = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; $('install').hidden = false; });
  addEventListener('appinstalled', () => { $('install').hidden = true; });
  $('install').onclick = () => { $('install').hidden = true; $('install').blur(); installer?.prompt(); installer = null; };

  const frame = now => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (match && !paused) {
      acc += dt;
      if (match.humanBowls) {
        const s = 1.6 * dt, x = (held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0), z = (held.has('ArrowUp') ? 1 : 0) - (held.has('ArrowDown') ? 1 : 0);
        if ((x || z) && $('card').hidden) match.moveAim(-x * s * 0.9, -z * s * 4); // the bowler looks the other way
      }
      while (acc >= TICK) { match.step(); acc -= TICK; }
      for (const e of match.events.splice(0)) onEvent(e);
    }
    if (match) hud();
    view.draw(match, dt, { aim: aimAngle() });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  window.__cricket = { get match() { return match; }, view };
}

/* Super Soccer — original 5v5 arcade soccer game.
   No external assets. Canvas only, WebAudio beeps for kick/goal/whistle. */
(function () {
  'use strict';

  var W = 960, H = 600;
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');

  var MATCH_LEN = 120; // seconds
  var GOAL_TOP = 235, GOAL_BOT = 365; // goal mouth y-range
  var GOAL_DEPTH = 26;

  var state = 'start'; // start | playing | paused | goal | fulltime
  var timeLeft = MATCH_LEN;
  var score = { red: 0, blue: 0 };
  var lastTime = 0, goalTimer = 0, lastScorer = '';
  var soundOn = true;
  var keys = {};
  var mouseTarget = null; // {x,y} in canvas coords, or null

  // --- New: celebrations, charge shots, kickoff, match stats ---
  var confetti = []; // {x,y,vx,vy,color,size,rot,vr,life}
  var kickoffT = 0; // 1 -> 0, centre-circle kickoff animation
  var cheerT = 0; // crowd-cheer banner timer after a goal
  var charging = false, charge = 0; // hold Space to charge a power shot
  var aiShotAt = 0; // AI chaser shot cooldown (ms) — one counted shot per kick, not per frame
  var stats = { shotsRed: 0, shotsBlue: 0, fastestGoal: null, fastestGoalTeam: '',
    possRed: 0, possBlue: 0, passesRed: 0, passesBlue: 0, passDoneRed: 0, passDoneBlue: 0,
    sotRed: 0, sotBlue: 0, lastShot: null, passPending: null };

  // --- New: menu modes, team colours, passing, sprint, feel ---
  var playerColor = '#ef4444', playerName = 'RED';
  var oppColor = '#3b82f6', oppName = 'BLUE', oppSpeedFactor = 1;
  // Named squads (original Indonesian names): every player has a fixed
  // shirt number and name, shown on the shirt and under the player.
  var RED_SQUAD = [
    { num: 1, name: 'BUDI', role: 'GK' },
    { num: 4, name: 'RAKA', role: 'DF' },
    { num: 7, name: 'DIMAS', role: 'DF' },
    { num: 9, name: 'BIMA', role: 'FW' },
    { num: 10, name: 'ARDI', role: 'FW' }
  ];
  var BLUE_SQUAD = [
    { num: 1, name: 'FAJAR', role: 'GK' },
    { num: 3, name: 'YOGA', role: 'DF' },
    { num: 5, name: 'RIZKY', role: 'DF' },
    { num: 8, name: 'DANI', role: 'FW' },
    { num: 11, name: 'PUTRA', role: 'FW' }
  ];
  var momentum = 0; // -100 (blue) .. +100 (red): swings toward the attacking team
  var shotSpeedText = '', shotSpeedT = 0; // floating KM/H readout after a shot
  var tourneyResults = ['-', '-', '-']; // per-round result for the bracket screen
  var mode = 'quick'; // 'quick' | 'tournament'
  var tourney = null; // {round:0..2, over:false}
  var advancing = false; // tournament: won a round, next click advances
  var TOURNEY_ROUNDS = [
    { name: 'Quarter-Final', oppName: 'BLUE', oppColor: '#3b82f6', speed: 0.95 },
    { name: 'Semi-Final', oppName: 'PURPLE', oppColor: '#8b5cf6', speed: 1.06 },
    { name: 'Final', oppName: 'ORANGE', oppColor: '#f97316', speed: 1.16 }
  ];
  var stamina = 100, sprinting = false;
  var ballTrail = []; // recent ball positions for a motion trail
  var passLine = null; // {x1,y1,x2,y2,t} short pass indicator
  var crowdT = 0; // crowd animation clock
  var crowdWin = false; // full-time: player's team won — crowd keeps cheering
  // Stands: the pitch is inset 34px top/bottom so real spectator stands fit
  // above and below it. Each spectator is a tiny person (head + coloured
  // shirt + arms) in 2 rows per stand — ~184 figures total.
  var STAND_H = 34;
  var CROWD_SHIRTS = ['#ef4444', '#3b82f6', '#facc15', '#22c55e', '#f472b6', '#fff', '#fb923c', '#a78bfa', '#f97316', '#06b6d4'];
  var CROWD_SKINS = ['#f2c89b', '#e8b88a', '#c68e5e', '#8d5a3b', '#f5d0a9'];
  var crowd = [];
  (function buildCrowd() {
    var rows = [14, 27, H - 27, H - 14];
    for (var ri = 0; ri < rows.length; ri++) {
      for (var x = 26; x <= W - 26; x += 20) {
        crowd.push({ x: x + (Math.random() * 4 - 2), baseY: rows[ri],
          color: CROWD_SHIRTS[Math.floor(Math.random() * CROWD_SHIRTS.length)],
          skin: CROWD_SKINS[Math.floor(Math.random() * CROWD_SKINS.length)],
          phase: Math.random() * Math.PI * 2 });
      }
    }
  })();
  var CONFETTI_COLORS = ['#facc15', '#ef4444', '#3b82f6', '#22c55e', '#f472b6', '#fff'];
  function spawnConfetti(x, y) {
    for (var i = 0; i < 130; i++) {
      confetti.push({ x: x, y: y,
        vx: (Math.random() - 0.5) * 420, vy: -Math.random() * 320 - 40,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        size: 5 + Math.random() * 6, rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 12,
        life: 1.6 + Math.random() * 0.8 });
    }
  }
  function updateConfetti(dt) {
    for (var i = confetti.length - 1; i >= 0; i--) {
      var c = confetti[i];
      c.vy += 520 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt; c.life -= dt;
      if (c.life <= 0 || c.y > H + 20) confetti.splice(i, 1);
    }
  }
  function recordShot(team) {
    if (team === 'red') stats.shotsRed++; else stats.shotsBlue++;
    stats.lastShot = { team: team, at: Date.now() };
    momentum = clamp(momentum + (team === 'red' ? 12 : -12), -100, 100);
  }
  function showShotSpeed(power, teamLabel) {
    // Shot power 10..20 maps to roughly 87..116 KM/H.
    var kmh = Math.round(58 + power * 2.9);
    shotSpeedText = '💥 ' + kmh + ' KM/H SHOT!';
    shotSpeedT = 1.6;
    setTicker('Shot at ' + kmh + ' KM/H by ' + teamLabel + '!');
  }
  function setTicker(msg) {
    var t = $('tickerText');
    if (t) t.textContent = msg;
  }

  // ---------- Audio (WebAudio, no files) ----------
  var audioCtx = null;
  function beep(freq, dur, type, vol) {
    if (!soundOn) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.15, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + dur);
    } catch (e) { /* audio unavailable — game still works */ }
  }
  function whistle() { beep(2200, 0.18, 'square', 0.08); setTimeout(function(){ beep(2200, 0.3, 'square', 0.08); }, 200); }
  function goalSound() { [523, 659, 784, 1046].forEach(function(f, i){ setTimeout(function(){ beep(f, 0.22, 'triangle', 0.18); }, i * 110); }); }

  // ---------- Teams ----------
  function makePlayer(team, num, name, role, hx, hy) {
    return { team: team, num: num, name: name, role: role,
      x: hx, y: hy, homeX: hx, homeY: hy, vx: 0, vy: 0, r: 16,
      speed: team === 'red' ? 3.1 : 2.85 * oppSpeedFactor };
  }
  function formation(team) {
    // 5v5: GK, 2 DF, 2 FW. Red attacks right, Blue attacks left.
    var squad = team === 'red' ? RED_SQUAD : BLUE_SQUAD;
    function X(d) { return team === 'red' ? d : W - d; }
    return [
      makePlayer(team, squad[0].num, squad[0].name, squad[0].role, X(48), 300),
      makePlayer(team, squad[1].num, squad[1].name, squad[1].role, X(200), 170),
      makePlayer(team, squad[2].num, squad[2].name, squad[2].role, X(200), 430),
      makePlayer(team, squad[3].num, squad[3].name, squad[3].role, X(370), 230),
      makePlayer(team, squad[4].num, squad[4].name, squad[4].role, X(370), 370)
    ];
  }
  var reds = formation('red');
  var blues = formation('blue');
  var allPlayers = reds.concat(blues);
  var active = reds[4]; // player you control (nearest to ball, re-picked each frame)

  var ball = { x: W / 2, y: H / 2, vx: 0, vy: 0, r: 9 };

  // ---------- Helpers ----------
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function $(id) { return document.getElementById(id); }
  function showToast(text, big) {
    var t = $('toast'); t.textContent = text;
    t.classList.toggle('goal', !!big);
    t.classList.remove('hidden');
    setTimeout(function () { t.classList.add('hidden'); t.classList.remove('goal'); }, big ? 1800 : 1400);
  }
  function fmtTime(s) {
    s = Math.max(0, Math.ceil(s));
    return '0' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function updateHUD() {
    $('scoreRed').textContent = score.red;
    $('scoreBlue').textContent = score.blue;
    $('teamLabelYou').textContent = playerName;
    $('teamLabelOpp').textContent = oppName;
    // Live match stats strip: possession %, passes, shots on target, stamina.
    var tot = stats.possRed + stats.possBlue;
    var pr = tot > 0.5 ? Math.round(stats.possRed / tot * 100) : 50;
    $('statPoss').textContent = pr + '% – ' + (100 - pr) + '%';
    $('statPass').textContent = stats.passDoneRed + ' – ' + stats.passDoneBlue;
    $('statSOT').textContent = stats.sotRed + ' – ' + stats.sotBlue;
    $('statStam').textContent = Math.round(stamina) + '%';
    // Live-stats HUD box (top-right of the pitch) + momentum bar.
    var hs = $('hudShots'), ht = $('hudSOT'), hp = $('hudPoss'), mf = $('momFill'), ml = $('momLabel');
    if (hs) {
      hs.textContent = stats.shotsRed + ' – ' + stats.shotsBlue;
      ht.textContent = stats.sotRed + ' – ' + stats.sotBlue;
      hp.textContent = pr + '% – ' + (100 - pr) + '%';
      mf.style.width = (50 + momentum / 2) + '%';
      ml.textContent = momentum > 15 ? '🔥 ' + playerName + ' momentum!' : (momentum < -15 ? '🔥 ' + oppName + ' momentum!' : '⚖️ Even momentum');
    }
    // Starting-five lineup shown on the menu.
    var ln = $('lineup');
    if (ln) {
      ln.textContent = 'Starting five — ' + RED_SQUAD.map(function (s) {
        return s.num + ' ' + s.name.charAt(0) + s.name.slice(1).toLowerCase() + ' (' + s.role + ')';
      }).join('  •  ');
    }
    var tl = $('tourneyLabel');
    if (mode === 'tournament' && tourney) {
      tl.textContent = '🏆 ' + TOURNEY_ROUNDS[tourney.round].name + '  •  Round ' + (tourney.round + 1) + '/3';
      tl.classList.remove('hidden');
    } else {
      tl.classList.add('hidden');
    }
    var c = $('clock');
    c.textContent = fmtTime(timeLeft);
    // Flash red in the last 10 seconds of a live match.
    c.classList.toggle('urgent', state === 'playing' && timeLeft <= 10 && timeLeft > 0);
  }

  function resetPositions(kickoffTeam) {
    reds = formation('red'); blues = formation('blue');
    allPlayers = reds.concat(blues);
    ball.x = W / 2; ball.y = H / 2; ball.vx = 0; ball.vy = 0;
    mouseTarget = null; ballTrail = []; passLine = null;
    // Give the kickoff team a striker next to the ball.
    var k = kickoffTeam === 'blue' ? blues[4] : reds[4];
    k.x = W / 2 + (kickoffTeam === 'blue' ? 26 : -26); k.y = H / 2 + 12;
    active = reds[4];
    kickoffT = 1; // centre-circle kickoff animation
  }

  // ---------- Input ----------
  window.addEventListener('keydown', function (e) {
    keys[e.key.toLowerCase()] = true;
    if (e.key === ' ') {
      e.preventDefault();
      // Hold Space to charge a power shot; release to shoot.
      if (state === 'playing' && !e.repeat && dist(active, ball) < 46) { charging = true; charge = 0; }
    }
    if (e.key.toLowerCase() === 'p') togglePause();
    if (e.key.toLowerCase() === 'r') restartMatch();
    // X = pass to a teammate in the direction you are moving.
    if (e.key.toLowerCase() === 'x' && !e.repeat) passBall();
  });
  window.addEventListener('keyup', function (e) {
    keys[e.key.toLowerCase()] = false;
    if (e.key === ' ') {
      if (charging) { charging = false; shoot(10 + charge * 10); charge = 0; }
    }
  });

  // Right-click = pass too (same as X).
  canvas.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    passBall();
  });

  canvas.addEventListener('click', function (e) {
    if (state !== 'playing') return;
    var rect = canvas.getBoundingClientRect();
    var x = (e.clientX - rect.left) * (W / rect.width);
    var y = (e.clientY - rect.top) * (H / rect.height);
    // Click near the ball while close to it = shoot toward the click.
    if (dist(active, ball) < 46) {
      recordShot('red');
      showShotSpeed(12, playerName + ' ' + active.num + ' ' + active.name);
      kickBallToward(x, y, 12);
    } else {
      mouseTarget = { x: x, y: y };
    }
  });

  // Power is 10 (quick tap) up to 20 (fully charged hold).
  function shoot(power) {
    if (state !== 'playing') return;
    if (dist(active, ball) < 46) {
      recordShot('red');
      showShotSpeed(power || 13, playerName + ' ' + active.num + ' ' + active.name);
      // Aim at the blue goal, with a little spread based on movement.
      var gy = GOAL_TOP + 40 + Math.random() * 50;
      kickBallToward(W - 10, gy, power || 13);
    }
  }
  function kickBallToward(tx, ty, power) {
    var dx = tx - ball.x, dy = ty - ball.y, d = Math.hypot(dx, dy) || 1;
    ball.vx = dx / d * power; ball.vy = dy / d * power;
    beep(180, 0.08, 'square', 0.12);
  }

  // Pass to the teammate best aligned with the direction you are moving
  // (or toward the opponent goal if standing still). Shows a pass line.
  function passBall() {
    if (state !== 'playing') return;
    if (dist(active, ball) >= 46) return;
    var dx = 0, dy = 0;
    if (keys['w'] || keys['arrowup']) dy -= 1;
    if (keys['s'] || keys['arrowdown']) dy += 1;
    if (keys['a'] || keys['arrowleft']) dx -= 1;
    if (keys['d'] || keys['arrowright']) dx += 1;
    if (!dx && !dy) { dx = 1; dy = 0; } // default: upfield
    var n = Math.hypot(dx, dy); dx /= n; dy /= n;
    var best = null, bestScore = -1e9;
    reds.forEach(function (p) {
      if (p === active) return;
      var vx = p.x - active.x, vy = p.y - active.y, d = Math.hypot(vx, vy) || 1;
      var align = (vx / d) * dx + (vy / d) * dy;
      var s = align * 2 - d * 0.002;
      if (s > bestScore) { bestScore = s; best = p; }
    });
    if (!best) return;
    stats.passesRed++;
    stats.passPending = { team: 'red', passer: active, at: Date.now() };
    passLine = { x1: active.x, y1: active.y, x2: best.x, y2: best.y, t: 0.35 };
    kickBallToward(best.x, best.y, 9.5);
    beep(660, 0.07, 'triangle', 0.12);
  }

  // ---------- AI ----------
  function moveToward(p, tx, ty, speed) {
    var dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
    if (d < 4) { p.vx *= 0.8; p.vy *= 0.8; return; }
    p.vx = dx / d * speed; p.vy = dy / d * speed;
  }
  function nearestToBall(team) {
    var best = null, bd = 1e9;
    team.forEach(function (p) { var d = dist(p, ball); if (d < bd) { bd = d; best = p; } });
    return best;
  }
  function redHasBall() {
    for (var i = 0; i < reds.length; i++) if (dist(reds[i], ball) < 34) return true;
    return false;
  }
  function aiMove(p, team, isChaser) {
    var goalX = team === 'red' ? W : 0; // goal this team defends is opposite of attack? GK defends own goal
    var ownGoalX = team === 'red' ? 0 : W;
    if (p.role === 'GK') {
      // Stay on goal line, track the ball's y.
      moveToward(p, ownGoalX + (team === 'red' ? 34 : -34), clamp(ball.y, GOAL_TOP + 10, GOAL_BOT - 10), 3.4);
      // Rush out a little if the ball is very close.
      if (Math.abs(ball.x - ownGoalX) < 130 && Math.abs(ball.y - 300) < 120) moveToward(p, ball.x, ball.y, 3.6);
      return;
    }
    if (isChaser) {
      moveToward(p, ball.x, ball.y, p.speed);
      // Chaser with the ball at their feet: shoot at the red goal.
      // Cooldown so one kick counts as one shot, not one per frame.
      if (dist(p, ball) < 26 && Date.now() - aiShotAt > 1000) {
        aiShotAt = Date.now();
        recordShot(team);
        showShotSpeed(11, oppName + ' ' + p.num + ' ' + p.name);
        var gy = GOAL_TOP + 30 + Math.random() * 70;
        var dx = (team === 'blue' ? 0 : W) - ball.x, dy = gy - ball.y, d = Math.hypot(dx, dy) || 1;
        ball.vx = dx / d * 11; ball.vy = dy / d * 11;
        beep(160, 0.08, 'square', 0.1);
      }
      return;
    }
    // Red support play: when a Red has the ball, teammates support the
    // carrier instead of holding fixed spots — one striker makes a run
    // toward the Blue goal, the others spread wide for a pass.
    if (team === 'red' && redHasBall()) {
      if (p.role === 'FW') {
        var lane = p.name === 'BIMA' ? -70 : 70;
        moveToward(p, W - 150, clamp(ball.y + lane, 80, 520), p.speed);
      } else {
        moveToward(p, clamp(ball.x - 170, 50, W - 50),
          p.name === 'RAKA' ? 110 : H - 110, p.speed * 0.9);
      }
      return;
    }
    // Support: hold a shifted home position, drifting toward the ball a bit.
    var tx = p.homeX + (ball.x - W / 2) * 0.28;
    var ty = p.homeY + (ball.y - H / 2) * 0.35;
    moveToward(p, clamp(tx, 40, W - 40), clamp(ty, 40, H - 40), p.speed * 0.85);
  }

  // ---------- Update ----------
  function update(dt) {
    updateConfetti(dt);
    crowdT += dt;
    // Momentum slowly drifts back to even; shot-speed readout fades.
    momentum += (0 - momentum) * 0.05 * dt;
    momentum = clamp(momentum, -100, 100);
    if (shotSpeedT > 0) shotSpeedT = Math.max(0, shotSpeedT - dt);
    if (passLine) { passLine.t -= dt; if (passLine.t <= 0) passLine = null; }
    if (kickoffT > 0) kickoffT = Math.max(0, kickoffT - dt / 1.1);
    if (cheerT > 0) cheerT = Math.max(0, cheerT - dt);
    if (state === 'goal') {
      goalTimer -= dt;
      if (goalTimer <= 0) { resetPositions(lastScorer === 'red' ? 'blue' : 'red'); state = 'playing'; }
      return;
    }
    if (state !== 'playing') return;

    timeLeft -= dt;
    if (timeLeft <= 0) { timeLeft = 0; endMatch(); return; }

    // Live stats tracking: possession (whoever has the ball at their feet)
    // and pass completion (ball reaches a teammate shortly after a pass).
    var redNear = false, blueNear = false;
    reds.forEach(function (p) { if (dist(p, ball) < 34) redNear = true; });
    blues.forEach(function (p) { if (dist(p, ball) < 34) blueNear = true; });
    if (redNear && !blueNear) stats.possRed += dt;
    else if (blueNear && !redNear) stats.possBlue += dt;
    if (stats.passPending) {
      var pp = stats.passPending;
      var done = false;
      reds.forEach(function (p) { if (p !== pp.passer && dist(p, ball) < 32) done = true; });
      if (done) { stats.passDoneRed++; stats.passPending = null; }
      else if (Date.now() - pp.at > 1500) stats.passPending = null;
    }

    // Charge a power shot while Space is held (0 -> 1 over ~0.9s).
    if (charging) { charge = Math.min(1, charge + dt / 0.9); if (dist(active, ball) >= 46) { charging = false; charge = 0; } }

    // Pick the red player nearest the ball as the one you control.
    active = nearestToBall(reds);

    // --- Your player: keyboard, else mouse target ---
    // Sprint: hold Shift — faster, drains stamina; refills when not sprinting.
    var ax = 0, ay = 0;
    if (keys['w'] || keys['arrowup']) ay -= 1;
    if (keys['s'] || keys['arrowdown']) ay += 1;
    if (keys['a'] || keys['arrowleft']) ax -= 1;
    if (keys['d'] || keys['arrowright']) ax += 1;
    sprinting = !!(keys['shift'] && stamina > 0 && (ax || ay));
    if (sprinting) stamina = Math.max(0, stamina - 32 * dt);
    else stamina = Math.min(100, stamina + 20 * dt);
    var effSpeed = active.speed * (sprinting ? 1.55 : 1);
    if (ax || ay) {
      var n = Math.hypot(ax, ay);
      active.vx = ax / n * effSpeed; active.vy = ay / n * effSpeed;
      mouseTarget = null;
    } else if (mouseTarget) {
      moveToward(active, mouseTarget.x, mouseTarget.y, effSpeed);
      if (dist(active, mouseTarget) < 8) mouseTarget = null;
    } else { active.vx *= 0.82; active.vy *= 0.82; }

    // --- AI: red teammates + all blue ---
    var blueChaser = nearestToBall(blues);
    blues.forEach(function (p) { aiMove(p, 'blue', p === blueChaser); });
    reds.forEach(function (p) { if (p !== active) aiMove(p, 'red', false); });

    // --- Move players, keep on pitch, separate them ---
    allPlayers.forEach(function (p) {
      p.x = clamp(p.x + p.vx, 24, W - 24);
      p.y = clamp(p.y + p.vy, STAND_H + 6, H - STAND_H - 6);
    });
    for (var i = 0; i < allPlayers.length; i++) {
      for (var j = i + 1; j < allPlayers.length; j++) {
        var a = allPlayers[i], b = allPlayers[j];
        var dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = a.r + b.r - 4;
        if (d > 0 && d < min) {
          var push = (min - d) / 2, nx = dx / d, ny = dy / d;
          a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        }
      }
    }

    // --- Ball physics ---
    ball.x += ball.vx; ball.y += ball.vy;
    ball.vx *= 0.985; ball.vy *= 0.985;
    // Motion trail (last few ball positions).
    ballTrail.push({ x: ball.x, y: ball.y });
    if (ballTrail.length > 12) ballTrail.shift();
    if (Math.abs(ball.vx) < 0.05) ball.vx = 0;
    if (Math.abs(ball.vy) < 0.05) ball.vy = 0;

    // Top / bottom walls bounce (pitch edges sit just inside the stands).
    if (ball.y < ball.r + STAND_H) { ball.y = ball.r + STAND_H; ball.vy = Math.abs(ball.vy) * 0.7; }
    if (ball.y > H - ball.r - STAND_H) { ball.y = H - ball.r - STAND_H; ball.vy = -Math.abs(ball.vy) * 0.7; }

    // Goal detection (ball fully past the line inside the mouth).
    if (ball.x < 14 && ball.y > GOAL_TOP && ball.y < GOAL_BOT) { onGoal('blue'); return; }
    if (ball.x > W - 14 && ball.y > GOAL_TOP && ball.y < GOAL_BOT) { onGoal('red'); return; }
    // Side walls bounce (outside the goal mouth).
    if (ball.x < ball.r + 14) { ball.x = ball.r + 14; ball.vx = Math.abs(ball.vx) * 0.7; }
    if (ball.x > W - ball.r - 14) { ball.x = W - ball.r - 14; ball.vx = -Math.abs(ball.vx) * 0.7; }

    // Player-ball collision: dribble / push.
    allPlayers.forEach(function (p) {
      var d = dist(p, ball), min = p.r + ball.r;
      if (d < min && d > 0) {
        // A goalkeeper smothering a recent shot = a shot on target (saved).
        if (p.role === 'GK' && stats.lastShot && stats.lastShot.team !== p.team &&
            Date.now() - stats.lastShot.at < 3000) {
          var goalX = p.team === 'red' ? 0 : W;
          if (Math.abs(ball.x - goalX) < 100) {
            if (stats.lastShot.team === 'red') stats.sotRed++; else stats.sotBlue++;
            setTicker('🧤 Great save by ' + p.num + ' ' + p.name + ' (' + (p.team === 'red' ? playerName : oppName) + ')!');
            stats.lastShot = null;
          }
        }
        var nx = (ball.x - p.x) / d, ny = (ball.y - p.y) / d;
        ball.x = p.x + nx * min; ball.y = p.y + ny * min;
        var push = Math.hypot(p.vx, p.vy) * 1.15 + 1.2;
        ball.vx += nx * push; ball.vy += ny * push;
        var sp = Math.hypot(ball.vx, ball.vy);
        if (sp > 14) { ball.vx = ball.vx / sp * 14; ball.vy = ball.vy / sp * 14; }
      }
    });

    updateHUD();
  }

  function onGoal(team) {
    score[team]++;
    lastScorer = team;
    momentum = clamp(momentum + (team === 'red' ? 25 : -25), -100, 100);
    // Who scored? The player of that team nearest the ball at the moment.
    var scorer = nearestToBall(team === 'red' ? reds : blues);
    setTicker('⚽ GOAL! ' + scorer.num + ' ' + scorer.name + ' scores for ' +
      (team === 'red' ? playerName : oppName) + ' — ' + score.red + '–' + score.blue + '!');
    // A goal is always a shot on target.
    if (team === 'red') stats.sotRed++; else stats.sotBlue++;
    stats.lastShot = null;
    // Best moment: fastest goal of the match so far.
    var elapsed = MATCH_LEN - timeLeft;
    if (stats.fastestGoal === null || elapsed < stats.fastestGoal) {
      stats.fastestGoal = elapsed; stats.fastestGoalTeam = team;
    }
    updateHUD();
    goalSound();
    showToast(team === 'red' ? '⚽ GOAL! RED SCORES!' : '⚽ GOAL! BLUE SCORES!', true);
    // Celebration: confetti from the goal mouth + crowd cheer.
    spawnConfetti(team === 'red' ? W - 20 : 20, 300);
    cheerT = 1.8;
    state = 'goal'; goalTimer = 1.8;
    ball.vx = 0; ball.vy = 0;
  }

  function endMatch() {
    state = 'fulltime';
    updateHUD();
    whistle();
    // The crowd keeps cheering at full-time if the player's team won.
    crowdWin = score.red > score.blue;
    setTicker('📺 Full-time: ' + playerName + ' ' + score.red + ' – ' + score.blue + ' ' + oppName + '. What a match!');
    // Record the result for the tournament bracket screen.
    if (mode === 'tournament' && tourney) {
      tourneyResults[tourney.round] = score.red > score.blue ? '✅ WON' : (score.red === score.blue ? '🤝 DRAW' : '❌ LOST');
    }
    var title = $('ftTitle'), text = $('ftText');
    var btn = $('playAgainBtn');
    btn.textContent = '↻ Play Again';
    var youWin = score.red > score.blue;
    if (mode === 'tournament' && tourney) {
      var round = TOURNEY_ROUNDS[tourney.round];
      if (youWin && tourney.round < 2) {
        // Advance to the next round.
        advancing = true;
        title.textContent = '✅ YOU ADVANCE!';
        text.textContent = 'You won the ' + round.name + '! Next up: ' + TOURNEY_ROUNDS[tourney.round + 1].name + '.';
        btn.textContent = '▶ Next: ' + TOURNEY_ROUNDS[tourney.round + 1].name;
      } else if (youWin) {
        tourney.over = true;
        title.textContent = '🏆 CHAMPIONS!';
        text.textContent = 'You won the Final — Super Soccer tournament champions!';
      } else if (score.red === score.blue) {
        tourney.over = true;
        title.textContent = '🤝 DRAW — KNOCKED OUT';
        text.textContent = 'A draw in the ' + round.name + ' is not enough — the tournament is over. Try again from the start!';
      } else {
        tourney.over = true;
        title.textContent = '❌ KNOCKED OUT';
        text.textContent = 'You lost the ' + round.name + ' ' + score.red + '–' + score.blue + '. The tournament is over — try again!';
      }
    } else if (youWin) { title.textContent = '🏆 ' + playerName + ' WINS!'; text.textContent = 'You beat the CPU — champions!'; }
    else if (score.blue > score.red) { title.textContent = '😤 ' + oppName + ' WINS'; text.textContent = 'The CPU takes it this time. Rematch?'; }
    else { title.textContent = '🤝 IT\'S A DRAW'; text.textContent = 'Dead level after 2 minutes — run it back!'; }
    $('ftScore').textContent = score.red + ' - ' + score.blue;
    // Match stats: shots on goal per team + best moment (fastest goal).
    var best = stats.fastestGoal === null
      ? 'No goals scored — no best moment yet!'
      : '⭐ Best moment: fastest goal at ' + fmtTime(stats.fastestGoal) +
        ' by ' + (stats.fastestGoalTeam === 'red' ? playerName : oppName) + '!';
    $('ftStats').innerHTML =
      '<div class="stat-row"><span>🎯 Shots on goal</span><b>' + playerName + ' ' + stats.shotsRed + ' — ' + stats.shotsBlue + ' ' + oppName + '</b></div>' +
      '<div class="stat-row"><span>🥅 Shots on target</span><b>' + playerName + ' ' + stats.sotRed + ' — ' + stats.sotBlue + ' ' + oppName + '</b></div>' +
      '<div class="stat-row"><span>🔄 Passes completed</span><b>' + playerName + ' ' + stats.passDoneRed + ' — ' + stats.passDoneBlue + ' ' + oppName + '</b></div>' +
      '<div class="stat-row"><span>⚽ Possession</span><b>' + (function () { var t = stats.possRed + stats.possBlue; var pr = t > 0.5 ? Math.round(stats.possRed / t * 100) : 50; return pr + '% – ' + (100 - pr) + '%'; })() + '</b></div>' +
      '<div class="stat-row"><span>⚽ Goals</span><b>' + playerName + ' ' + score.red + ' — ' + score.blue + ' ' + oppName + '</b></div>' +
      '<div class="stat-row best"><span>' + best + '</span></div>';
    $('fullTimeScreen').classList.remove('hidden');
  }

  // ---------- Draw ----------
  // Spectator stands: tiny people in 2 rows above and below the pitch.
  // They bob gently all match, and jump with arms up when cheering —
  // after a goal (cheerT) or at full-time when the player's team wins.
  function drawCrowd() {
    var cheering = cheerT > 0 || (state === 'fulltime' && crowdWin);
    for (var i = 0; i < crowd.length; i++) {
      var s = crowd[i];
      var bob = cheering
        ? Math.abs(Math.sin(crowdT * 9 + s.phase)) * 7
        : Math.sin(crowdT * 2.2 + s.phase) * 1.5;
      var y = s.baseY - bob;
      // Shirt (body).
      ctx.fillStyle = s.color;
      ctx.fillRect(s.x - 3, y - 2, 6, 7);
      // Arms: up in the air while cheering, down at the sides otherwise.
      ctx.strokeStyle = s.color; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath();
      if (cheering) {
        ctx.moveTo(s.x - 3, y - 1); ctx.lineTo(s.x - 6, y - 8);
        ctx.moveTo(s.x + 3, y - 1); ctx.lineTo(s.x + 6, y - 8);
      } else {
        ctx.moveTo(s.x - 3, y - 1); ctx.lineTo(s.x - 4.5, y + 3);
        ctx.moveTo(s.x + 3, y - 1); ctx.lineTo(s.x + 4.5, y + 3);
      }
      ctx.stroke();
      // Head with a dark hair cap.
      ctx.fillStyle = s.skin;
      ctx.beginPath(); ctx.arc(s.x, y - 5, 2.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3b2f2f';
      ctx.beginPath(); ctx.arc(s.x, y - 6, 2.8, Math.PI, 0); ctx.fill();
    }
  }

  function drawPitch() {
    // Stands: dark bands above and below the pitch, with a lighter second
    // row and a pale barrier rail where the stands meet the pitch.
    ctx.fillStyle = '#16213d';
    ctx.fillRect(0, 0, W, STAND_H);
    ctx.fillRect(0, H - STAND_H, W, STAND_H);
    ctx.fillStyle = '#1d2c4e';
    ctx.fillRect(0, 17, W, 17);
    ctx.fillRect(0, H - STAND_H, W, 17);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, STAND_H - 2, W, 2);
    ctx.fillRect(0, H - STAND_H, W, 2);
    // Mow stripes (pitch area only, between the stands).
    for (var i = 0; i < 10; i++) {
      ctx.fillStyle = i % 2 ? '#1f9d43' : '#24b24d';
      ctx.fillRect(i * 96, STAND_H, 96, H - STAND_H * 2);
    }
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3;
    ctx.strokeRect(14, STAND_H, W - 28, H - STAND_H * 2);
    ctx.beginPath(); ctx.moveTo(W / 2, STAND_H); ctx.lineTo(W / 2, H - STAND_H); ctx.stroke();
    ctx.beginPath(); ctx.arc(W / 2, H / 2, 80, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(W / 2, H / 2, 5, 0, Math.PI * 2); ctx.fill();
    // Penalty boxes.
    ctx.strokeRect(14, 150, 130, 300); ctx.strokeRect(W - 144, 150, 130, 300);
    ctx.strokeRect(14, 235, 52, 130); ctx.strokeRect(W - 66, 235, 52, 130);
    // Penalty spots.
    ctx.beginPath(); ctx.arc(104, 300, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(W - 104, 300, 4, 0, Math.PI * 2); ctx.fill();
    // Goals (nets).
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.fillRect(0, GOAL_TOP, 14, GOAL_BOT - GOAL_TOP);
    ctx.fillRect(W - 14, GOAL_TOP, 14, GOAL_BOT - GOAL_TOP);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.strokeRect(0, GOAL_TOP, 14, GOAL_BOT - GOAL_TOP);
    ctx.strokeRect(W - 14, GOAL_TOP, 14, GOAL_BOT - GOAL_TOP);
    // The crowd, on top of the stands.
    drawCrowd();
  }

  // Humanoid player: skin-tone head with hair, team-colour shirt with the
  // shirt number on it, and two legs that swing while the player runs.
  // (Collision radius p.r is unchanged — only the drawing changed.)
  function roundRectPath(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function gkShirtColor(team) {
    // Goalkeepers wear a distinct shirt so they stand out: bright yellow,
    // unless the player's own team already chose yellow — then bright green.
    if (team === 'red') return playerColor === '#eab308' ? '#22c55e' : '#facc15';
    return '#facc15';
  }
  function drawPlayer(p) {
    var shirtColor = p.role === 'GK' ? gkShirtColor(p.team)
      : (p.team === 'red' ? playerColor : oppColor);
    // Ground shadow under the feet.
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.beginPath(); ctx.ellipse(p.x + 2, p.y + 23, 15, 5, 0, 0, Math.PI * 2); ctx.fill();
    // Active-player ring (encloses the whole figure).
    if (p === active && state === 'playing') {
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y - 1, 24, 0, Math.PI * 2); ctx.stroke();
    }
    // Legs: two short dark legs, swinging alternately while running.
    var moving = Math.hypot(p.vx, p.vy) > 0.5;
    var swing = moving ? Math.sin(crowdT * 12 + p.num * 1.3) * 4 : 0;
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x - 5, p.y + 8); ctx.lineTo(p.x - 5 + swing, p.y + 21);
    ctx.moveTo(p.x + 5, p.y + 8); ctx.lineTo(p.x + 5 - swing, p.y + 21);
    ctx.stroke();
    // Shirt: rounded rectangle in the team colour, white outline.
    roundRectPath(p.x - 13, p.y - 9, 26, 18, 5);
    ctx.fillStyle = shirtColor; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    // Arms: short sleeves at the sides of the shirt.
    ctx.strokeStyle = shirtColor; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x - 13, p.y - 5); ctx.lineTo(p.x - 17, p.y + 3);
    ctx.moveTo(p.x + 13, p.y - 5); ctx.lineTo(p.x + 17, p.y + 3);
    ctx.stroke();
    // Shirt number, clearly readable.
    ctx.fillStyle = p.role === 'GK' ? '#111827' : '#fff';
    ctx.font = 'bold 12px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(p.num), p.x, p.y);
    // Head: skin-tone circle with a dark hair cap on top.
    ctx.fillStyle = '#f2c89b';
    ctx.beginPath(); ctx.arc(p.x, p.y - 15, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3b2f2f';
    ctx.beginPath(); ctx.arc(p.x, p.y - 17, 7, Math.PI, 0); ctx.fill();
    // Name under the figure, with a dark outline so it stays readable
    // even when another player stands close behind.
    ctx.font = 'bold 10px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.65)';
    ctx.strokeText(p.name, p.x, p.y + 30);
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.fillText(p.name, p.x, p.y + 30);
    // Ball carrier: a bright "9 BIMA" label above the player with the ball.
    if (state === 'playing' && dist(p, ball) < 34) {
      var lbl = p.num + ' ' + p.name;
      ctx.font = 'bold 11px Arial';
      var lw = ctx.measureText(lbl).width + 12;
      var lx = clamp(p.x - lw / 2, 4, W - lw - 4), ly = p.y - p.r - 26;
      ctx.fillStyle = 'rgba(0,0,0,.7)';
      ctx.fillRect(lx, ly, lw, 16);
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.5; ctx.strokeRect(lx, ly, lw, 16);
      ctx.fillStyle = '#fde047'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(lbl, p.x, ly + 8);
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawPitch();
    // Centre-circle kickoff animation: expanding ring from the spot.
    if (kickoffT > 0) {
      ctx.save();
      ctx.globalAlpha = kickoffT;
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(W / 2, H / 2, 20 + (1 - kickoffT) * 130, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#facc15'; ctx.font = 'bold 22px Arial'; ctx.textAlign = 'center';
      ctx.fillText('KICK OFF!', W / 2, H / 2 - 100);
      ctx.restore();
    }
    // Crowd cheer visual after a goal.
    if (cheerT > 0) {
      var bounce = Math.abs(Math.sin(cheerT * 10)) * 8;
      ctx.save();
      ctx.font = 'bold 30px Arial'; ctx.textAlign = 'center';
      ctx.fillText('🎉👏🎉', W / 2, 70 - bounce);
      ctx.font = 'bold 20px Arial'; ctx.fillStyle = '#fde047';
      ctx.fillText('CROWD GOES WILD!', W / 2, 100 - bounce);
      ctx.restore();
    }
    // Mouse target marker.
    if (mouseTarget && state === 'playing') {
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(mouseTarget.x, mouseTarget.y, 10, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(mouseTarget.x - 14, mouseTarget.y); ctx.lineTo(mouseTarget.x + 14, mouseTarget.y); ctx.stroke();
    }
    allPlayers.forEach(drawPlayer);
    // Ball motion trail (fading white dots behind the ball).
    for (var ti = 0; ti < ballTrail.length; ti++) {
      var tp = ballTrail[ti];
      ctx.globalAlpha = (ti / ballTrail.length) * 0.35;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(tp.x, tp.y, 3 + (ti / ballTrail.length) * 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Pass line (brief, fading).
    if (passLine && state === 'playing') {
      ctx.save();
      ctx.globalAlpha = Math.max(0, passLine.t / 0.35);
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3; ctx.setLineDash([8, 6]);
      ctx.beginPath(); ctx.moveTo(passLine.x1, passLine.y1); ctx.lineTo(passLine.x2, passLine.y2); ctx.stroke();
      ctx.restore();
    }
    // Ball shadow + ball.
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.beginPath(); ctx.ellipse(ball.x + 2, ball.y + 4, 10, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(ball.x - 2, ball.y - 2, 3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(ball.x + 4, ball.y + 3, 2, 0, Math.PI * 2); ctx.fill();
    // Stamina bar under the active player (drains while sprinting).
    // Sits below the name label of the taller humanoid figure.
    if (state === 'playing' && (sprinting || stamina < 100)) {
      var sw = 44, sx = active.x - sw / 2, sy = active.y + active.r + 24;
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(sx - 1, sy - 1, sw + 2, 7);
      ctx.fillStyle = stamina > 40 ? '#4ade80' : (stamina > 15 ? '#facc15' : '#ef4444');
      ctx.fillRect(sx, sy, sw * (stamina / 100), 5);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 8px Arial'; ctx.textAlign = 'center';
      ctx.fillText('⚡ STAMINA', active.x, sy + 15);
    }
    // Shot-power bar while Space is held (above the active player, clear
    // of the head and the ball-carrier label).
    if (charging && state === 'playing') {
      var bw = 56, bx = active.x - bw / 2, by = active.y - active.r - 36;
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(bx - 2, by - 2, bw + 4, 12);
      ctx.fillStyle = charge < 0.5 ? '#facc15' : (charge < 0.85 ? '#fb923c' : '#ef4444');
      ctx.fillRect(bx, by, bw * charge, 8);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.strokeRect(bx - 2, by - 2, bw + 4, 12);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 10px Arial'; ctx.textAlign = 'center';
      ctx.fillText('POWER', active.x, by - 5);
    }
    // Mini-map (bottom-right, above the bottom stand): whole pitch, all players + ball.
    var mx = W - 168, my = H - STAND_H - 92, mw = 150, mh = 84;
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(mx - 4, my - 4, mw + 8, mh + 8);
    ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.5; ctx.strokeRect(mx - 4, my - 4, mw + 8, mh + 8);
    ctx.strokeStyle = 'rgba(255,255,255,.5)';
    ctx.strokeRect(mx, my, mw, mh);
    ctx.beginPath(); ctx.moveTo(mx + mw / 2, my); ctx.lineTo(mx + mw / 2, my + mh); ctx.stroke();
    ctx.beginPath(); ctx.arc(mx + mw / 2, my + mh / 2, 12, 0, Math.PI * 2); ctx.stroke();
    reds.forEach(function (p) {
      ctx.fillStyle = playerColor;
      ctx.beginPath(); ctx.arc(mx + p.x / W * mw, my + p.y / H * mh, p === active ? 4 : 3, 0, Math.PI * 2); ctx.fill();
    });
    blues.forEach(function (p) {
      ctx.fillStyle = oppColor;
      ctx.beginPath(); ctx.arc(mx + p.x / W * mw, my + p.y / H * mh, 3, 0, Math.PI * 2); ctx.fill();
    });
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(mx + ball.x / W * mw, my + ball.y / H * mh, 3.5, 0, Math.PI * 2); ctx.fill();
    // Shot-speed readout (fades after ~1.6s).
    if (shotSpeedT > 0 && state === 'playing') {
      ctx.save();
      ctx.globalAlpha = Math.min(1, shotSpeedT);
      ctx.font = 'bold 22px Arial'; ctx.textAlign = 'center';
      ctx.fillStyle = '#fde047';
      ctx.fillText(shotSpeedText, W / 2, 130);
      ctx.restore();
    }
    // Confetti on top of everything.
    confetti.forEach(function (c) {
      ctx.save();
      ctx.translate(c.x, c.y); ctx.rotate(c.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, c.life));
      ctx.fillStyle = c.color; ctx.fillRect(-c.size / 2, -c.size / 4, c.size, c.size / 2);
      ctx.restore();
    });
  }

  // ---------- Flow ----------
  function loop(ts) {
    var dt = Math.min(0.05, (ts - lastTime) / 1000 || 0);
    lastTime = ts;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  function applyRound() {
    var r = TOURNEY_ROUNDS[tourney.round];
    oppName = r.oppName; oppColor = r.oppColor; oppSpeedFactor = r.speed;
  }

  function startMatch(modeArg) {
    if (modeArg === 'tournament') {
      mode = 'tournament';
      if (!tourney || tourney.over) tourney = { round: 0, over: false };
      applyRound();
    } else {
      mode = 'quick';
      tourney = null; oppName = 'BLUE'; oppColor = '#3b82f6'; oppSpeedFactor = 1;
    }
    score.red = 0; score.blue = 0; timeLeft = MATCH_LEN;
    stats = { shotsRed: 0, shotsBlue: 0, fastestGoal: null, fastestGoalTeam: '',
      possRed: 0, possBlue: 0, passesRed: 0, passesBlue: 0, passDoneRed: 0, passDoneBlue: 0,
      sotRed: 0, sotBlue: 0, lastShot: null, passPending: null };
    confetti = []; charging = false; charge = 0; cheerT = 0; crowdWin = false;
    stamina = 100; sprinting = false; momentum = 0; shotSpeedText = ''; shotSpeedT = 0;
    setTicker('📺 Kick-off! ' + playerName + ' vs ' + oppName +
      (mode === 'tournament' ? ' — ' + TOURNEY_ROUNDS[tourney.round].name + ' — good luck!' : ' — good luck!'));
    resetPositions('red');
    updateHUD();
    $('startScreen').classList.add('hidden');
    $('pauseScreen').classList.add('hidden');
    $('fullTimeScreen').classList.add('hidden');
    state = 'playing';
    whistle();
  }
  function restartMatch() { startMatch(mode); }
  function togglePause() {
    if (state === 'playing') { state = 'paused'; $('pauseScreen').classList.remove('hidden'); }
    else if (state === 'paused') { state = 'playing'; $('pauseScreen').classList.add('hidden'); }
  }

  // Tournament bracket screen (QF → SF → Final) shown before the first
  // match and again after each round, with results filled in.
  function renderBracket() {
    var rows = TOURNEY_ROUNDS.map(function (r, i) {
      var status = tourneyResults[i];
      var you = i === (tourney ? tourney.round : 0) ? ' 👈 next' : '';
      return '<div class="bracket-row"><span>' + (i + 1) + '. ' + r.name + '</span><span>' +
        playerName + ' vs ' + r.oppName + '</span><b>' + status + you + '</b></div>';
    }).join('');
    $('bracketList').innerHTML = rows;
    $('bracketStartBtn').textContent = tourney && tourney.round > 0
      ? '▶ Start ' + TOURNEY_ROUNDS[tourney.round].name
      : '▶ Start Quarter-Final';
  }
  function showBracket() {
    renderBracket();
    $('startScreen').classList.add('hidden');
    $('fullTimeScreen').classList.add('hidden');
    $('bracketScreen').classList.remove('hidden');
  }

  // Main menu: pick a team colour, then a mode.
  var colourBtns = document.querySelectorAll('.colour-btn');
  function setTeamColour(name, color) {
    playerName = name; playerColor = color;
    colourBtns.forEach(function (b) { b.classList.toggle('selected', b.dataset.color === color); });
    updateHUD();
  }
  colourBtns.forEach(function (b) {
    b.addEventListener('click', function () { setTeamColour(b.dataset.name, b.dataset.color); });
  });
  $('startBtn').addEventListener('click', function () { startMatch('quick'); });
  $('tourneyBtn').addEventListener('click', function () {
    // Open the bracket first; the bracket button starts the first match.
    mode = 'tournament';
    tourney = { round: 0, over: false };
    tourneyResults = ['-', '-', '-'];
    applyRound();
    showBracket();
  });
  $('bracketStartBtn').addEventListener('click', function () {
    $('bracketScreen').classList.add('hidden');
    startMatch('tournament');
  });
  $('playAgainBtn').addEventListener('click', function () {
    // Tournament: advancing shows the updated bracket before the next round;
    // a finished (over) tournament restarts from the Quarter-Final bracket.
    if (mode === 'tournament' && advancing) { tourney.round++; advancing = false; applyRound(); showBracket(); return; }
    else if (mode === 'tournament' && tourney && tourney.over) { tourney = null; tourneyResults = ['-', '-', '-']; showBracket(); return; }
    startMatch(mode);
  });
  $('resumeBtn').addEventListener('click', togglePause);
  $('pauseBtn').addEventListener('click', togglePause);
  $('restartBtn').addEventListener('click', restartMatch);
  $('restartBtn2').addEventListener('click', restartMatch);
  $('soundBtn').addEventListener('click', function () {
    soundOn = !soundOn;
    this.textContent = soundOn ? '🔊 Sound: On' : '🔇 Sound: Off';
  });

  updateHUD();
  resetPositions('red');
  state = 'start';
  requestAnimationFrame(loop);
})();

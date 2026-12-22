// 海士町 合体パズル(試作)
// アイテムの設定と進化の順番は items.json。ここには書かない。
(() => {
  'use strict';
  const { Engine, Bodies, Body, Composite, Events, Common } = Matter;
  Common.setDecomp(window.decomp);

  // ---- 世界の大きさ(論理座標。画面に合わせて拡大縮小する) ----
  const W = 400;              // 世界の幅
  // 箱の深さは、画面いっぱいの横幅になるように fitWorld() で決める(この範囲で)
  const DEPTH_MIN = 340, DEPTH_MAX = 560;
  let BOX_DEPTH = 500;
  const BOX_L = 10, BOX_R = W - 10;
  // 上の余白は、落ちてくるもののうち一番背の高いものに合わせて load() で決める
  let BOX_TOP = 120;          // 箱のふち = あふれ判定の線
  let BOX_B = BOX_TOP + BOX_DEPTH;
  let H = BOX_B + 6;          // 世界の高さ
  const WALL = 60;

  // ---- 遊びの調整 ----
  const BASE_R = 23;          // 1番目の大きさ(同じ面積の円の半径)
  const GROW = 1.18;          // 1段ごとの大きさの倍率
  const DROP_WEIGHTS = [30, 25, 20, 15, 10]; // 落ちてくる5つの出やすさ
  const DROP_COOLDOWN = 550;  // 次を落とせるまで(ms)
  const LINE_FULL = 0.5;      // 線の幅のこれだけがふさがったら終わり
  const OVER_GRACE = 2000;    // 線を越えてから終わるまで(ms)
  const SETTLE_AGE = 1200;    // 落としてからこの時間までは判定しない(ms)
  const HIT_SCALE = 1;        // 当たり判定は見た目と同じ大きさ(小さいと、めり込んで見える)
  const LEVEL_COLORS = ['#f2c14e', '#f08a4b', '#d96c75', '#9b6bb3', '#5b8bd9', '#4fb3a9', '#7bbf5a', '#c49a6c', '#8a6d5a', '#c0504d', '#2f5d62', '#3d6b33'];

  // ---- 状態 ----
  let cfg, evo, images = {}, hitboxes = {};
  let engine, held, nextLevel, canDropAt = 0, score = 0, best = 0, topLevel = 0;
  let overSince = null, gameOver = false, holdX = W / 2, started = false;
  let effects = [];
  // 遊んだ記録用(track.js に渡す)。g: 開いてから何回目のゲームか
  // playId: ゲーム1回ごとの印。閉じて続きから遊んでも同じなので、しまのわの分析で1回と数えられる
  let gameNo = 0, drops = 0, playMs = 0, playId = '';
  let pausedAt = null;        // 一時中断した時刻。遊んでいるあいだは null
  const T = window.track || { start() {}, end() {}, game() {} };
  const gameInfo = () => ({ g: gameNo, p: playId, score, top: topLevel, drops, ms: Math.round(playMs) });
  T.game(() => (drops > 0 && !gameOver ? gameInfo() : null));
  let seen = new Set();       // これまでに出したもの(キャラクター一覧で見せる)。ゲームをまたいで残る
  const bodies = new Set();

  const $ = (id) => document.getElementById(id);
  // 端末に覚えておく(使えないブラウザでも止まらないように)
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; /* 覚えられなくても遊べる */ } },
    del: (k) => { try { localStorage.removeItem(k); } catch (e) { /* なし */ } },
  };
  // スマホに古い画像やデータが残らないように、毎回読み直す(試作のあいだだけ)
  const fresh = (url) => (window.PUBLISHED ? url : url + (url.includes('?') ? '&' : '?') + 'v=' + (window.V || Date.now()));
  const canvas = $('game'), ctx = canvas.getContext('2d');
  let scale = 1, dpr = 1;

  // ---- 読み込み ----
  async function load() {
    cfg = await (await fetch(fresh('items.json'), { cache: 'no-store' })).json();
    evo = cfg.evolution.map((id, i) => ({ id, level: i, ...cfg.items[id] }));
    await Promise.all(evo.map(async (it) => {
      if (it.image) images[it.id] = await loadImage(it.image);
      if (it.hitbox) {
        try { hitboxes[it.id] = await (await fetch(fresh(it.hitbox), { cache: 'no-store' })).json(); } catch (e) { /* 丸で代用 */ }
      }
    }));
    layout();
    best = Number(store.get('ama-gattai-best') || 0);
    try { seen = new Set(JSON.parse(store.get('ama-gattai-seen') || '[]')); } catch (e) { seen = new Set(); }
    evo.slice(0, cfg.drop_count).forEach((it) => seen.add(it.id)); // 落ちてくるものは最初から見えている
  }
  // 大きさを決める。全体の大きさ(base_r)・段ごとの倍率(grow)・1つずつの size は items.json
  function layout() {
    const baseR = cfg.base_r || BASE_R, grow = cfg.grow || GROW;
    evo.forEach((it) => { it.size = (cfg.items[it.id] || {}).size; it.r = baseR * Math.pow(grow, it.level) * (it.size || 1); prepare(it); });
    // 持っているときに上が切れない高さと、箱のふちの高さを決める
    const drops = evo.slice(0, cfg.drop_count);
    // 持っているものは底をふちにそろえるので、いちばん背の高いものが入る分だけ空ける
    BOX_TOP = Math.max(...drops.map((it) => (it.kind === 'polygon' ? it.h : it.r * 2))) + 16;
  }
  // 持っているものの高さ。大きさに関係なく、底が箱のふちのすぐ上にくる
  function holdY(level) {
    const it = evo[level];
    return BOX_TOP - 8 - (it.kind === 'polygon' ? it.h + it.drawOff.y : it.r);
  }
  // 画像はいったん取ってきてから読む(公開先のページでは、ファイルを直接 <img> で読めないことがあるため)
  async function loadImage(src) {
    let url = fresh(src);
    try { const r = await fetch(url, { cache: 'no-store' }); if (r.ok) url = URL.createObjectURL(await r.blob()); } catch (e) { /* そのまま読む */ }
    return new Promise((res) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => res(null); // 画像がなければ色と名前で描く
      img.src = url;
    });
  }

  // ---- 形を作る ----
  // 形はどれも画像の輪郭(hitbox)。同じ段なら面積がだいたい同じになるように大きさを決める
  const BODY_OPTS = { restitution: 0.1, friction: 0.4, frictionStatic: 0.7, frictionAir: 0.012, slop: 0.02, density: 0.0012, label: 'item' };
  function polyArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]; a += x1 * y2 - x2 * y1; }
    return Math.abs(a) / 2;
  }
  function asCircle(it) { it.kind = 'circle'; it.w = it.h = it.r * 2; }
  function prepare(it) {
    const hb = hitboxes[it.id];
    if (it.shape !== 'polygon' || !hb) return asCircle(it);
    // 中身の面積と外枠の面積の間をとって大きさを決める(イカのようにすき間の多いものが大きくなりすぎない)
    const area = Math.sqrt((hb.area || polyArea(hb.hitbox)) * hb.width * hb.height);
    const s = Math.sqrt((Math.PI * it.r * it.r) / area);
    it.w = hb.width * s; it.h = hb.height * s;
    // 当たり判定の点。画像の真ん中を原点にして、見た目より少し小さく
    it.verts = hb.hitbox.map(([px, py]) => ({ x: (px - hb.width / 2) * s * HIT_SCALE, y: (py - hb.height / 2) * s * HIT_SCALE }));
    const probe = buildPoly(it, 0, 0);
    if (!probe) return asCircle(it);
    it.kind = 'polygon';
    // 体の位置(重心)から見て、画像の左上がどこにあるか
    const minX = Math.min(...it.verts.map((v) => v.x)), minY = Math.min(...it.verts.map((v) => v.y));
    it.drawOff = {
      x: probe.bounds.min.x - probe.position.x - minX - it.w / 2,
      y: probe.bounds.min.y - probe.position.y - minY - it.h / 2,
    };
  }
  function buildPoly(it, x, y) {
    const b = Bodies.fromVertices(x, y, [it.verts.map((v) => ({ x: v.x, y: v.y }))], { ...BODY_OPTS }, false, 0.01, 1);
    return b && b.vertices && b.vertices.length >= 3 ? b : null;
  }
  function makeBody(level, x, y) {
    const it = evo[level];
    const body = it.kind === 'polygon' ? buildPoly(it, x, y) : Bodies.circle(x, y, it.r * HIT_SCALE, { ...BODY_OPTS });
    body.level = level;
    body.born = performance.now();
    return body;
  }

  // ---- 始める ----
  // saved: 前に遊びかけたゲーム(readSave)。なければ新しいゲーム
  function start(saved) {
    // 遊びかけは、そのときの箱の深さのまま戻す(画面の高さが変わっていても、盤面はずれない)
    if (saved) setDepth(saved.depth); else { fitWorld(); store.del(SAVE); }
    resize();
    if (engine) { Composite.clear(engine.world, false); Engine.clear(engine); }
    engine = Engine.create({ positionIterations: 20, velocityIterations: 14 });
    engine.gravity.y = 1;
    const wallOpts = { isStatic: true, friction: 0.4, label: 'wall' };
    Composite.add(engine.world, [
      Bodies.rectangle(W / 2, BOX_B + WALL / 2, W + WALL * 2, WALL, wallOpts),
      Bodies.rectangle(BOX_L - WALL / 2, H / 2, WALL, H * 2, wallOpts),
      Bodies.rectangle(BOX_R + WALL / 2, H / 2, WALL, H * 2, wallOpts),
    ]);
    Events.on(engine, 'collisionStart', onCollide);
    Events.on(engine, 'collisionActive', onCollide);
    bodies.clear(); effects = []; lineCover = [];
    score = 0; topLevel = 0; overSince = null; gameOver = false; canDropAt = 0;
    gameNo++; drops = 0; playMs = 0; pausedAt = null;
    playId = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
    held = randomDrop(); nextLevel = randomDrop();
    $('over').hidden = true; $('paused').hidden = true;
    if (saved) putBack(saved);
    updateHud(); buildRoad();
  }
  function randomDrop() {
    const n = Math.min(cfg.drop_count, evo.length, DROP_WEIGHTS.length);
    const ws = DROP_WEIGHTS.slice(0, n), sum = ws.reduce((a, b) => a + b, 0);
    let r = Math.random() * sum;
    for (let i = 0; i < n; i++) { if ((r -= ws[i]) < 0) return i; }
    return 0;
  }

  // ---- 一時中断と、続きから ----
  // 遊びかけの盤面をこのブラウザに覚えておく。ゲームが終わるか、やり直したら消す
  const SAVE = 'ama-gattai-save';
  // 進化の順番や大きさを変えたら、前の盤面は合わないので使わない
  const rules = () => JSON.stringify([cfg.drop_count, cfg.base_r, cfg.grow, evo.map((it) => [it.id, it.size || 1])]);
  function save() {
    if (gameOver || drops === 0) return false;
    const now = pausedAt ?? performance.now(); // 経過した時間は、中断した時点で数える
    return store.set(SAVE, JSON.stringify({
      rules: rules(), depth: BOX_DEPTH, playId, score, top: topLevel, drops, ms: playMs, held, next: nextLevel, holdX,
      wait: Math.max(0, canDropAt - now), over: overSince == null ? null : now - overSince,
      items: [...bodies].map((b) => {
        const v = Body.getVelocity(b);
        return [b.level, b.position.x, b.position.y, b.angle, v.x, v.y, Body.getAngularVelocity(b), Math.min(SETTLE_AGE, now - b.born)];
      }),
    }));
  }
  function readSave() {
    try {
      const s = JSON.parse(store.get(SAVE));
      if (!s || s.rules !== rules() || !(s.drops > 0) || !Array.isArray(s.items)) return null;
      const lv = (n) => Number.isInteger(n) && n >= 0 && n < evo.length;
      const ok = lv(s.held) && lv(s.next) && lv(s.top) && [s.depth, s.score, s.ms, s.holdX, s.wait].every(Number.isFinite)
        && s.items.every((i) => Array.isArray(i) && i.length === 8 && lv(i[0]) && i.every(Number.isFinite));
      return ok ? s : null;
    } catch (e) { return null; }
  }
  function putBack(s) {
    const now = performance.now();
    ({ playId, score, drops, held, holdX } = s);
    topLevel = s.top; playMs = s.ms; nextLevel = s.next;
    canDropAt = now + s.wait; overSince = s.over == null ? null : now - s.over;
    for (const [level, x, y, angle, vx, vy, spin, age] of s.items) {
      const b = makeBody(level, x, y);
      Body.setAngle(b, angle); Body.setVelocity(b, { x: vx, y: vy }); Body.setAngularVelocity(b, spin);
      b.born = now - age;
      add(b);
    }
    started = true; $('hint').classList.add('gone');
  }
  // 中断の画面。ask: 中断するか聞く / saved: 保存した / back: 離れて戻ってきた・開き直した
  function showPaused(how, kept) {
    $('pausedTitle').textContent = how === 'ask' ? '一時中断しますか?' : how === 'back' ? '続きがあります' : kept ? '保存しました' : '保存できませんでした';
    $('pausedTitle').classList.toggle('ok', how === 'saved' && kept);
    $('pausedNote').textContent = kept ? '閉じて大丈夫です' : '閉じると、このゲームは消えます';
    $('pausedNote').hidden = how !== 'saved';
    $('pausedScore').textContent = score;
    $('keep').hidden = $('back').hidden = how !== 'ask';
    $('resume').hidden = how === 'ask';
    $('restart').hidden = how === 'saved';
    $('paused').hidden = false;
  }
  function pause(how) {
    if (gameOver || drops === 0) return;
    if (pausedAt == null) { pausedAt = performance.now(); pressing = false; }
    save(); // 聞いているあいだに閉じられても、続きから遊べるように
    showPaused(how);
  }
  function resume() {
    if (pausedAt == null) return;
    // 止まっていた分だけ、時刻で数えているものをずらす
    const gap = performance.now() - pausedAt;
    for (const b of bodies) b.born += gap;
    for (const e of effects) e.t += gap;
    canDropAt += gap; if (overSince != null) overSince += gap;
    pausedAt = null;
    $('paused').hidden = true;
  }

  // ---- 合体 ----
  function onCollide(ev) {
    for (const pair of ev.pairs) {
      const a = pair.bodyA.parent, b = pair.bodyB.parent;
      if (a === b || a.label !== 'item' || b.label !== 'item') continue;
      if (a.level !== b.level || a.merging || b.merging) continue;
      a.merging = b.merging = true;
      queueMicrotask(() => merge(a, b));
    }
  }
  function merge(a, b) {
    if (!bodies.has(a) || !bodies.has(b)) return;
    const level = a.level;
    const x = (a.position.x + b.position.x) / 2, y = (a.position.y + b.position.y) / 2;
    remove(a); remove(b);
    if (level === evo.length - 1) {
      // 最後のもの同士は、くっつくと消える
      addScore(100);
      effects.push({ x, y, t: performance.now(), r: evo[level].r * 2, big: true, text: '+100' });
      return;
    }
    const nb = makeBody(level + 1, x, y);
    Body.setVelocity(nb, { x: (a.velocity.x + b.velocity.x) / 2, y: (a.velocity.y + b.velocity.y) / 2 });
    nb.born = 0; // 合体でできたものは、すぐあふれ判定に入る
    add(nb);
    const pts = ((level + 2) * (level + 1)) / 2; // 段が上がるほど高い(1, 3, 6, 10…)
    addScore(pts);
    effects.push({ x, y, t: performance.now(), r: evo[level + 1].r, text: '+' + pts });
    if (level + 1 > topLevel) topLevel = level + 1;
    if (!seen.has(evo[level + 1].id)) unlock(evo[level + 1]);
    buildRoad();
  }
  function add(b) { bodies.add(b); Composite.add(engine.world, b); }
  function remove(b) { bodies.delete(b); Composite.remove(engine.world, b); }
  function addScore(p) { score += p; updateHud(); }

  // ---- 落とす ----
  function drop() {
    const now = performance.now();
    if (gameOver || pausedAt != null || now < canDropAt || held == null) return;
    const it = evo[held];
    const b = makeBody(held, clampX(holdX, held), holdY(held));
    Body.setAngle(b, (Math.random() - 0.5) * 0.2);
    add(b);
    held = nextLevel; nextLevel = randomDrop();
    canDropAt = now + DROP_COOLDOWN;
    if (!started) { started = true; $('hint').classList.add('gone'); }
    if (drops++ === 0) T.start(gameNo);
    save(); // 急に閉じられても、ここまでは残る
    updateHud();
  }
  function clampX(x, level) {
    const half = evo[level].w / 2;
    return Math.max(BOX_L + half + 1, Math.min(BOX_R - half - 1, x));
  }

  // ---- あふれ判定 ----
  // 終わりの判定(どちらかが OVER_GRACE のあいだ続いたら終わり)
  //  ① 線の幅の LINE_FULL 以上が、止まったものでふさがった
  //  ② 器からあふれた:体の半分より上(重心)が線より上に出た/箱の外にこぼれた
  let lineCover = []; // 線をふさいでいる区間 [左, 右](描く用)
  function crossAt(body, y) {
    // 体(いくつかの凸の部品)が高さ y の横線と重なる左右のはし
    let lo = Infinity, hi = -Infinity;
    const parts = body.parts.length > 1 ? body.parts.slice(1) : body.parts;
    for (const p of parts) {
      const vs = p.vertices;
      for (let i = 0; i < vs.length; i++) {
        const a = vs[i], c = vs[(i + 1) % vs.length];
        if ((a.y - y) * (c.y - y) > 0 || a.y === c.y) continue;
        const x = a.x + ((y - a.y) / (c.y - a.y)) * (c.x - a.x);
        lo = Math.min(lo, x); hi = Math.max(hi, x);
      }
    }
    return lo < hi ? [Math.max(BOX_L, lo), Math.min(BOX_R, hi)] : null;
  }
  function checkOver(now) {
    let spill = false;
    const segs = [];
    for (const b of bodies) {
      if (now - b.born < SETTLE_AGE) continue;
      const still = Math.abs(b.velocity.y) < 1.5;
      if (b.position.y > BOX_B + 40 || b.position.x < BOX_L - 20 || b.position.x > BOX_R + 20) spill = true;
      if (!still || b.bounds.min.y >= BOX_TOP) continue;
      if (b.position.y < BOX_TOP) spill = true;
      const seg = crossAt(b, BOX_TOP);
      if (seg) segs.push(seg);
    }
    // 重なった区間をまとめて、ふさがった長さを出す
    segs.sort((p, q) => p[0] - q[0]);
    lineCover = [];
    for (const sg of segs) {
      const last = lineCover[lineCover.length - 1];
      if (last && sg[0] <= last[1]) last[1] = Math.max(last[1], sg[1]); else lineCover.push([...sg]);
    }
    const covered = lineCover.reduce((t, [l, r]) => t + (r - l), 0) / (BOX_R - BOX_L);
    if (spill || covered >= LINE_FULL) {
      if (overSince == null) overSince = now;
      if (now - overSince > OVER_GRACE) endGame();
    } else overSince = null;
  }
  function endGame() {
    gameOver = true; store.del(SAVE);
    const isBest = score > best;
    if (isBest) { best = score; store.set('ama-gattai-best', String(best)); }
    T.end({ ...gameInfo(), why: 'over', best: isBest });
    $('overScore').textContent = score;
    $('overBest').textContent = isBest ? 'ベスト更新!' : 'ベスト ' + best + ' 点';
    const it = evo[topLevel];
    $('overReach').innerHTML = '';
    $('overReach').append(picOf(it), document.createTextNode(it.name));
    $('over').hidden = false;
    if (window.rank) window.rank.over({ ...gameInfo(), best: isBest, pic: boardPic() }, () => start());
    updateHud();
  }

  // 終わったときの盤面を、箱の中だけ小さな絵にする(順位に付ける。rank.js)。端末の画面ではなく、ゲームの絵だけ
  // webp が作れないブラウザ(iPhone の Safari など)は jpeg。作れなければ付けない
  function boardPic() {
    try {
      draw(performance.now()); // 持っているもの・ガイドの線を消した、終わったときの形に描きなおす
      const out = document.createElement('canvas'), k = canvas.width / W;
      const x0 = Math.max(0, (BOX_L - 4) * k), w0 = Math.min(canvas.width - x0, (BOX_R - BOX_L + 8) * k);
      out.width = 360; out.height = Math.round(out.width * canvas.height / w0);
      const c = out.getContext('2d');
      c.fillStyle = '#d6eaea'; c.fillRect(0, 0, out.width, out.height);
      c.drawImage(canvas, x0, 0, w0, canvas.height, 0, 0, out.width, out.height);
      const webp = out.toDataURL('image/webp', 0.8);
      return webp.startsWith('data:image/webp') ? webp : out.toDataURL('image/jpeg', 0.85);
    } catch (e) { return null; }
  }

  // ---- 画面の表示(点数・つぎ・進化の順番) ----
  function picOf(it) {
    const img = images[it.id];
    if (img) { const el = document.createElement('img'); el.src = img.src; el.alt = it.name; return el; }
    const el = document.createElement('div');
    el.className = 'pic'; el.style.background = LEVEL_COLORS[it.level % LEVEL_COLORS.length];
    el.style.display = 'grid'; el.style.placeItems = 'center'; el.style.color = '#fff'; el.style.fontSize = '10px';
    el.textContent = it.name.slice(0, 4);
    return el;
  }
  function updateHud() {
    $('score').textContent = score;
    $('best').textContent = Math.max(best, score);
    $('pause').hidden = drops === 0; // まだ何も落としていないときは、止めるものがない
    const nx = $('next'); nx.innerHTML = '';
    if (nextLevel != null) nx.append(picOf(evo[nextLevel]));
  }
  function buildRoad() {
    const road = $('road'); road.innerHTML = '';
    evo.forEach((it, i) => {
      const open = seen.has(it.id);
      const cell = document.createElement('div');
      cell.className = 'road-item' + (open ? ' got' : ' secret') + (i === topLevel && i >= cfg.drop_count ? ' top' : '') + (it.id === justUnlocked ? ' new' : '');
      const pic = document.createElement('div'); pic.className = 'pic';
      if (!open) { pic.textContent = '?'; cell.title = 'まだ出ていない'; }
      else {
        cell.title = it.name;
        const img = images[it.id];
        if (img) { const el = document.createElement('img'); el.src = img.src; el.alt = it.name; pic.append(el); }
        else { pic.style.background = LEVEL_COLORS[i % LEVEL_COLORS.length]; pic.textContent = it.name.slice(0, 3); }
      }
      cell.append(pic); road.append(cell);
    });
  }
  // はじめて出たものを、キャラクター一覧に出す
  let justUnlocked = null, unlockTimer = 0;
  function unlock(it) {
    seen.add(it.id);
    store.set('ama-gattai-seen', JSON.stringify([...seen]));
    justUnlocked = it.id;
    const box = $('unlock'); box.innerHTML = '';
    const img = images[it.id];
    if (img) { const el = document.createElement('img'); el.src = img.src; el.alt = ''; box.append(el); }
    const t = document.createElement('div'); t.innerHTML = '<small>はじめて出た!</small>';
    const nm = document.createElement('b'); nm.textContent = it.name + ' 解放'; t.append(nm); box.append(t);
    box.classList.remove('show'); void box.offsetWidth; box.classList.add('show');
    clearTimeout(unlockTimer);
    unlockTimer = setTimeout(() => { box.classList.remove('show'); justUnlocked = null; buildRoad(); }, 2400);
  }

  // ---- 描く ----
  function fitWorld() {
    const stage = $('stage');
    const ideal = (W * stage.clientHeight) / stage.clientWidth; // 横幅いっぱいにしたときの世界の高さ
    setDepth(Math.round(Math.max(DEPTH_MIN, Math.min(DEPTH_MAX, ideal - BOX_TOP - 6))));
  }
  function setDepth(depth) {
    BOX_DEPTH = depth;
    BOX_B = BOX_TOP + BOX_DEPTH;
    H = BOX_B + 6;
  }
  function resize() {
    const stage = $('stage');
    const sw = stage.clientWidth, sh = stage.clientHeight;
    scale = Math.min(sw / W, sh / H);
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.style.width = W * scale + 'px'; canvas.style.height = H * scale + 'px';
    canvas.width = Math.round(W * scale * dpr); canvas.height = Math.round(H * scale * dpr);
  }
  function draw(now) {
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // 箱
    ctx.fillStyle = '#fbf6ea';
    roundRectPath(BOX_L, BOX_TOP - 4, BOX_R - BOX_L, BOX_B - BOX_TOP + 4, 10); ctx.fill();
    ctx.strokeStyle = '#2f5d62'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(BOX_L, BOX_TOP - 4); ctx.lineTo(BOX_L, BOX_B); ctx.lineTo(BOX_R, BOX_B); ctx.lineTo(BOX_R, BOX_TOP - 4); ctx.stroke();
    // あふれの線(危ないときは赤く点滅)
    const danger = overSince != null;
    ctx.setLineDash([8, 8]); ctx.lineWidth = 2;
    ctx.strokeStyle = danger && Math.floor(now / 200) % 2 ? '#d64545' : 'rgba(47,93,98,.35)';
    ctx.beginPath(); ctx.moveTo(BOX_L, BOX_TOP); ctx.lineTo(BOX_R, BOX_TOP); ctx.stroke();
    ctx.setLineDash([]);
    // 持っているもの+落ちる場所のガイド
    if (!gameOver && held != null) {
      const x = clampX(holdX, held);
      ctx.strokeStyle = 'rgba(47,93,98,.25)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, holdY(held)); ctx.lineTo(x, BOX_B); ctx.stroke();
      ctx.globalAlpha = now < canDropAt ? 0.35 : 1;
      drawItem(evo[held], x, holdY(held), 0);
      ctx.globalAlpha = 1;
    }
    // 箱の中のもの
    for (const b of bodies) drawItem(evo[b.level], b.position.x, b.position.y, b.angle);
    // 線をふさいでいるところを太く塗る。ものの上に重ねて見えるように(半分ふさがると終わり)
    ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.strokeStyle = danger ? '#d64545' : '#e07b39';
    for (const [l, r] of lineCover) { ctx.beginPath(); ctx.moveTo(l, BOX_TOP); ctx.lineTo(r, BOX_TOP); ctx.stroke(); }
    ctx.lineCap = 'butt';
    // 合体の演出
    effects = effects.filter((e) => now - e.t < 600);
    for (const e of effects) {
      const p = (now - e.t) / 600;
      ctx.strokeStyle = `rgba(224,123,57,${1 - p})`; ctx.lineWidth = e.big ? 8 : 4;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (1 + p * 0.6), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = `rgba(47,93,98,${1 - p})`; ctx.font = `800 ${e.big ? 28 : 16}px sans-serif`; ctx.textAlign = 'center';
      ctx.fillText(e.text, e.x, e.y - e.r - 6 - p * 20);
    }
  }
  function drawItem(it, x, y, angle) {
    const img = images[it.id];
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
    if (it.kind === 'polygon' && img) {
      ctx.drawImage(img, it.drawOff.x, it.drawOff.y, it.w, it.h);
    } else {
      // 画像がないものは、色の丸に名前
      ctx.beginPath(); ctx.arc(0, 0, it.r, 0, Math.PI * 2);
      ctx.fillStyle = LEVEL_COLORS[it.level % LEVEL_COLORS.length]; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.max(9, it.r / 2.5)}px sans-serif`;
      ctx.fillText(it.name, 0, 0, it.r * 1.8);
    }
    ctx.restore();
  }
  function roundRectPath(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  // ---- 動かす ----
  let last = 0, acc = 0;
  const STEP = 1000 / 120; // 細かく刻んで、めり込みやすり抜けを減らす
  function loop(now) {
    if (pausedAt != null) { last = now; draw(pausedAt); requestAnimationFrame(loop); return; }
    if (!last) last = now;
    const dt = Math.min(100, now - last);
    acc += dt; last = now;
    if (!gameOver && drops > 0) playMs += dt; // 遊んでいた時間(画面が隠れているあいだは止まる)
    while (acc >= STEP) {
      if (!gameOver) Engine.update(engine, STEP);
      acc -= STEP;
    }
    if (!gameOver) checkOver(now);
    draw(now);
    requestAnimationFrame(loop);
  }

  // ---- 指・マウス ----
  function toWorldX(clientX) {
    const r = canvas.getBoundingClientRect();
    return (clientX - r.left) / scale;
  }
  const stage = $('stage');
  let pressing = false;
  stage.addEventListener('pointerdown', (e) => { pressing = true; holdX = toWorldX(e.clientX); stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', (e) => { if (pressing || e.pointerType === 'mouse') holdX = toWorldX(e.clientX); });
  stage.addEventListener('pointerup', (e) => { if (!pressing) return; pressing = false; holdX = toWorldX(e.clientX); drop(); });
  stage.addEventListener('pointercancel', () => { pressing = false; });

  // まだ順位に載せていない人と、記録を更新した人には、始める前に順位を出す(rank.js)
  $('again').addEventListener('click', () => { if (window.rank && !$('rankOpen').hidden) window.rank.again(); else start(); });
  $('pause').addEventListener('click', () => pause('ask'));
  $('keep').addEventListener('click', () => showPaused('saved', save()));
  $('back').addEventListener('click', resume);
  $('resume').addEventListener('click', resume);
  // ほかのアプリに切り替えた・閉じたときも、自動で中断する
  const leave = () => { if (pausedAt == null || !$('keep').hidden) pause('back'); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
  window.addEventListener('pagehide', leave);
  $('restart').addEventListener('click', () => {
    if (drops === 0 || confirm('いまのゲームを終えて、最初からやり直しますか?')) {
      if (drops > 0) T.end({ ...gameInfo(), why: 'restart' });
      start();
    }
  });
  // 下の列が並んだときやブラウザのバーが出入りしたときも、箱の大きさを決め直す
  new ResizeObserver(resize).observe($('stage'));
  window.addEventListener('resize', resize);

  // 試すとき用:ブラウザのコンソールから動かせる
  window.__game = {
    drop: (x) => { holdX = x; canDropAt = 0; drop(); },
    spawn: (level, x, y) => add(makeBody(level, x ?? W / 2, y ?? BOX_TOP + 40)),
    state: () => ({ score, topLevel, gameOver, paused: pausedAt != null, held, nextLevel, drops, playId, playMs, count: bodies.size, cover: lineCover.length,
      items: [...bodies].map((b) => [b.level, b.position.x, b.position.y, b.angle]) }),
    get evo() { return evo; },
  };

  load().then(() => {
    $('loading').hidden = true;
    const saved = readSave();
    start(saved);
    if (saved) pause('back'); // すぐ動き出さないよう、「続きから遊ぶ」を押すまで止めておく
    requestAnimationFrame(loop);
  }).catch((e) => {
    $('loading').textContent = '読み込めませんでした。README の「動かし方」のとおり、サーバーを立てて開いてください';
    console.error(e);
  });
})();

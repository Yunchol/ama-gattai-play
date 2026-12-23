// 順位。受け取る側は しまのわの src/app/api/games/rank
// ・だれでも「みんなの順位」(あだ名と点数)を見られる。自分の点は、あだ名を入れて「載せる」を押した人だけ送る。一度載せたら、次からは最高点を自動で載せる
// ・終わった画面は「もう一回」「順位を見る」だけ。「もう一回」の前に順位をはさむのは、まだ載せていない人と、記録を更新した人(本人が決定)
// ・しまのわの人は、番号(または しまのわのアイコンに付く合い札)で1回つなぐと、次からは自動で載る
// ・順位の行に、終わったときの盤面の絵が付く(2026-12-22)。送るのは記録を更新したときだけ。行を押すと大きく出る
// 合いかぎ(ama-rank-key)は順位だけに使う。遊んだ記録の ama-uid も一緒に送り、しまのわとつないだ人は運営の「ゲーム」で名前が出る(2026-12-23 本人が決定。見るのは運営だけ)
(() => {
  'use strict';
  const C = window.AMA_STATS || {};
  const $ = (id) => document.getElementById(id);
  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* 覚えられなくてもよい */ } };
  const del = (k) => { try { localStorage.removeItem(k); } catch (e) { /* なし */ } };
  const on = !!(C.url && C.app && window.PUBLISHED && C.rank !== false);

  // 合い札は、人に URL を送ったときに一緒に渡らないよう、すぐ URL から消す
  const ticket = (location.hash.match(/^#t=([\w-]{20,60})$/) || [])[1];
  if (ticket) history.replaceState(null, '', location.pathname + location.search);

  let key = get('ama-rank-key');
  if (!key) { key = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join(''); set('ama-rank-key', key); }
  const LINKED = 'ama-rank-linked', WAIT = 'ama-rank-wait', POSTED = 'ama-rank-posted-' + C.app, NAME = 'ama-rank-name';

  async function call(what, data) {
    let r;
    try {
      const res = await fetch(C.url.replace(/\/$/, '') + '/api/games/rank', {
        method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ ...data, do: what, app: C.app, key, uid: get('ama-uid') }),
      });
      r = await res.json();
    } catch (e) { return { ok: false, error: '順位につながりませんでした。電波を確かめて、もう一度ためしてください' }; }
    if (r.ok && 'me' in r) {
      if (r.me && r.me.member) { set(LINKED, '1'); del(WAIT); } else del(LINKED);
    }
    return r;
  }

  let last = null;    // 終わったばかりのゲーム { score, top, drops, ms }。遊んでいる途中は null
  let pic = null;     // そのゲームの終わったときの盤面の絵(data URL)。順位に載る点を送るときだけ付ける
  const withPic = () => (pic ? { ...last, pic } : last);
  let fresh = false;  // 記録を更新したか
  let pending = null; // 終わったときに先に読んでおいた順位
  let play = null;    // もう一回始める(game.js の start)
  const joined = () => !!(get(LINKED) || get(POSTED));
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const button = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };

  // foot: 下にいつも見えているボタン
  function sheet(title, foot, ...kids) {
    $('rankTitle').textContent = title;
    $('rankBody').replaceChildren(...kids);
    $('rankFoot').replaceChildren(...foot);
    $('rank').hidden = false;
    const mine = $('rankBody').querySelector('.mine');
    $('rankBody').scrollTop = mine ? mine.offsetTop - $('rankBody').clientHeight / 2 : 0;
  }
  const close = () => { $('rank').hidden = true; };
  const replay = () => { close(); last = null; pic = null; pending = null; play(); };
  const note = (text) => el('p', 'rank-note', text);
  const two = (cls, text, small, fn) => { const b = button(cls, text, fn); b.append(el('small', '', small)); return b; };

  const myRank = (r) => { const m = r.list.find((x) => x.mine); return m ? `いま ${m.rank}位(${r.total}人の中で)` : ''; };

  // ---- 順位 ----
  // how: 'look' 順位を見る(戻る)/ 'again' もう一回の前 / 'done' 載せたあと
  function foot(how, ready) {
    const list = [];
    if (ready && how !== 'done' && last && last.score > 0 && !joined()) list.push(button('btn-main', 'この点数を順位に載せる', () => openChoice(how)));
    list.push(how === 'look' ? button('btn-sub', '戻る', close) : button(list.length ? 'btn-sub' : 'btn-main', 'もう一回', replay));
    return list;
  }
  function showBoard(r, how, ok) {
    if (!r.ok) return sheet('みんなの順位', foot(how), el('p', 'rank-error', r.error), button('rank-link', 'もう一度読む', () => openBoard(how)));
    const kids = [];
    if (!r.list.length) kids.push(note('まだ、だれも載せていません'));
    const ol = el('ol', 'rank-list');
    for (const x of r.list) {
      const li = el('li', x.mine ? 'mine' : '');
      const name = el('strong', '', x.name);
      if (x.member && x.name !== 'しまのわの人') name.append(el('small', '', 'しまのわ'));
      li.append(el('em', '', x.rank), name, el('b', '', x.score + '点'), el('time', '', x.day));
      // 盤面の絵がある行は、行ぜんぶを押せる形にして、絵の印を付ける
      if (x.pic) {
        li.classList.add('has-pic'); li.tabIndex = 0; li.setAttribute('role', 'button');
        li.setAttribute('aria-label', `${x.rank}位 ${x.name} ${x.score}点の、終わったときの盤面を見る`);
        const mark = el('i', 'pic-mark'); mark.innerHTML = PIC_ICON; li.append(mark);
        const open = () => showPic(x);
        li.addEventListener('click', open);
        li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
      }
      ol.append(li);
    }
    kids.push(ol);
    if (how === 'look' && r.me && !r.me.member) {
      kids.push(button('rank-link', '自分の点数を消す', async () => {
        if (!confirm('順位から、自分の点数と名前を消しますか?')) return;
        const d = await call('remove');
        if (d.ok) { del(POSTED); pending = null; }
        showBoard(d, how, '消しました');
      }));
    }
    if (how === 'look' && r.me && r.me.member) kids.push(note('順位から外れるのは、しまのわの順位の画面でできます'));
    sheet('みんなの順位', foot(how, true), ...kids);
    // 順位が長くても隠れないよう、見出しのほうに付ける
    if (ok) $('rankTitle').append(el('div', 'rank-ok', ok));
    if (myRank(r)) $('rankTitle').append(el('div', 'rank-mates', myRank(r)));
  }
  // ---- 盤面の絵 ----
  // 順位の上に重ねて出す。閉じると、順位の同じ場所に戻る
  // 盤面の印:ゲームの箱に、まるいものが積まれた形(写真の絵だと、何の絵か分かりにくい)
  const PIC_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="8.6" cy="15.6" r="3.5" fill="#e07b39"/><circle cx="15.6" cy="16.1" r="3.1" fill="#f2b36b"/><circle cx="12.3" cy="9.7" r="3.1" fill="#e07b39"/><path d="M4 5v12.5A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V5" fill="none" stroke="#2f5d62" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function showPic(x) {
    const view = el('div', 'pic-view'); view.setAttribute('role', 'dialog'); view.setAttribute('aria-label', '終わったときの盤面');
    const head = el('div', 'pic-head');
    head.append(el('em', '', x.rank + '位'), el('strong', '', x.name), el('b', '', x.score + '点'));
    const img = el('img'); img.alt = `${x.name}さんの、終わったときの盤面`;
    const err = el('p', 'rank-error', '盤面を読み込めませんでした'); err.hidden = true;
    img.addEventListener('error', () => { img.hidden = true; err.hidden = false; });
    img.src = C.url.replace(/\/$/, '') + '/api/games/pic/' + x.pic;
    const shut = () => { view.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') shut(); };
    const back = button('btn-sub', '閉じる', shut);
    view.append(head, img, err, back);
    view.addEventListener('click', (e) => { if (e.target === view || e.target === img) shut(); });
    document.addEventListener('keydown', esc);
    document.body.append(view);
    back.focus();
  }

  // 載せている人は最高点を送ってから、そうでない人はそのまま、今の順位を読む。番号を出したままの人は、つながったかも分かる
  async function load() {
    if (last && last.score > 0) {
      if (get(LINKED)) return call('submit', fresh ? withPic() : last);
      const sent = last.score;
      if (get(POSTED) && get(NAME) && sent > Number(get(POSTED))) {
        const r = await call('post', { ...withPic(), name: get(NAME) });
        if (r.ok) { set(POSTED, String(sent)); return r; }
      }
      if (get(WAIT)) return call('submit', last);
    }
    return call('board');
  }
  let turn = 0; // 読んでいるあいだに閉じた・別の画面にしたら、あとから出さない
  async function openBoard(how, ok) {
    const t = ++turn;
    sheet('みんなの順位', foot(how), note('読み込んでいます…'));
    let r = pending && await pending;
    if (!r || !r.ok) { pending = load(); r = await pending; }
    if (t === turn && !$('rank').hidden) showBoard(r, how, ok);
  }

  // ---- 載せる ----
  function openChoice(how) {
    sheet('どちらで載せますか?', [
      two('btn-main', 'しまのわの名前で載せる', 'しまのわに入っている人', () => openCode(how)),
      two('btn-main', 'ゲストで載せる', 'あだ名だけ。だれでも載せられます', () => openName(how)),
      button('btn-sub', '戻る', () => openBoard(how)),
    ], el('p', 'rank-score', last.score + '点'));
  }
  function openName(how) {
    const form = el('form', 'rank-form'); form.id = 'rankForm';
    const input = el('input'); input.maxLength = 12; input.required = true; input.value = get(NAME) || ''; input.placeholder = '例:たく'; input.autocomplete = 'off';
    const label = el('label', '', '順位に出すあだ名'); label.append(input);
    const err = el('p', 'rank-error'); err.hidden = true;
    const ok = el('button', 'btn-main', '載せる'); ok.type = 'submit'; ok.setAttribute('form', 'rankForm');
    form.append(el('p', 'rank-score', last.score + '点'), label, note('だれでも見られます。本名は書かないでください。次からは、最高点が自動で載ります。あとから消せます'), err);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (ok.disabled) return;
      ok.disabled = true; err.hidden = true;
      const t = turn, sent = last.score, r = await call('post', { ...withPic(), name: input.value });
      ok.disabled = false;
      if (!r.ok) { err.textContent = r.error; err.hidden = false; return; }
      set(NAME, input.value); set(POSTED, String(sent)); fresh = false;
      pending = Promise.resolve(r);
      if (t === turn && !$('rank').hidden) showBoard(r, 'done', '載せました');
    });
    sheet('ゲストで載せる', [ok, button('btn-sub', '戻る', () => openChoice(how))], form);
  }

  // ---- しまのわの人がつなぐ ----
  async function openCode(how) {
    const title = 'しまのわの名前で載せる', back = button('btn-sub', '戻る', () => { turn++; openChoice(how); }), t = ++turn;
    sheet(title, [back], note('読み込んでいます…'));
    const r = await call('code', last);
    if (t !== turn || $('rank').hidden) return;
    if (!r.ok) return sheet(title, [back], el('p', 'rank-error', r.error), button('rank-link', 'もう一度', () => openCode(how)));
    set(WAIT, '1');
    const steps = el('ol', 'rank-steps');
    for (const [text, pic] of [['しまのわを開いて、ここを押す', 'guide1'], ['ここを押す', 'guide2'], ['ここに番号を入れる', 'guide3']]) {
      const li = el('li', '', text), img = el('img'); img.src = `assets/free/${pic}.webp`; img.alt = ''; li.append(img); steps.append(li);
    }
    // LINE などの中のブラウザは しまのわ に入っていないので、開くリンクは出さない
    const kids = [];
    if (!/\bLine\/|FBAN|FBAV|FB_IAB|Instagram|Slack/i.test(navigator.userAgent)) {
      const here = el('a', 'rank-link', 'このブラウザで しまのわ を開く ›');
      here.href = C.url.replace(/\/$/, '') + '/asobi/code?n=' + r.code; here.target = '_blank'; here.rel = 'noreferrer';
      kids.push(here);
    }
    const err = el('p', 'rank-error', 'まだ番号が入っていません'); err.hidden = true;
    const done = button('btn-main', '番号を入れた', async () => {
      // つながっていれば、この点に盤面の絵も付ける(つながる前に送った点には、まだ絵がない)
      const b = await call('submit', withPic());
      if (t !== turn || $('rank').hidden) return;
      if (b.ok && b.me && b.me.member) { pending = Promise.resolve(b); fresh = false; return showBoard(b, 'done', 'つながりました'); }
      err.textContent = b.ok ? 'まだ番号が入っていません。しまのわで番号を入れてから、押してください' : b.error; err.hidden = false;
    });
    sheet(title, [err, done, back],
      note('この番号を、しまのわに入れてください。はじめの1回だけです'),
      el('div', 'rank-code', r.code), note('15分のあいだ使えます'), steps, ...kids);
  }

  // ---- 終わったとき・もう一回 ----
  function over(info, start) {
    if (!on) return;
    play = start;
    last = { score: info.score, top: info.top, drops: info.drops, ms: info.ms };
    pic = info.pic || null;
    fresh = get(LINKED) ? info.best : last.score > Number(get(POSTED) || 0);
    pending = load();
  }
  function again() {
    if (joined() && !fresh) return replay();
    openBoard('again', joined() ? '記録を更新しました!' : '');
  }

  window.rank = { over, again };
  if (!on) return;
  $('crown').hidden = false; $('rankOpen').hidden = false;
  $('crown').addEventListener('click', () => { pending = null; openBoard('look'); });
  $('rankOpen').addEventListener('click', () => openBoard('look'));
  $('rank').addEventListener('click', (e) => { if (e.target === $('rank')) close(); });
  if (ticket) call('claim', { ticket });
})();

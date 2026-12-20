// 順位。受け取る側は しまのわの src/app/api/games/rank
// ・だれでも「みんなの順位」(あだ名と点数)を見られる。自分の点は、あだ名を入れて「載せる」を押したときだけ送る
// ・しまのわの人は、番号(または しまのわのアイコンに付く合い札)で1回つなぐと、次からは自動で載る
// 合いかぎ(ama-rank-key)は順位だけに使う。遊んだ記録の ama-uid とは別にして、記録と人が結びつかないようにしている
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
        body: JSON.stringify({ ...data, do: what, app: C.app, key }),
      });
      r = await res.json();
    } catch (e) { return { ok: false, error: '順位につながりませんでした。電波を確かめて、もう一度ためしてください' }; }
    if (r.ok && 'me' in r) {
      if (r.me && r.me.member) { set(LINKED, '1'); del(WAIT); } else del(LINKED);
    }
    return r;
  }

  let last = null; // 終わったばかりのゲーム { score, top, drops, ms }
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const button = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };

  function sheet(title, ...kids) {
    $('rankTitle').textContent = title;
    $('rankBody').replaceChildren(...kids);
    $('rank').hidden = false;
    $('rankBody').scrollTop = 0;
  }
  const wait = (title) => sheet(title, el('p', 'rank-note', '読み込んでいます…'));

  const myRank = (r) => { const m = r.list.find((x) => x.mine); return m ? `いま ${m.rank}位(${r.total}人の中で)` : ''; };

  // ---- 順位 ----
  function showBoard(r, note) {
    if (!r.ok) return sheet('みんなの順位', el('p', 'rank-error', r.error), button('btn-sub', 'もう一度読む', openBoard));
    const kids = [];
    if (note) kids.push(el('p', 'rank-ok', note));
    if (myRank(r)) kids.push(el('p', 'rank-mates', myRank(r)));
    if (!r.list.length) kids.push(el('p', 'rank-note', 'まだ、だれも載せていません'));
    const ol = el('ol', 'rank-list');
    for (const x of r.list) {
      const li = el('li', x.mine ? 'mine' : '');
      const name = el('strong', '', x.name);
      if (x.member && x.name !== 'しまのわの人') name.append(el('small', '', 'しまのわ'));
      li.append(el('em', '', x.rank), name, el('b', '', x.score + '点'), el('time', '', x.day));
      ol.append(li);
    }
    kids.push(ol);
    if (r.me && !r.me.member) {
      kids.push(button('rank-link', '自分の点数を消す', async () => {
        if (!confirm('順位から、自分の点数と名前を消しますか?')) return;
        const d = await call('remove');
        if (d.ok) del(POSTED);
        paint(); showBoard(d, d.ok ? '消しました' : '');
      }));
    }
    if (r.me && r.me.member) kids.push(el('p', 'rank-note', '順位から外れるのは、しまのわの順位の画面でできます'));
    sheet('みんなの順位', ...kids);
  }
  async function openBoard() { wait('みんなの順位'); showBoard(await call('board')); paint(); }

  // ---- 載せる ----
  function openName() {
    const form = el('form', 'rank-form');
    const input = el('input'); input.maxLength = 12; input.required = true; input.value = get(NAME) || ''; input.placeholder = '例:たく'; input.autocomplete = 'off';
    const label = el('label', '', '順位に出すあだ名'); label.append(input);
    const err = el('p', 'rank-error'); err.hidden = true;
    const ok = el('button', 'btn-main', '載せる'); ok.type = 'submit';
    form.append(el('p', 'rank-score', last.score + '点'), label, el('p', 'rank-note', 'だれでも見られます。本名は書かないでください。あとから消せます'), err, ok);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (ok.disabled) return;
      ok.disabled = true; err.hidden = true;
      const sent = last.score, r = await call('post', { ...last, name: input.value });
      ok.disabled = false;
      if (!r.ok) { err.textContent = r.error; err.hidden = false; return; }
      set(NAME, input.value); set(POSTED, String(Math.max(sent, Number(get(POSTED) || 0))));
      paint(); showBoard(r, '載せました');
    });
    sheet('順位に載せる', form);
  }

  // ---- しまのわの人がつなぐ ----
  async function openCode() {
    wait('しまのわに入っている人へ');
    const r = await call('code', last || {});
    if (!r.ok) return sheet('しまのわに入っている人へ', el('p', 'rank-error', r.error), button('btn-sub', 'もう一度', openCode));
    set(WAIT, '1');
    const steps = el('ol', 'rank-steps');
    ['いつもの しまのわ を開く', '上のゲームのボタンを押す', '「LINE などで遊んだ点を載せる」に、この番号を入れる'].forEach((t) => steps.append(el('li', '', t)));
    const here = el('a', 'rank-link', 'このブラウザで しまのわ を開く ›');
    here.href = C.url.replace(/\/$/, '') + '/asobi?n=' + r.code; here.target = '_blank'; here.rel = 'noreferrer';
    const err = el('p', 'rank-error', 'まだ番号が入っていません'); err.hidden = true;
    sheet('しまのわに入っている人へ',
      el('p', 'rank-note', 'しまのわの順位に、あなたの名前でこの点数が載ります。番号を入れるのは、はじめの1回だけです'),
      el('div', 'rank-code', r.code), el('p', 'rank-note', '15分のあいだ使えます'), steps, err,
      button('btn-main', '番号を入れた', async () => {
        const b = await call('board');
        if (b.ok && b.me && b.me.member) { paint(); return showBoard(b, 'つながりました'); }
        err.textContent = b.ok ? 'まだ番号が入っていません。しまのわで番号を入れてから、押してください' : b.error; err.hidden = false;
      }), here);
  }

  // ---- 終わった画面の下のほう ----
  function paint(text) {
    const linked = !!get(LINKED);
    $('rankPost').hidden = !last || linked || !(last.score > Number(get(POSTED) || 0));
    $('rankJoin').hidden = linked;
    $('rankMine').hidden = !text; $('rankMine').textContent = text || '';
  }
  async function over(info) {
    if (!on) return;
    last = { score: info.score, top: info.top, drops: info.drops, ms: info.ms };
    $('rankArea').hidden = false; paint();
    // つないである人は、自動で載せる。番号を出したままの人は、つながったかを確かめる
    if (!get(LINKED) && !get(WAIT)) return;
    const mine = last, r = await call('submit', last);
    if (mine === last && r.ok) paint(myRank(r));
  }

  window.rank = { over };
  if (!on) return;
  $('crown').hidden = false;
  $('crown').addEventListener('click', openBoard);
  $('rankPost').addEventListener('click', openName);
  $('rankOpen').addEventListener('click', openBoard);
  $('rankJoin').addEventListener('click', openCode);
  $('rankClose').addEventListener('click', () => { $('rank').hidden = true; });
  $('rank').addEventListener('click', (e) => { if (e.target === $('rank')) $('rank').hidden = true; });
  if (ticket) call('claim', { ticket });
})();

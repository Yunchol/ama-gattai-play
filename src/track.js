// 遊んだ記録を送る。名前などは取らない。ブラウザごとの名前なしのIDだけ
// 送れなくてもゲームは止めない(失敗は黙って捨てる)
// 送るのは公開版(GitHub Pages)だけ。手元で試すときは送らない
(() => {
  'use strict';
  const C = window.AMA_STATS || {};
  const on = !!(C.url && C.app && window.PUBLISHED) && !/[?&]notrack/.test(location.search);
  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* 覚えられなくてもよい */ } };
  const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

  // ama-uid は、同じ場所(yunchol.github.io)に置いたゲームで同じものを使う → ゲームをまたいで同じ人と分かる
  let uid = get('ama-uid');
  if (!uid) { uid = rid(); set('ama-uid', uid); }
  const seenKey = 'ama-seen-' + C.app;           // このゲームを開いたことがあるか
  const isNew = !get(seenKey);
  set(seenKey, '1');
  const sid = rid();

  const ua = navigator.userAgent;
  const dev = /iPhone|iPod/.test(ua) ? 'iphone'
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'ipad'
    : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'android' : 'android-tab')
    : /Mobi/.test(ua) ? 'phone' : 'pc';
  const inapp = /\bLine\//i.test(ua) ? 'line' : /FBAN|FBAV|FB_IAB/.test(ua) ? 'facebook'
    : /Instagram/.test(ua) ? 'instagram' : /Slack/.test(ua) ? 'slack' : 'browser';
  const q = new URLSearchParams(location.search);
  let ref = '';
  try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) { /* なし */ }
  const from = (q.get('from') || '').slice(0, 24) || ref.slice(0, 40);

  function send(type, data) {
    if (!on) return;
    try {
      // text/plain にすると、送る前の問い合わせ(OPTIONS)が要らない。画面を閉じるときも1回で届く
      fetch(C.url.replace(/\/$/, '') + '/api/games/events', {
        method: 'POST', keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ app: C.app, uid, sid, type, data: data || {} }),
      }).catch(() => {});
    } catch (e) { /* 送れなくてもよい */ }
  }

  // 画面が見えていた時間(よそのアプリに切り替えていた時間は数えない)
  let vis = 0, visFrom = document.hidden ? null : performance.now();
  const visible = () => vis + (visFrom == null ? 0 : performance.now() - visFrom);
  let game = null; // ゲームの中身は game.js が教える(下の track.game)

  const d = new Date();
  send('open', {
    new: isNew, old: isNew && get('ama-gattai-best') != null, // old: 記録を取り始める前から遊んでいた
    from, dev, inapp, w: innerWidth, h: innerHeight, hour: d.getHours(), dow: d.getDay(),
  });

  function onHide() {
    if (visFrom == null) return;
    vis += performance.now() - visFrom; visFrom = null;
    send('hide', { vis: Math.round(vis), game: game ? game() : null });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) onHide(); else visFrom = performance.now();
  });
  window.addEventListener('pagehide', onHide);

  window.track = {
    // g: 開いてから何回目のゲームか / n: このブラウザで通算何回目か
    start: (g) => {
      const n = Number(get('ama-gattai-games') || 0) + 1;
      set('ama-gattai-games', String(n));
      send('start', { g, n });
    },
    end: (info) => send('end', info), // { g, why: 'over' | 'restart', score, top, drops, ms, best }
    game: (fn) => { game = fn; },     // 閉じたときに、遊びかけのゲームの中身を添える
    visible,
  };
})();

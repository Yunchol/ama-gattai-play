// 遊んだ記録の送り先(しまのわ)。url が空なら、何も送らない。受け取る側は しまのわの src/app/api/games/events
// app はこのゲームの名前。同じ置き場所に、いくつものゲームの記録を名前で分けて貯める
window.AMA_STATS = {
  url: 'https://shima.sotonowa.jp',
  app: 'ama-gattai',
  rank: true, // 順位(src/rank.js)。false にすると、順位のボタンがぜんぶ消える
};

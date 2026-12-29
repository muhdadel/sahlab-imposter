// لعبة سحلب - run: node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = Number(process.env.PORT) || 3000;
const IMPOSTER_WORD = 'سحلب';
const MIN_PLAYERS = 3;
const POINTS_CORRECT_VOTE = 1; // لكل واحد صوّت صح
const POINTS_ESCAPE = 2;       // للإمبوستر لو هرب
const ONLINE_MS = 20000;
const ADMIN = 'mudii';           // اللي يدخل بالاسم ده يبقى الأدمن

// زوّد أو غيّر الكلمات براحتك
const WORDS = `كشري|فول|طعمية|محشي|ملوخية|حواوشي|كنافة|بسبوسة|قطايف|بطيخ|مانجا|موز|فراولة|بيتزا|شاورما|برجر|سوشي|آيس كريم|شوكولاتة|فشار|قهوة|شاي|عصير قصب|كباب|فسيخ|بيض|جبنة|عسل|مكرونة|بطاطس
أسد|فيل|زرافة|قرد|تمساح|بطريق|قطة|كلب|حصان|جمل|حمار|دولفين|قرش|نسر|ببغاء|سلحفاة|عقرب|نحلة|فراخ|أرنب
مدرسة|مستشفى|مطار|سينما|سوبر ماركت|جيم|شاطئ|حديقة حيوان|ملاهي|مسجد|مكتبة|بنك|مطعم|قسم شرطة|محطة مترو|فندق|سجن|صيدلية|ملعب|كوافير
الأهرامات|برج القاهرة|خان الخليلي|الساحل الشمالي|الغردقة|أسوان|باريس|دبي|اليابان|القمر|الصحراء
دكتور|مدرس|طيار|طباخ|ظابط|محامي|نجار|سباك|مذيع|ممثل|رائد فضاء|حرامي|ساحر|حلاق|لاعب كرة|سواق ميكروباص
موبايل|لابتوب|تلاجة|غسالة|مروحة|تكييف|ريموت|سماعات|كاميرا|نضارة|ساعة|شمسية|مفتاح|مخدة|بطانية|مراية|مقص|فرشة سنان|شنطة|محفظة|كرسي|سرير|شبشب|جزمة|كرافتة
توك توك|ميكروباص|عجلة|موتوسيكل|طيارة|مركب|قطر|غواصة|صاروخ|عربية إسعاف
كورة قدم|سباحة|ملاكمة|شطرنج|بلايستيشن|بولينج|تنس|كاراتيه|كوتشينة|طاولة
فرح|عيد ميلاد|رمضان|العيد|امتحان|رحلة|خناقة|حفلة|شم النسيم|شهر عسل
سبايدرمان|باتمان|هاري بوتر|ميكي ماوس|توم وجيري|سبونج بوب|محمد صلاح|ميسي|عادل إمام|أم كلثوم
مطرة|شمس|بحر|بركان|زلزال|تلج|نار|قوس قزح|جنينة|جبل`.split(/[|\n]/).map(w => w.trim()).filter(Boolean);

let players = []; // {token,id,name,score,seen}
let phase = 'lobby'; // lobby | play | vote | result
let round = 0, word = '', imposter = '', inRound = [], order = [], votes = {}, result = null, notice = '';
let deck = [];

const shuffle = a => {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const online = p => Date.now() - p.seen < ONLINE_MS;
// الأدمن الأول، ولو مش موجود أول لاعب متصل عشان اللعبة متقفش
const hostId = () => (players.find(p => online(p) && p.name.toLowerCase() === ADMIN) || players.find(online) || players[0] || {}).id;
const byId = id => players.find(p => p.id === id);

function startRound() {
  const active = players.filter(online);
  if (active.length < MIN_PLAYERS) return `لازم ${MIN_PLAYERS} لاعيبة على الأقل`;
  if (!deck.length) deck = shuffle(WORDS);
  word = deck.pop();
  inRound = active.map(p => p.id);
  imposter = inRound[crypto.randomInt(inRound.length)];
  order = shuffle(inRound);
  votes = {}; result = null; notice = '';
  round++;
  phase = 'play';
}

function finishVote() {
  const tally = {};
  for (const t of Object.values(votes)) tally[t] = (tally[t] || 0) + 1;
  const max = Math.max(0, ...Object.values(tally));
  const top = Object.keys(tally).filter(id => tally[id] === max);
  // التعادل = الإمبوستر هرب
  const caught = max > 0 && top.length === 1 && top[0] === imposter;
  const gained = {};
  for (const [voter, target] of Object.entries(votes))
    if (voter !== imposter && target === imposter) gained[voter] = POINTS_CORRECT_VOTE;
  if (!caught) gained[imposter] = POINTS_ESCAPE;
  for (const id in gained) { const p = byId(id); if (p) p.score += gained[id]; }
  result = {
    caught, word, imposter, imposterName: byId(imposter).name, gained,
    votes: Object.entries(votes).filter(([a, b]) => byId(a) && byId(b))
      .map(([a, b]) => ({ from: byId(a).name, to: byId(b).name, right: b === imposter })),
  };
  phase = 'result';
}

const checkVotes = () => {
  if (phase === 'vote' && inRound.every(id => votes[id])) finishVote();
};

function removePlayer(id) {
  players = players.filter(p => p.id !== id);
  if (phase !== 'play' && phase !== 'vote') return;
  if (!inRound.includes(id)) return;
  inRound = inRound.filter(x => x !== id);
  order = order.filter(x => x !== id);
  delete votes[id];
  for (const v in votes) if (votes[v] === id) delete votes[v];
  if (id === imposter || inRound.length < MIN_PLAYERS) {
    phase = 'lobby';
    notice = id === imposter ? 'الإمبوستر خرج من اللعبة! ابدأوا جولة جديدة.' : 'اللاعيبة قلّوا عن 3، الجولة اتلغت.';
  } else checkVotes();
}

function view(me) {
  const playing = inRound.includes(me.id);
  const live = phase === 'play' || phase === 'vote';
  return {
    me: me.id, host: hostId(), phase, round, notice, min: MIN_PLAYERS,
    players: players.map(p => ({
      id: p.id, name: p.name, score: p.score, online: online(p),
      playing: live && inRound.includes(p.id), voted: phase === 'vote' && !!votes[p.id],
    })),
    playing,
    word: live && playing ? (me.id === imposter ? IMPOSTER_WORD : word) : null,
    order: phase === 'play' ? order : [],
    myVote: votes[me.id] || null,
    result: phase === 'result' ? result : null,
  };
}

const actions = {
  state: () => {},
  start: me => {
    if (me.id !== hostId()) return 'الأدمن بس اللي يبدأ';
    if (phase === 'lobby' || phase === 'result') return startRound();
  },
  openVote: me => {
    if (me.id !== hostId()) return 'الأدمن بس اللي يفتح التصويت';
    if (phase === 'play') phase = 'vote';
  },
  vote: (me, b) => {
    if (phase !== 'vote' || !inRound.includes(me.id)) return;
    if (b.target === me.id || !inRound.includes(b.target)) return 'اختار لاعب تاني';
    votes[me.id] = b.target;
    checkVotes();
  },
  endVote: me => {
    if (me.id === hostId() && phase === 'vote') finishVote();
  },
  kick: (me, b) => {
    if (me.id === hostId() && b.target !== me.id) removePlayer(b.target);
  },
  resetScores: me => {
    if (me.id === hostId() && (phase === 'lobby' || phase === 'result')) players.forEach(p => (p.score = 0));
  },
};

function handle(action, b) {
  if (action === 'join') {
    const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 16);
    if (!name) return { error: 'اكتب اسمك الأول' };
    if (players.length >= 30) return { error: 'الأوضة مليانة' };
    if (players.some(p => p.name.toLowerCase() === name.toLowerCase())) return { error: 'الاسم ده متاخد، اكتب اسم تاني' };
    const p = { token: crypto.randomUUID(), id: crypto.randomBytes(4).toString('hex'), name, score: 0, seen: Date.now() };
    players.push(p);
    return { token: p.token, state: view(p) };
  }
  const me = players.find(p => p.token === b.token);
  if (!me) return { gone: true };
  me.seen = Date.now();
  if (action === 'leave') { removePlayer(me.id); return { gone: true }; }
  if (!Object.hasOwn(actions, action)) return { error: 'طلب غير معروف' };
  const error = actions[action](me, b);
  return { error, state: view(me) };
}

const PAGE = path.join(__dirname, 'index.html');

http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (req.method === 'GET' && url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(fs.readFileSync(PAGE));
  }
  if (req.method !== 'POST' || !url.startsWith('/api/')) { res.writeHead(404); return res.end(); }
  const chunks = [];
  let size = 0;
  req.on('data', c => {
    size += c.length;
    if (size > 2000) req.destroy(); else chunks.push(c);
  });
  req.on('end', () => {
    let out;
    try {
      out = handle(url.slice(5), JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') || {});
    } catch { out = { error: 'طلب غلط' }; }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(out));
  });
}).listen(PORT, () => {
  console.log(`Sahlab is running:\n  This PC:    http://localhost:${PORT}`);
  for (const [name, list] of Object.entries(os.networkInterfaces()))
    for (const a of list)
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254') && !/vEthernet/i.test(name))
        console.log(`  Same Wi-Fi: http://${a.address}:${PORT}`);
});

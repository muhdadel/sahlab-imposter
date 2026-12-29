// قوانين اللعبة. نفس الملف بيشتغل في متصفح الأدمن (GitHub Pages) وفي server.js
(root => {
const IMPOSTER_WORD = 'سحلب';
const MIN_PLAYERS = 3;
const POINTS_CORRECT_VOTE = 1; // لكل واحد صوّت صح
const POINTS_ESCAPE = 2;       // للإمبوستر لو هرب
const REPEAT_ODDS = 4;         // كل ما يزيد، يقل تكرار نفس الإمبوستر
const ONLINE_MS = 20000;
const ADMIN = 'mudii';           // اللي يدخل بالاسم ده يبقى الأدمن

// زوّد أو غيّر الكلمات براحتك
const WORDS = `كشري|فول|طعمية|محشي|ملوخية|حواوشي|كنافة|بسبوسة|قطايف|بطيخ|مانجا|موز|فراولة|بيتزا|شاورما|برجر|سوشي|آيس كريم|شوكولاتة|فشار|قهوة|شاي|عصير قصب|كباب|فسيخ|بيض|جبنة|عسل|مكرونة|بطاطس
أسد|فيل|زرافة|قرد|تمساح|بطريق|قطة|كلب|حصان|جمل|حمار|دولفين|قرش|نسر|ببغاء|سلحفاة|عقرب|نحلة|فراخ|أرنب
مدرسة|مستشفى|سينما|سوبر ماركت|جيم|شاطئ|حديقة حيوان|ملاهي|مسجد|مكتبة|بنك|مطعم|قسم شرطة|فندق|سجن|صيدلية|ملعب|كوافير
دكتور|مدرس|طباخ|ظابط|محامي|نجار|سباك|مذيع|ممثل|رائد فضاء|حرامي|ساحر|حلاق|لاعب كرة
موبايل|لابتوب|تلاجة|غسالة|مروحة|تكييف|ريموت|سماعات|كاميرا|نضارة|ساعة|شمسية|مفتاح|مخدة|بطانية|مراية|مقص|فرشة سنان|شنطة|محفظة|كرسي|سرير|شبشب|جزمة|كرافتة`.split(/[|\n]/).map(w => w.trim()).filter(Boolean);


const rand = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const newId = () => crypto.randomUUID().replace(/-/g, '');

function createGame(saved) {
  let players = []; // {token,id,name,score,seen}
  let phase = 'lobby'; // lobby | play | vote | result
  let round = 0, word = '', imposter = '', inRound = [], order = [], votes = {}, result = null, notice = '';
  let deck = [];

  if (saved) ({ players, phase, round, word, imposter, inRound, order, votes, result, notice, deck } = saved);
  deck = deck.filter(w => WORDS.includes(w)); // لعبة محفوظة من قبل تعديل الكلمات

  const shuffle = a => {
    a = [...a];
    for (let i = a.length - 1; i > 0; i--) {
      const j = rand(i + 1);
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
    // إمبوستر الجولة اللي فاتت ليه ورقة واحدة في السحب، وكل واحد تاني ليه REPEAT_ODDS
    const draw = inRound.flatMap(id => Array(id === imposter ? 1 : REPEAT_ODDS).fill(id));
    imposter = draw[rand(draw.length)];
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
    resetAll: me => { // كله يخرج ويدخل من جديد، والأدمن بس اللي يفضل
      if (me.id !== hostId()) return 'الأدمن بس اللي يعمل ريسيت';
      me.score = 0;
      players = [me];
      phase = 'lobby'; round = 0; word = ''; imposter = ''; notice = '';
      inRound = []; order = []; votes = {}; result = null; deck = [];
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
      const p = { token: newId(), id: newId().slice(0, 8), name, score: 0, seen: Date.now() };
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

  const dump = () => ({ players, phase, round, word, imposter, inRound, order, votes, result, notice, deck });
  return { handle, dump };
}

root.Sahlab = { createGame, ADMIN };
})(globalThis);

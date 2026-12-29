// الاتصال بين اللاعيبة والأدمن: رسايل متشفّرة عن طريق وسطاء MQTT عامين (WebSocket).
// مفيش اتصال مباشر بين الأجهزة، فبيشتغل على الداتا وأي واي فاي.
(root => {
const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const enc = new TextEncoder(), dec = new TextDecoder();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const randomId = () => [...crypto.getRandomValues(new Uint8Array(9))].map(x => x.toString(16).padStart(2, '0')).join('');
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// ---- عميل MQTT 3.1.1 صغير (QoS 0) ----
const str = s => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(type, body) {
  const len = [];
  let n = body.length;
  do { const d = n % 128; n = n >> 7; len.push(n ? d | 128 : d); } while (n);
  return new Uint8Array([type, ...len, ...body]);
}

function openLink(url, topic, onMessage, onReady) {
  let ws, ready = false, closed = false, ping, watchdog, buf = new Uint8Array(0);
  const connect = () => {
    if (closed) return;
    const w = ws = new WebSocket(url, 'mqtt');
    w.binaryType = 'arraybuffer';
    buf = new Uint8Array(0);
    watchdog = setTimeout(() => { if (!ready) w.close(); }, 8000);
    w.onopen = () => w.send(packet(0x10, [...str('MQTT'), 4, 2, 0, 180, ...str('s' + randomId())]));
    w.onmessage = e => {
      const chunk = new Uint8Array(e.data), all = new Uint8Array(buf.length + chunk.length);
      all.set(buf); all.set(chunk, buf.length); buf = all;
      for (;;) {
        let len = 0, shift = 0, i = 1;
        for (;; i++) {
          if (i >= buf.length) return;
          len += (buf[i] & 127) << shift; shift += 7;
          if (!(buf[i] & 128)) break;
        }
        i++;
        if (buf.length < i + len) return;
        const type = buf[0] >> 4, body = buf.slice(i, i + len);
        buf = buf.slice(i + len);
        if (type === 2) { if (body[1] === 0) w.send(packet(0x82, [0, 1, ...str(topic), 0])); else w.close(); }
        else if (type === 9) { ready = true; onReady(); }
        else if (type === 3 && body.length < 60000) {
          let m;
          try { m = JSON.parse(dec.decode(body.slice(2 + (body[0] << 8 | body[1])))); } catch { continue; }
          if (m && typeof m === 'object') onMessage(m, link);
        }
      }
    };
    w.onclose = () => { ready = false; clearTimeout(watchdog); if (!closed) setTimeout(connect, 1500); };
  };
  const link = {
    get ready() { return ready && ws.readyState === 1; },
    send(to, obj) { if (link.ready) ws.send(packet(0x30, [...str(to), ...enc.encode(JSON.stringify(obj))])); },
    close() { closed = true; clearInterval(ping); ws.close(); },
  };
  ping = setInterval(() => { if (link.ready) ws.send(new Uint8Array([0xc0, 0])); }, 45000);
  connect();
  return link;
}

function openBus(topic, onMessage) {
  let markReady;
  const first = new Promise(r => (markReady = r));
  const links = BROKERS.map(u => openLink(u, topic, onMessage, markReady));
  return {
    online: () => links.some(l => l.ready),
    waitOnline: ms => Promise.race([first.then(() => true), sleep(ms).then(() => false)]),
    sendAll: (to, obj) => links.forEach(l => l.send(to, obj)),
    close: () => links.forEach(l => l.close()),
  };
}

// ---- تشفير: محدش على الوسيط يقدر يقرا الكلمات ----
const curve = { name: 'ECDH', namedCurve: 'P-256' };
const newKeys = async () => {
  const pair = await crypto.subtle.generateKey(curve, false, ['deriveKey']);
  return { priv: pair.privateKey, pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)) };
};
const shared = async (priv, pub) => crypto.subtle.deriveKey(
  { name: 'ECDH', public: await crypto.subtle.importKey('raw', unb64(pub), curve, false, []) },
  priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
async function seal(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv: b64(iv), d: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)))) };
}
const unseal = async (key, m) => JSON.parse(dec.decode(
  await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(m.iv) }, key, unb64(m.d))));

const err = type => Object.assign(new Error(type), { type });

// ---- اللاعب ----
function createClient(base) {
  const id = randomId(), mine = newKeys(), pending = new Map();
  let key = null, hostPub = '', n = 0, onKey = [];
  const bus = openBus(`${base}/c/${id}`, async m => {
    if (m.t === 'k' && typeof m.k === 'string') {
      try {
        if (m.k !== hostPub) { const k = await shared((await mine).priv, m.k); key = k; hostPub = m.k; }
        onKey.splice(0).forEach(f => f(true));
      } catch {}
    } else if (m.t === 'r' && pending.has(m.n) && key) {
      try { const r = await unseal(key, m); pending.get(m.n)?.(r); } catch {}
    }
  });
  // بيرجع true لو الأدمن رد
  async function findHost(ms) {
    if (!await bus.waitOnline(10000)) throw err('offline');
    const found = new Promise(r => onKey.push(r));
    let stop = false;
    (async () => { while (!stop) { bus.sendAll(`${base}/h`, { t: 'hi', c: id }); await sleep(500); } })();
    const ok = await Promise.race([found, sleep(ms).then(() => false)]);
    stop = true;
    return ok;
  }
  async function request(payload) {
    if (!key && !await findHost(8000)) throw err(bus.online() ? 'no-host' : 'offline');
    const num = ++n, pub = (await mine).pub;
    let answer;
    const got = new Promise(r => (answer = r));
    pending.set(num, r => answer({ r }));
    try {
      for (const wait of [700, 1000, 1800, 2500, 3500]) { // نفس الرسالة بتتبعت تاني لو ضاعت، والأدمن بينفذها مرة واحدة
        bus.sendAll(`${base}/h`, { t: 'q', c: id, n: num, p: pub, ...await seal(key, payload) });
        const res = await Promise.race([got, sleep(wait)]);
        if (res) return res.r;
      }
    } finally { pending.delete(num); }
    key = null; hostPub = '';
    throw err(bus.online() ? 'no-host' : 'offline');
  }
  return { request, findHost, close: bus.close };
}

// ---- الأدمن ----
async function createHost(base, onRequest) {
  const mine = await newKeys(), clients = new Map();
  const bus = openBus(`${base}/h`, async (m, link) => {
    if (typeof m.c !== 'string' || !/^[0-9a-f]{18}$/.test(m.c)) return;
    const to = `${base}/c/${m.c}`, hello = () => link.send(to, { t: 'k', k: mine.pub });
    if (m.t === 'hi') return hello();
    if (m.t !== 'q' || !Number.isInteger(m.n)) return;
    let c = clients.get(m.c);
    if (!c) {
      if (clients.size > 300) clients.delete(clients.keys().next().value);
      clients.set(m.c, c = { key: shared(mine.priv, m.p), replies: new Map() });
      c.key.catch(() => clients.delete(m.c));
    }
    try {
      const key = await c.key, req = await unseal(key, m);
      if (!c.replies.has(m.n)) {
        c.replies.set(m.n, seal(key, onRequest(req)));
        if (c.replies.size > 20) c.replies.delete(c.replies.keys().next().value);
      }
      link.send(to, { t: 'r', n: m.n, ...await c.replies.get(m.n) });
    } catch { hello(); } // غالبًا الأدمن عمل ريفريش، فابعتله المفتاح الجديد
  });
  if (!await bus.waitOnline(12000)) { bus.close(); throw err('offline'); }
  return bus;
}

root.SahlabNet = { createClient, createHost };
})(globalThis);

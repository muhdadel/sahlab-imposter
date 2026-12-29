// لعبة سحلب - run: node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT) || 3000;
require('./game.js');
const { handle } = globalThis.Sahlab.createGame();

const FILES = { '/': ['index.html', 'text/html'], '/game.js': ['game.js', 'text/javascript'], '/net.js': ['net.js', 'text/javascript'] };

http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (req.method === 'GET' && Object.hasOwn(FILES, url)) {
    res.writeHead(200, { 'Content-Type': FILES[url][1] + '; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(fs.readFileSync(path.join(__dirname, FILES[url][0])));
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

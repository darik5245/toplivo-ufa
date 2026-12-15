const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const user = process.env.APP_USER || 'ufa';
const password = process.env.APP_PASSWORD;
if (!password) {
  console.error('APP_PASSWORD environment variable is required');
  process.exit(1);
}
const root = __dirname;
const server = http.createServer(async (req, res) => {
  const header = req.headers.authorization || '';
  const [scheme, encoded] = header.split(' ');
  let suppliedUser = '', suppliedPassword = '';
  if (scheme === 'Basic' && encoded) {
    try {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const split = decoded.indexOf(':');
      suppliedUser = decoded.slice(0, split);
      suppliedPassword = decoded.slice(split + 1);
    } catch {}
  }
  const a = Buffer.from(suppliedUser);
  const b = Buffer.from(user);
  const c = Buffer.from(suppliedPassword);
  const d = Buffer.from(password);
  const userOk = a.length === b.length && crypto.timingSafeEqual(a, b);
  const passOk = c.length === d.length && crypto.timingSafeEqual(c, d);
  if (!userOk || !passOk) {
    res.writeHead(401, {'WWW-Authenticate': 'Basic realm="Ufa Fuel Map"', 'Cache-Control':'no-store'});
    return res.end('Требуется авторизация');
  }
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400); return res.end('Bad request'); }

  if (pathname === '/api/stations' && req.method === 'GET') {
    const query = '[out:json][timeout:45];(node["amenity"="fuel"](54.55,55.65,54.95,56.25);way["amenity"="fuel"](54.55,55.65,54.95,56.25);relation["amenity"="fuel"](54.55,55.65,54.95,56.25););out center tags;';
    const endpoints = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
    let lastError = 'No Overpass endpoint available';
    for (const endpoint of endpoints) {
      try {
        const upstream = await fetch(endpoint, {
          method: 'POST',
          headers: {'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','User-Agent':'ToplivoUfa/1.0 contact: admin'},
          body: 'data=' + encodeURIComponent(query),
          signal: AbortSignal.timeout(50000)
        });
        if (!upstream.ok) throw new Error('Overpass HTTP ' + upstream.status);
        const body = await upstream.text();
        const parsed = JSON.parse(body);
        if (!Array.isArray(parsed.elements)) throw new Error('Invalid Overpass response');
        res.writeHead(200, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'});
        return res.end(JSON.stringify(parsed));
      } catch (error) {
        lastError = error.message || String(error);
      }
    }
    res.writeHead(502, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    return res.end(JSON.stringify({error:'Не удалось получить данные OpenStreetMap',details:lastError}));
  }
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400); return res.end('Bad request'); }
  const file = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const target = path.resolve(root, file);
  if (!target.startsWith(root + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
    res.writeHead(404); return res.end('Not found');
  }
  const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml'};
  res.writeHead(200, {'Content-Type':types[path.extname(target)] || 'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin'});
  fs.createReadStream(target).pipe(res);
});
const port = Number(process.env.PORT || 3000);
server.listen(port, '0.0.0.0', () => console.log('ТОПЛИВО УФА listening on ' + port));

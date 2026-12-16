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
const STATIONS_TTL_MS = 15 * 60 * 1000;
const STATIONS_BBOX = '(54.45,55.55,55.05,56.35)';
const STATIONS_QUERY = '[out:json][timeout:35];nwr["amenity"="fuel"]' + STATIONS_BBOX + ';out center tags;';
const OVERPASS_ENDPOINTS = [
  'https://maps.vk.com/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter'
];
let stationCache = null;
let stationCacheAt = 0;
let stationRequest = null;

async function getStations() {
  if (stationCache && Date.now() - stationCacheAt < STATIONS_TTL_MS) {
    return { data: stationCache, source: 'cache' };
  }
  if (stationRequest) return stationRequest;
  stationRequest = (async () => {
    const errors = [];
    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'Accept': 'application/json',
            'User-Agent': 'ToplivoUfa/1.2 (Ufa fuel station map; OpenStreetMap data)'
          },
          body: new URLSearchParams({ data: STATIONS_QUERY }).toString(),
          signal: AbortSignal.timeout(45000)
        });
        const body = await response.text();
        if (!response.ok) throw new Error('HTTP ' + response.status + ': ' + body.slice(0, 160).replace(/\\s+/g, ' '));
        let parsed;
        try { parsed = JSON.parse(body); }
        catch { throw new Error('источник вернул не JSON: ' + body.slice(0, 120).replace(/\\s+/g, ' ')); }
        if (!parsed || !Array.isArray(parsed.elements)) throw new Error('в JSON отсутствует массив elements');
        if (parsed.elements.length === 0) throw new Error('источник вернул 0 объектов');
        stationCache = parsed;
        stationCacheAt = Date.now();
        console.log('[stations] OK source=' + endpoint + ' elements=' + parsed.elements.length);
        return { data: parsed, source: endpoint };
      } catch (error) {
        const message = error && error.message ? error.message : String(error);
        errors.push(endpoint + ': ' + message);
        console.error('[stations] failed source=' + endpoint + ' error=' + message);
      }
    }
    if (stationCache) {
      console.warn('[stations] all sources failed; serving stale cache elements=' + stationCache.elements.length);
      return { data: stationCache, source: 'stale-cache', stale: true };
    }
    const error = new Error('Не удалось получить данные ни из одного источника: ' + errors.join(' | '));
    error.statusCode = 502;
    throw error;
  })();
  try { return await stationRequest; }
  finally { stationRequest = null; }
}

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
    try {
      const result = await getStations();
      res.writeHead(200, {
        'Content-Type':'application/json; charset=utf-8',
        'Cache-Control':'private, max-age=300',
        'X-Content-Type-Options':'nosniff',
        'X-Stations-Count':String(result.data.elements.length),
        'X-Stations-Source':result.source
      });
      return res.end(JSON.stringify(result.data));
    } catch (error) {
      console.error('[stations] API failed:', error.message);
      res.writeHead(error.statusCode || 502, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      return res.end(JSON.stringify({error:'Не удалось загрузить список АЗС Уфы',details:error.message}));
    }
  }

  const file = pathname === '/' ? 'index.html' : pathname.replace(/^\\/+/, '');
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

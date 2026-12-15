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
const server = http.createServer((req, res) => {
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

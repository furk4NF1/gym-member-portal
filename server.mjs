import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, realpath } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDatabase } from './server/database.mjs';
import { HttpError, createLimiter, checkRequestOrigin, findSession, requireCsrf } from './server/security.mjs';
import { makeApiHandler } from './server/routes.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

async function readJson(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
    throw new HttpError(415, 'İstek JSON biçiminde olmalı.');
  }
  const contentLength = Number(req.headers['content-length'] || 0);
  if (contentLength > 32 * 1024) throw new HttpError(413, 'İstek çok büyük.');
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size <= 32 * 1024) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > 32 * 1024) return reject(new HttpError(413, 'İstek çok büyük.'));
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error();
        resolveBody(data);
      } catch { reject(new HttpError(400, 'İstek okunamadı. Geçerli bir JSON nesnesi gönderin.')); }
    });
    req.on('error', reject);
  });
}

function headers(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
}

export function createApp({ dataDir = process.env.GYM_DATA_DIR || join(root, 'data'), publicDir = join(root, 'public'), secureCookies = false } = {}) {
  const db = openDatabase(resolve(dataDir));
  const directory = resolve(publicDir);
  const limit = createLimiter();
  const handleApi = makeApiHandler(db, { limit, secureCookies });
  const server = http.createServer(async (req, res) => {
    headers(res);
    try {
      checkRequestOrigin(req);
      let path;
      try { path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
      catch { throw new HttpError(400, 'Adres okunamadı.'); }
      if (path.includes('\\') || path.includes('\0') || path.split('/').includes('..')) throw new HttpError(404, 'Sayfa bulunamadı.');
      if (path.startsWith('/api/')) {
        const user = findSession(db, req);
        const writing = !['GET', 'HEAD'].includes(req.method);
        if (writing) requireCsrf(req, user);
        const body = writing ? await readJson(req) : {};
        return await handleApi({ req, res, path, user, body });
      }
      if (!['GET', 'HEAD'].includes(req.method)) throw new HttpError(405, 'Bu sayfa için işlem desteklenmiyor.');
      if (path === '/') path = '/home.html';
      const type = mime[extname(path).toLowerCase()];
      if (!type) throw new HttpError(404, 'Sayfa bulunamadı.');
      const requested = resolve(directory, `.${path}`);
      if (!requested.startsWith(directory + sep)) throw new HttpError(404, 'Sayfa bulunamadı.');
      let actual, info;
      try {
        actual = await realpath(requested);
        if (!actual.startsWith(directory + sep)) throw new Error('outside public');
        info = await stat(actual);
        if (!info.isFile()) throw new Error('not a file');
      } catch { throw new HttpError(404, 'Sayfa bulunamadı.'); }
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size });
      if (req.method === 'HEAD') return res.end();
      const stream = createReadStream(actual);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 429) res.setHeader('Retry-After', '900');
      if (status === 500) console.error('İstek tamamlanamadı:', error.code || error.name || 'ServerError');
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: status === 500 ? 'İşlem tamamlanamadı. Lütfen tekrar deneyin.' : error.message }));
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.on('close', () => db.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 4310);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT 1024–65535 arasında olmalı.');
  const app = createApp();
  app.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? `${port} numaralı bağlantı noktası kullanımda. Açık GYM sunucusunu kontrol edin veya PORT seçin.` : `Sunucu başlatılamadı: ${error.code || error.name}`);
    app.close();
    process.exitCode = 1;
  });
  app.listen(port, '127.0.0.1', () => console.log(`GYM hazır: http://localhost:${port}\nKapatmak için Ctrl+C. Yönetici hesabı için: npm run init-admin`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close(() => process.exit(0)));
}

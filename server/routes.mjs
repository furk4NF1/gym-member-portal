import catalog from './catalog.mjs';
import { publicUser, membershipColumns, bookingColumns, readSettings, defaultSettings, transaction } from './database.mjs';
import { HttpError, text, email, password, hashPassword, verifyPassword, createSession, sessionCookie, clearCookie, requireUser } from './security.mjs';

const now = () => new Date().toISOString();
const idOf = value => {
  if (!/^[1-9]\d{0,14}$/.test(value)) throw new HttpError(404, 'Kayıt bulunamadı.');
  return Number(value);
};
const memberRole = user => requireUser(user, 'member');

function membership(db, id) {
  return db.prepare(`SELECT ${membershipColumns} FROM memberships m WHERE m.id=?`).get(id);
}

function booking(db, id) {
  return db.prepare(`SELECT ${bookingColumns} FROM bookings b WHERE b.id=?`).get(id);
}

function validateDate(value, required) {
  const result = text(value, 'Tercih edilen tarih', { optional: true, max: 10 });
  if (!result && !required) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result)) throw new HttpError(400, 'Geçerli bir tarih seçin.');
  const date = new Date(`${result}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== result) {
    throw new HttpError(400, 'Geçerli bir tarih seçin.');
  }
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const latest = new Date(`${today}T12:00:00Z`);
  latest.setUTCFullYear(latest.getUTCFullYear() + 1);
  if (result < today || result > latest.toISOString().slice(0, 10)) {
    throw new HttpError(400, 'Bugün ile gelecek bir yıl arasında bir tarih seçin.');
  }
  return result;
}

function nextStatus(current, next, allowed) {
  if (current === next) return;
  if (!allowed[current]?.includes(next)) throw new HttpError(409, 'Bu kayıt artık seçilen duruma geçirilemiyor. Listeyi yenileyin.');
}

function settingsInput(body) {
  const result = {};
  for (const key of Object.keys(defaultSettings)) {
    result[key] = text(body[key], key === 'hours' ? 'Çalışma saatleri' : 'İletişim bilgisi', { max: key === 'address' || key === 'hours' ? 300 : 254 });
  }
  if (result.email) result.email = email(result.email);
  if (result.phone && !/^[+\d\s()\-]{5,25}$/.test(result.phone)) throw new HttpError(400, 'Geçerli bir telefon numarası yazın.');
  for (const key of ['instagram', 'linkedin', 'github']) {
    if (!result[key]) continue;
    let url;
    try { url = new URL(result[key]); } catch { throw new HttpError(400, 'Sosyal medya bağlantısı https:// ile başlayan tam bir adres olmalı.'); }
    const domains = { instagram: ['instagram.com', 'www.instagram.com'], linkedin: ['linkedin.com', 'www.linkedin.com'], github: ['github.com', 'www.github.com'] };
    if (url.protocol !== 'https:' || !domains[key].includes(url.hostname) || url.username || url.password || url.port) {
      throw new HttpError(400, `${key} bağlantısını ilgili platformun https:// adresiyle yazın.`);
    }
    result[key] = url.href;
  }
  return result;
}

export function makeApiHandler(db, { limit, secureCookies = false }) {
  // The same expensive verification path is used even when an account does not exist.
  const dummyHash = hashPassword('unused-' + crypto.randomUUID());

  return async function handleApi({ req, res, path, body, user }) {
    const method = req.method;
    const ip = req.socket.remoteAddress || 'local';
    const reply = (value, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    };
    const authenticate = row => {
      if (user) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(user.token_hash);
      const session = createSession(db, row.id);
      res.setHeader('Set-Cookie', sessionCookie(session.token, secureCookies));
      return { user: publicUser(row), csrfToken: session.csrfToken };
    };

    if (method === 'GET' && path === '/api/auth/me') {
      return reply({ user: publicUser(user), csrfToken: user?.csrf_token || null });
    }
    if (method === 'GET' && path === '/api/health') return reply({ service: 'gym-uye-portali', status: 'ok' });
    if (method === 'GET' && path === '/api/catalog') return reply(catalog);
    if (method === 'GET' && path === '/api/settings') return reply(readSettings(db));

    if (method === 'POST' && path === '/api/auth/register') {
      limit(`register:${ip}`, 12);
      const name = text(body.name, 'Ad soyad', { min: 2, max: 80 });
      const address = email(body.email);
      const secret = password(body.password);
      if (db.prepare('SELECT id FROM users WHERE email=?').get(address)) throw new HttpError(409, 'Bu e-posta zaten kayıtlı. Giriş yapmayı deneyin.');
      const passwordHash = await hashPassword(secret);
      let result;
      try {
        result = db.prepare("INSERT INTO users (name,email,password_hash,role,created_at) VALUES (?,?,?,'member',?)")
          .run(name, address, passwordHash, now());
      } catch (error) {
        if (error.code?.startsWith('SQLITE_CONSTRAINT') || error.message?.includes('UNIQUE constraint')) throw new HttpError(409, 'Bu e-posta zaten kayıtlı.');
        throw error;
      }
      return reply(authenticate(db.prepare('SELECT * FROM users WHERE id=?').get(result.lastInsertRowid)), 201);
    }

    if (method === 'POST' && path === '/api/auth/login') {
      limit(`login-ip:${ip}`, 30);
      const address = email(body.email);
      limit(`login-account:${address}`, 12);
      if (!['member', 'admin'].includes(body.portal)) throw new HttpError(400, 'Üye veya yönetici girişini seçin.');
      if (typeof body.password !== 'string' || !body.password || body.password.length > 128) throw new HttpError(400, 'Parolanızı yazın.');
      const row = db.prepare('SELECT * FROM users WHERE email=?').get(address);
      const verified = await verifyPassword(body.password, row?.password_hash || await dummyHash);
      if (!verified || !row?.is_active || (body.portal === 'admin' && row.role !== 'admin')) {
        throw new HttpError(401, 'Giriş bilgileri hatalı veya bu giriş alanı için yetkiniz yok.');
      }
      return reply(authenticate(row));
    }

    if (method === 'POST' && path === '/api/auth/logout') {
      requireUser(user);
      db.prepare('DELETE FROM sessions WHERE token_hash=?').run(user.token_hash);
      res.setHeader('Set-Cookie', clearCookie(secureCookies));
      return reply({ ok: true });
    }

    if (method === 'POST' && path === '/api/auth/password') {
      requireUser(user);
      limit(`password:${user.id}`, 8);
      const newPassword = password(body.newPassword);
      if (!await verifyPassword(body.currentPassword, user.password_hash)) throw new HttpError(400, 'Mevcut parola hatalı.');
      if (newPassword === body.currentPassword) throw new HttpError(400, 'Yeni parola mevcut paroladan farklı olmalı.');
      const encoded = await hashPassword(newPassword);
      transaction(db, () => {
        db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(encoded, user.id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
      });
      res.setHeader('Set-Cookie', clearCookie(secureCookies));
      return reply({ ok: true });
    }

    if (method === 'POST' && path === '/api/contact') {
      limit(`contact:${ip}`, 8);
      const name = text(body.name, 'Ad soyad', { min: 2, max: 80 });
      const address = email(body.email);
      const subject = text(body.subject, 'Konu', { min: 3, max: 120 });
      const message = text(body.message, 'Mesaj', { min: 10, max: 3000 });
      db.prepare('INSERT INTO messages(name,email,subject,message,created_at) VALUES(?,?,?,?,?)')
        .run(name, address, subject, message, now());
      return reply({ ok: true }, 201);
    }

    if (path.startsWith('/api/member/')) memberRole(user);
    if (method === 'GET' && path === '/api/member/overview') {
      return reply({
        user: publicUser(user),
        membership: db.prepare(`SELECT ${membershipColumns} FROM memberships m WHERE m.user_id=? ORDER BY m.id DESC LIMIT 1`).get(user.id) || null,
        bookings: db.prepare(`SELECT ${bookingColumns} FROM bookings b WHERE b.user_id=? ORDER BY b.id DESC`).all(user.id)
      });
    }

    if (method === 'PATCH' && path === '/api/member/profile') {
      const name = text(body.name, 'Ad soyad', { min: 2, max: 80 });
      const phone = text(body.phone, 'Telefon', { max: 25, optional: true });
      if (phone && !/^[+\d\s()\-]{5,25}$/.test(phone)) throw new HttpError(400, 'Geçerli bir telefon numarası yazın.');
      db.prepare('UPDATE users SET name=?,phone=? WHERE id=?').run(name, phone, user.id);
      return reply({ user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(user.id)) });
    }

    if (method === 'POST' && path === '/api/member/membership') {
      const plan = catalog.plans.find(item => item.id === body.planId);
      if (!plan) throw new HttpError(400, 'Geçerli bir üyelik planı seçin.');
      const result = transaction(db, () => {
        const open = db.prepare("SELECT id FROM memberships WHERE user_id=? AND status IN ('pending','active')").get(user.id);
        if (open) throw new HttpError(409, 'Zaten aktif üyeliğiniz veya bekleyen bir üyelik başvurunuz var.');
        const stamp = now();
        return db.prepare("INSERT INTO memberships(user_id,plan_id,plan_title,status,created_at,updated_at) VALUES(?,?,?,'pending',?,?)")
          .run(user.id, plan.id, plan.title, stamp, stamp);
      });
      return reply({ membership: membership(db, result.lastInsertRowid) }, 201);
    }

    if (method === 'POST' && path === '/api/member/bookings') {
      limit(`booking:${user.id}`, 30);
      const collections = { trainer: catalog.trainers, course: catalog.courses, workshop: catalog.workshops };
      if (!Object.hasOwn(collections, body.kind)) throw new HttpError(400, 'Başvuru türü geçersiz.');
      const item = collections[body.kind].find(item => item.id === body.itemId);
      if (!item) throw new HttpError(400, 'Seçilen ders veya antrenör bulunamadı.');
      const preferredDate = validateDate(body.preferredDate, body.kind === 'trainer');
      const note = text(body.note, 'Not', { max: 500, optional: true });
      const result = transaction(db, () => {
        const open = db.prepare("SELECT id FROM bookings WHERE user_id=? AND kind=? AND item_id=? AND status IN ('pending','approved')")
          .get(user.id, body.kind, item.id);
        if (open) throw new HttpError(409, 'Bu seçenek için zaten bekleyen veya onaylanan bir başvurunuz var.');
        const stamp = now();
        return db.prepare("INSERT INTO bookings(user_id,kind,item_id,item_title,preferred_date,note,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'pending',?,?)")
          .run(user.id, body.kind, item.id, item.title, preferredDate, note, stamp, stamp);
      });
      return reply({ booking: booking(db, result.lastInsertRowid) }, 201);
    }

    let match = path.match(/^\/api\/member\/bookings\/(\d+)$/);
    if (method === 'PATCH' && match) {
      const id = idOf(match[1]);
      const existing = booking(db, id);
      if (!existing || existing.userId !== user.id) throw new HttpError(404, 'Başvuru bulunamadı.');
      if (body.status !== 'cancelled') throw new HttpError(400, 'Yalnızca başvurunuzu iptal edebilirsiniz.');
      nextStatus(existing.status, body.status, { pending: ['cancelled'], approved: ['cancelled'] });
      db.prepare('UPDATE bookings SET status=?,updated_at=? WHERE id=? AND user_id=?').run('cancelled', now(), id, user.id);
      return reply({ booking: booking(db, id) });
    }

    if (path.startsWith('/api/admin/')) requireUser(user, 'admin');
    if (method === 'GET' && path === '/api/admin/overview') {
      return reply({
        users: db.prepare("SELECT * FROM users WHERE role='member' ORDER BY id DESC").all().map(publicUser),
        bookings: db.prepare(`SELECT ${bookingColumns}, u.name, u.email FROM bookings b JOIN users u ON u.id=b.user_id ORDER BY b.id DESC`).all(),
        memberships: db.prepare(`SELECT ${membershipColumns}, u.name, u.email FROM memberships m JOIN users u ON u.id=m.user_id ORDER BY m.id DESC`).all(),
        messages: db.prepare('SELECT id,name,email,subject,message,status,created_at AS createdAt FROM messages ORDER BY id DESC').all()
      });
    }

    match = path.match(/^\/api\/admin\/users\/(\d+)$/);
    if (method === 'PATCH' && match) {
      const id = idOf(match[1]);
      if (typeof body.isActive !== 'boolean') throw new HttpError(400, 'Hesap durumu geçersiz.');
      const row = db.prepare("SELECT id FROM users WHERE id=? AND role='member'").get(id);
      if (!row) throw new HttpError(404, 'Üye bulunamadı.');
      transaction(db, () => {
        db.prepare('UPDATE users SET is_active=? WHERE id=?').run(Number(body.isActive), id);
        if (!body.isActive) db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
      });
      return reply({ ok: true });
    }

    match = path.match(/^\/api\/admin\/memberships\/(\d+)$/);
    if (method === 'PATCH' && match) {
      const id = idOf(match[1]);
      if (!['active', 'rejected', 'cancelled'].includes(body.status)) throw new HttpError(400, 'Üyelik durumu geçersiz.');
      const existing = membership(db, id);
      if (!existing) throw new HttpError(404, 'Üyelik bulunamadı.');
      nextStatus(existing.status, body.status, { pending: ['active', 'rejected', 'cancelled'], active: ['cancelled'] });
      if (body.status === 'active' && !db.prepare('SELECT is_active FROM users WHERE id=?').get(existing.userId)?.is_active) {
        throw new HttpError(409, 'Askıya alınmış hesabın üyeliği etkinleştirilemez.');
      }
      db.prepare('UPDATE memberships SET status=?,updated_at=? WHERE id=?').run(body.status, now(), id);
      return reply({ ok: true });
    }

    match = path.match(/^\/api\/admin\/bookings\/(\d+)$/);
    if (method === 'PATCH' && match) {
      const id = idOf(match[1]);
      if (!['approved', 'rejected', 'cancelled'].includes(body.status)) throw new HttpError(400, 'Başvuru durumu geçersiz.');
      const existing = booking(db, id);
      if (!existing) throw new HttpError(404, 'Başvuru bulunamadı.');
      nextStatus(existing.status, body.status, { pending: ['approved', 'rejected', 'cancelled'], approved: ['cancelled'] });
      if (body.status === 'approved' && !db.prepare('SELECT is_active FROM users WHERE id=?').get(existing.userId)?.is_active) {
        throw new HttpError(409, 'Askıya alınmış hesabın başvurusu onaylanamaz.');
      }
      db.prepare('UPDATE bookings SET status=?,updated_at=? WHERE id=?').run(body.status, now(), id);
      return reply({ ok: true });
    }

    match = path.match(/^\/api\/admin\/messages\/(\d+)$/);
    if (method === 'PATCH' && match) {
      const id = idOf(match[1]);
      if (!['read', 'new'].includes(body.status)) throw new HttpError(400, 'Mesaj durumu geçersiz.');
      const result = db.prepare('UPDATE messages SET status=? WHERE id=?').run(body.status, id);
      if (!result.changes) throw new HttpError(404, 'Mesaj bulunamadı.');
      return reply({ ok: true });
    }

    if (method === 'PATCH' && path === '/api/admin/settings') {
      const settings = settingsInput(body);
      transaction(db, () => {
        const update = db.prepare('UPDATE settings SET value=? WHERE key=?');
        for (const [key, value] of Object.entries(settings)) update.run(value, key);
      });
      return reply(readSettings(db));
    }

    throw new HttpError(404, 'İstenen işlem bulunamadı.');
  };
}

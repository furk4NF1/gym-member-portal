import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createApp } from '../server.mjs';

const run = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const password = 'Member-Test-Password-82!';

test('persistent member, admin and access-control workflows', { timeout: 60000 }, async t => {
  const tempRoot = resolve(tmpdir());
  const dataDir = await mkdtemp(join(tempRoot, 'gym-api-test-'));
  let server;
  let origin;
  const start = async () => {
    server = createApp({ dataDir, publicDir: join(root, 'public') });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = `http://127.0.0.1:${server.address().port}`;
  };
  const stop = async () => {
    if (!server?.listening) return;
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  };
  function client() {
    return {
      cookie: '', csrf: '',
      async request(route, { method = 'GET', body, csrf = this.csrf, requestOrigin = origin, raw, headers = {} } = {}) {
        const response = await fetch(origin + route, {
          method,
          headers: {
            ...(this.cookie ? { Cookie: this.cookie } : {}),
            ...(method !== 'GET' ? { Origin: requestOrigin, 'Content-Type': 'application/json' } : {}),
            ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
            ...headers,
          },
          body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
          redirect: 'manual',
        });
        const cookie = response.headers.getSetCookie()[0];
        if (cookie) this.cookie = cookie.split(';')[0];
        const text = await response.text();
        let data;
        try { data = JSON.parse(text); } catch { data = text; }
        if (data?.csrfToken) this.csrf = data.csrfToken;
        return { status: response.status, data, headers: response.headers };
      },
    };
  }
  function status(result, expected, label) {
    assert.ok([expected].flat().includes(result.status), `${label}: expected ${expected}, received ${result.status}: ${JSON.stringify(result.data)}`);
    return result.data;
  }
  try {
    const bootstrap = await run(process.execPath, ['scripts/init-admin.mjs'], { cwd: root, env: { ...process.env, GYM_DATA_DIR: dataDir } });
    const credentials = await readFile(join(dataDir, 'admin-baslangic.txt'), 'utf8');
    const adminEmail = credentials.match(/^E-posta: (.+)$/m)?.[1].trim();
    const adminPassword = credentials.match(/^Parola: (.+)$/m)?.[1].trim();
    assert.ok(adminEmail && adminPassword, 'Bootstrap must create usable local admin credentials');
    assert.ok(!bootstrap.stdout.includes(adminPassword), 'Bootstrap logs must not expose the generated password');
    await start();
    const guest = client(), alice = client(), bob = client(), admin = client();
    let aliceUser, bobUser, catalog, bookingId, membershipId, messageId;

    await t.test('public content works and private files are never served', async () => {
      status(await guest.request('/home.html'), 200, 'Home page');
      catalog = status(await guest.request('/api/catalog'), 200, 'Catalog');
      assert.ok(catalog.trainers.length && catalog.courses.length && catalog.workshops.length && catalog.plans.length);
      for (const url of ['/server.mjs', '/server/database.mjs', '/package.json', '/data/gym.sqlite', '/data/admin-baslangic.txt', '/%2e%2e%2fdata%2fgym.sqlite', '/%2e%2e%5cdata%5cgym.sqlite']) {
        const response = await guest.request(url);
        assert.ok([400, 403, 404].includes(response.status), `Private file exposed at ${url}`);
      }
      assert.equal(status(await guest.request('/api/auth/me'), 200, 'Anonymous session').user, null);
      status(await guest.request('/api/member/overview'), 401, 'Anonymous member access');
      status(await guest.request('/api/admin/overview'), 401, 'Anonymous admin access');
    });

    await t.test('registration creates only members and starts protected sessions', async () => {
      const response = await alice.request('/api/auth/register', { method: 'POST', body: { name: 'Test Alice', email: 'alice@example.test', password, role: 'admin', isActive: true } });
      aliceUser = status(response, [200, 201], 'Alice registration').user;
      assert.equal(aliceUser.role, 'member');
      assert.ok(alice.csrf && alice.cookie);
      const setCookie = response.headers.getSetCookie().join(';');
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /SameSite=Strict/i);
      bobUser = status(await bob.request('/api/auth/register', { method: 'POST', body: { name: 'Test Bob', email: 'bob@example.test', password } }), [200, 201], 'Bob registration').user;
      assert.notEqual(aliceUser.id, bobUser.id);
      status(await guest.request('/api/auth/register', { method: 'POST', body: { name: 'Duplicate', email: 'ALICE@example.test', password } }), [400, 409], 'Duplicate email');
      status(await guest.request('/api/auth/register', { method: 'POST', body: { name: 'Short Password', email: 'weak@example.test', password: '123' } }), [400, 422], 'Weak password');
      status(await guest.request('/api/auth/login', { method: 'POST', body: { email: 'alice@example.test', password, portal: 'admin' } }), [401, 403], 'Member attempting admin portal');
      const adminLogin = status(await admin.request('/api/auth/login', { method: 'POST', body: { email: adminEmail, password: adminPassword, portal: 'admin' } }), 200, 'Admin login');
      assert.equal(adminLogin.user.role, 'admin');
    });

    await t.test('the server enforces role and CSRF restrictions on writes', async () => {
      status(await alice.request('/api/admin/overview'), 403, 'Member admin read');
      status(await alice.request(`/api/admin/users/${bobUser.id}`, { method: 'PATCH', body: { isActive: false } }), 403, 'Member admin write');
      status(await alice.request('/api/member/profile', { method: 'PATCH', body: { name: 'Unsafe', phone: '' }, csrf: '' }), 403, 'Missing CSRF');
      status(await alice.request('/api/member/profile', { method: 'PATCH', body: { name: 'Unsafe', phone: '' }, csrf: 'incorrect' }), 403, 'Incorrect CSRF');
      status(await alice.request('/api/member/profile', { method: 'PATCH', body: { name: 'Unsafe', phone: '' }, requestOrigin: 'https://another-site.example' }), 403, 'Cross-origin write');
      const result = status(await alice.request('/api/member/profile', { method: 'PATCH', body: { name: 'Alice Updated', phone: '05000000000', role: 'admin' } }), 200, 'Update profile');
      assert.equal(result.user.name, 'Alice Updated');
      assert.equal(result.user.role, 'member');
      status(await guest.request('/api/auth/login', { method: 'POST', raw: '{' }), 400, 'Malformed JSON');
    });

    await t.test('bookings belong to one user and cannot be duplicated or stolen', async () => {
      const trainer = catalog.trainers[0];
      status(await alice.request('/api/member/bookings', { method: 'POST', body: { kind: 'trainer', itemId: trainer.id, note: '', preferredDate: '' } }), [400, 422], 'Trainer date required');
      // UTC midnight and Istanbul midnight differ. A future day is valid in both.
      const futureDay = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      const pastDay = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
      status(await alice.request('/api/member/bookings', { method: 'POST', body: { kind: 'trainer', itemId: trainer.id, note: '', preferredDate: pastDay } }), 400, 'Past dates are rejected');
      const request = { kind: 'trainer', itemId: trainer.id, preferredDate: futureDay, note: 'Başlangıç seansı' };
      const booking = status(await alice.request('/api/member/bookings', { method: 'POST', body: request }), [200, 201], 'Trainer booking').booking;
      bookingId = booking.id;
      assert.equal(booking.status, 'pending');
      status(await alice.request('/api/member/bookings', { method: 'POST', body: request }), 409, 'Duplicate booking');
      status(await bob.request(`/api/member/bookings/${bookingId}`, { method: 'PATCH', body: { status: 'cancelled' } }), [403, 404], 'Other member cancellation');
      assert.equal(status(await bob.request('/api/member/overview'), 200, 'Bob overview').bookings.length, 0);
      status(await alice.request('/api/member/bookings', { method: 'POST', body: { kind: 'course', itemId: 'missing-course', preferredDate: '', note: '' } }), [400, 404, 422], 'Missing catalog item');
      status(await alice.request('/api/member/bookings', { method: 'POST', body: { kind: 'course', itemId: catalog.courses[0].id, preferredDate: '', note: '' } }), [200, 201], 'Course enrollment');
      status(await bob.request('/api/member/bookings', { method: 'POST', body: { kind: 'workshop', itemId: catalog.workshops[0].id, preferredDate: '', note: '' } }), [200, 201], 'Workshop enrollment');
    });

    await t.test('membership requests and contact messages reach the admin', async () => {
      const request = { planId: catalog.plans[0].id };
      const membership = status(await alice.request('/api/member/membership', { method: 'POST', body: request }), [200, 201], 'Membership request').membership;
      membershipId = membership.id;
      assert.equal(membership.status, 'pending');
      status(await alice.request('/api/member/membership', { method: 'POST', body: request }), 409, 'Duplicate membership');
      status(await guest.request('/api/contact', { method: 'POST', body: { name: 'Test Visitor', email: 'visitor@example.test', subject: 'Saatler', message: 'Hafta sonu grup dersleri var mı?' } }), [200, 201], 'Contact message');
      const overview = status(await admin.request('/api/admin/overview'), 200, 'Admin overview');
      assert.equal(overview.users.length, 2);
      assert.ok(overview.users.every(user => user.role === 'member'));
      assert.ok(overview.bookings.some(booking => booking.id === bookingId && booking.userId === aliceUser.id));
      assert.ok(overview.memberships.some(item => item.id === membershipId && item.userId === aliceUser.id));
      assert.equal(overview.messages.length, 1);
      messageId = overview.messages[0].id;
      status(await admin.request(`/api/admin/bookings/${bookingId}`, { method: 'PATCH', body: { status: 'approved' } }), 200, 'Approve booking');
      status(await admin.request(`/api/admin/memberships/${membershipId}`, { method: 'PATCH', body: { status: 'active' } }), 200, 'Activate membership');
      status(await admin.request(`/api/admin/messages/${messageId}`, { method: 'PATCH', body: { status: 'read' } }), 200, 'Read message');
      const member = status(await alice.request('/api/member/overview'), 200, 'Member updated overview');
      assert.equal(member.membership.status, 'active');
      assert.equal(member.bookings.find(item => item.id === bookingId).status, 'approved');
    });

    await t.test('settings accept safe contact links and reject script URLs', async () => {
      const settings = status(await guest.request('/api/settings'), 200, 'Public settings');
      const updated = { ...settings, phone: '+90 500 000 00 00', email: 'test@example.test', github: 'https://github.com/example' };
      status(await admin.request('/api/admin/settings', { method: 'PATCH', body: updated }), 200, 'Update settings');
      assert.equal(status(await guest.request('/api/settings'), 200, 'Saved settings').github, updated.github);
      status(await admin.request('/api/admin/settings', { method: 'PATCH', body: { ...updated, github: 'javascript:alert(1)' } }), [400, 422], 'Unsafe settings link');
      assert.equal(status(await guest.request('/api/settings'), 200, 'Settings unchanged').github, updated.github);
    });

    await t.test('password changes and account suspension revoke existing sessions', async () => {
      const secondAlice = client();
      status(await secondAlice.request('/api/auth/login', { method: 'POST', body: { email: 'alice@example.test', password, portal: 'member' } }), 200, 'Second Alice session');
      const newPassword = 'Changed-Member-Password-94!';
      status(await alice.request('/api/auth/password', { method: 'POST', body: { currentPassword: password, newPassword } }), 200, 'Change password');
      status(await secondAlice.request('/api/member/overview'), 401, 'Older session revoked');
      status(await alice.request('/api/member/overview'), 401, 'Current session revoked');
      status(await alice.request('/api/auth/login', { method: 'POST', body: { email: 'alice@example.test', password: newPassword, portal: 'member' } }), 200, 'Login with changed password');
      status(await admin.request(`/api/admin/users/${bobUser.id}`, { method: 'PATCH', body: { isActive: false } }), 200, 'Suspend Bob');
      status(await bob.request('/api/member/overview'), 401, 'Suspended session revoked');
      status(await bob.request('/api/auth/login', { method: 'POST', body: { email: 'bob@example.test', password, portal: 'member' } }), [401, 403], 'Suspended login denied');
      status(await alice.request(`/api/member/bookings/${bookingId}`, { method: 'PATCH', body: { status: 'cancelled' } }), 200, 'Cancel own booking');
      status(await alice.request('/api/auth/logout', { method: 'POST', body: {} }), 200, 'Logout');
      status(await alice.request('/api/member/overview'), 401, 'Logged out session denied');
    });

    await t.test('data survives restart and admin initialization never resets an existing account', async () => {
      await stop();
      const secondBootstrap = await run(process.execPath, ['scripts/init-admin.mjs'], { cwd: root, env: { ...process.env, GYM_DATA_DIR: dataDir } });
      assert.ok(!secondBootstrap.stdout.includes(adminPassword));
      assert.equal(await readFile(join(dataDir, 'admin-baslangic.txt'), 'utf8'), credentials);
      await start();
      const freshAdmin = client();
      status(await freshAdmin.request('/api/auth/login', { method: 'POST', body: { email: adminEmail, password: adminPassword, portal: 'admin' } }), 200, 'Existing admin login after restart');
      const persisted = status(await freshAdmin.request('/api/admin/overview'), 200, 'Persistent overview');
      assert.equal(persisted.users.length, 2);
      assert.equal(persisted.memberships.find(item => item.id === membershipId).status, 'active');
      assert.equal(persisted.messages.find(item => item.id === messageId).status, 'read');
      assert.equal(persisted.users.find(item => item.id === bobUser.id).isActive, false);
      assert.equal(persisted.bookings.find(item => item.id === bookingId).status, 'cancelled');
    });
  } finally {
    await stop();
    const resolved = resolve(dataDir);
    assert.ok(resolved.startsWith(join(tempRoot, 'gym-api-test-')), 'Cleanup stays inside the isolated test directory');
    await rm(resolved, { recursive: true, force: true });
  }
});

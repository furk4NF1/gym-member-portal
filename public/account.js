import { request, getSession, setSession, escapeHtml as esc } from './api.js';

const $ = selector => document.querySelector(selector);
const statusLabels = { pending: 'Onay bekliyor', approved: 'Onaylandı', active: 'Aktif', rejected: 'Reddedildi', cancelled: 'İptal edildi', new: 'Yeni', read: 'Okundu', inactive: 'Askıya alındı' };
const kindLabels = { trainer: 'Antrenör seansı', course: 'Eğitim', workshop: 'Workshop' };
const money = value => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(value);
const date = value => value ? new Date(value.length === 10 ? `${value}T12:00:00` : value).toLocaleDateString('tr-TR') : 'Tarih yönetimle planlanacak';
const badge = status => `<span class="status-badge ${esc(status)}">${esc(statusLabels[status] || status)}</span>`;
const empty = text => `<div class="empty-state">${esc(text)}</div>`;
const values = form => Object.fromEntries(new FormData(form));
let catalog, overview, adminData;

function message(text, isError = false) {
  const element = $('#page-message');
  element.hidden = false;
  element.className = `feedback${isError ? ' error' : ''}`;
  element.setAttribute('role', isError ? 'alert' : 'status');
  element.textContent = text;
  element.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function busy(button, action) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try { await action(); }
  catch (error) {
    message(error.status === 401 ? 'Oturumun sona erdi. Üye girişi sayfasından yeniden giriş yap.' : error.message, true);
  } finally { if (button) button.disabled = false; }
}

function bindForm(id, action) {
  const form = $(id);
  form?.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    busy(form.querySelector('[type=submit]'), () => action(values(form), form));
  });
}

async function logout() {
  await request('/api/auth/logout', { method: 'POST', body: {} });
  location.assign('/kilit.html');
}

function safeReturn(value) {
  if (!value) return '/member.html';
  try {
    const target = new URL(value, location.origin);
    if (target.origin === location.origin && ['/member.html', '/home.html'].includes(target.pathname)) return target.pathname + target.search + target.hash;
  } catch { /* Invalid return addresses fall back to the member panel. */ }
  return '/member.html';
}

async function initLogin() {
  const params = new URLSearchParams(location.search);
  const mode = ['register', 'admin'].includes(params.get('mode')) ? params.get('mode') : 'login';
  const registering = mode === 'register';
  const form = $('#auth-form');
  $('#auth-title').textContent = registering ? 'Aramıza katıl' : mode === 'admin' ? 'Yönetici girişi' : 'Tekrar hoş geldin';
  $('#auth-description').textContent = registering ? 'Hesabını oluştur, sana uygun eğitimleri ve üyeliği seç.' : mode === 'admin' ? 'Salonun üyelerini ve gelen başvuruları yönet.' : 'Derslerini ve üyeliğini yönetmek için giriş yap.';
  $('#auth-submit').textContent = registering ? 'Hesap oluştur' : 'Giriş yap';
  $('#auth-note').textContent = mode === 'admin' ? 'Yönetici hesabı salon tarafından oluşturulur. Üye kayıt formu yönetici yetkisi vermez.' : registering ? 'Hesap oluşturmak ücretsizdir. Üyelik planını daha sonra seçebilirsin.' : 'Hesabın yok mu? Kayıt ol sekmesinden ücretsiz hesap oluşturabilirsin.';
  for (const id of ['name-field', 'repeat-field', 'password-hint']) $(`#${id}`).hidden = !registering;
  form.elements.namedItem('name').required = registering;
  form.elements.namedItem('repeatPassword').required = registering;
  form.elements.namedItem('password').minLength = registering ? 10 : 1;
  form.elements.namedItem('password').autocomplete = registering ? 'new-password' : 'current-password';
  document.querySelectorAll('[data-mode]').forEach(link => {
    if (link.dataset.mode === mode) link.setAttribute('aria-current', 'page');
    if (params.has('next')) {
      const target = new URL(link.href);
      target.searchParams.set('next', safeReturn(params.get('next')));
      link.href = target.pathname + target.search;
    }
  });
  if (params.get('changed') === '1') message('Parolan güncellendi. Yeni parolanla giriş yapabilirsin.');
  const { user } = await getSession();
  if (user) {
    const banner = $('#session-banner');
    banner.hidden = false;
    banner.innerHTML = `<strong>${esc(user.name)}</strong> hesabıyla giriş yaptın.<br><a class="button secondary small" href="${user.role === 'admin' ? '/admin.html' : '/member.html'}">Panelime git</a><button type="button" class="button secondary small" data-logout>Çıkış yap</button>`;
  }
  bindForm('#auth-form', async data => {
    if (registering && data.password !== data.repeatPassword) throw new Error('Parolalar eşleşmiyor. Lütfen tekrar kontrol et.');
    const result = await request(registering ? '/api/auth/register' : '/api/auth/login', {
      method: 'POST', body: registering ? { name: data.name, email: data.email, password: data.password } : { email: data.email, password: data.password, portal: mode === 'admin' ? 'admin' : 'member' }
    });
    location.assign(result.user.role === 'admin' ? '/admin.html' : safeReturn(params.get('next')));
  });
}

function stats(items) {
  return items.map(([label, value]) => `<div class="stat-card"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('');
}

function renderMemberBookings() {
  const filter = $('#booking-filter').value;
  const bookings = overview.bookings.filter(item => filter === 'all' || item.status === filter);
  $('#booking-list').innerHTML = bookings.length ? bookings.map(item => `<article class="request-card"><div class="request-top"><div><h3>${esc(item.itemTitle)}</h3><span class="muted">${esc(kindLabels[item.kind])}</span></div>${badge(item.status)}</div><p class="request-meta">${esc(date(item.preferredDate))} · Başvuru: ${esc(date(item.createdAt))}</p>${item.note ? `<p class="request-note">${esc(item.note)}</p>` : ''}${['pending', 'approved'].includes(item.status) ? `<button type="button" class="button secondary small" data-cancel-booking="${item.id}">Başvuruyu iptal et</button>` : ''}</article>`).join('') : empty(filter === 'all' ? 'Henüz başvurun yok. Yeni başvuru alanından bir eğitim veya seans seç.' : 'Bu durumda bir başvuru bulunamadı.');
}

function renderMembership() {
  const membership = overview.membership;
  const open = membership && ['pending', 'active'].includes(membership.status);
  $('#membership-status').innerHTML = membership ? `<p><strong>${esc(membership.planTitle)}</strong> ${badge(membership.status)}</p>` : '<p class="muted">Henüz bir üyelik planın yok.</p>';
  const selected = new URLSearchParams(location.search).get('plan');
  $('#plan-list').innerHTML = catalog.plans.map(plan => `<article class="plan-card${selected === plan.id ? ' selected' : ''}"><h3>${esc(plan.title)}</h3><p>${esc(plan.description)}</p><strong class="price">${money(plan.price)} <small>/ ay</small></strong><ul>${plan.details.map(detail => `<li>${esc(detail)}</li>`).join('')}</ul>${open ? `<span class="muted">${membership.planId === plan.id ? 'Seçili planın' : 'Mevcut başvurun sonuçlandıktan sonra seçim yapabilirsin.'}</span>` : `<button type="button" class="button primary" data-plan="${esc(plan.id)}">${selected === plan.id ? 'Seçtiğin plana başvur' : 'Üyelik başvurusu yap'}</button>`}</article>`).join('');
}

async function refreshMember() {
  overview = await request('/api/member/overview');
  $('#greeting').textContent = `Merhaba, ${overview.user.name}`;
  $('#member-stats').innerHTML = stats([
    ['Üyelik durumu', overview.membership ? statusLabels[overview.membership.status] : 'Plan seçilmedi'],
    ['Bekleyen başvuru', overview.bookings.filter(item => item.status === 'pending').length],
    ['Onaylanan başvuru', overview.bookings.filter(item => item.status === 'approved').length]
  ]);
  renderMemberBookings();
  renderMembership();
}

function updateBookingItems(selectedId) {
  const kind = $('#booking-kind').value;
  const collection = catalog[{ trainer: 'trainers', course: 'courses', workshop: 'workshops' }[kind]];
  $('#booking-item').innerHTML = collection.map(item => `<option value="${esc(item.id)}">${esc(item.title)}</option>`).join('');
  if (collection.some(item => item.id === selectedId)) $('#booking-item').value = selectedId;
  $('#date-field').hidden = kind !== 'trainer';
  $('#booking-date').required = kind === 'trainer';
  if (kind !== 'trainer') $('#booking-date').value = '';
  updateBookingDescription();
}

function updateBookingDescription() {
  const kind = $('#booking-kind').value;
  const collection = catalog[{ trainer: 'trainers', course: 'courses', workshop: 'workshops' }[kind]];
  const item = collection.find(item => item.id === $('#booking-item').value);
  $('#booking-description').textContent = item ? `${item.description}${kind === 'trainer' ? ` Seans: ${money(item.price)} / saat. Başvuru sırasında ödeme alınmaz.` : ''}` : '';
}

async function initMember() {
  const session = await getSession();
  if (!session.user) return location.replace(`/kilit.html?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`);
  if (session.user.role === 'admin') return location.replace('/admin.html');
  catalog = await request('/api/catalog');
  await refreshMember();
  $('#member-content').hidden = false;
  const profile = $('#profile-form');
  for (const key of ['name', 'email', 'phone']) profile.elements.namedItem(key).value = overview.user[key] || '';
  const params = new URLSearchParams(location.search);
  if (['trainer', 'course', 'workshop'].includes(params.get('kind'))) $('#booking-kind').value = params.get('kind');
  updateBookingItems(params.get('item'));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  $('#booking-date').min = today;
  const lastDay = new Date(`${today}T12:00:00Z`);
  lastDay.setUTCFullYear(lastDay.getUTCFullYear() + 1);
  $('#booking-date').max = lastDay.toISOString().slice(0, 10);
  $('#booking-kind').addEventListener('change', () => updateBookingItems());
  $('#booking-item').addEventListener('change', updateBookingDescription);
  $('#booking-filter').addEventListener('change', renderMemberBookings);
  bindForm('#booking-form', async (data, form) => {
    await request('/api/member/bookings', { method: 'POST', body: data });
    form.elements.namedItem('note').value = '';
    $('#booking-filter').value = 'all';
    await refreshMember();
    message('Başvurun kaydedildi. Yönetici onayını Başvurularım bölümünden takip edebilirsin.');
  });
  bindForm('#profile-form', async data => {
    const { user } = await request('/api/member/profile', { method: 'PATCH', body: { name: data.name, phone: data.phone } });
    setSession({ ...session, user });
    await refreshMember();
    message('Profil bilgilerin kaydedildi.');
  });
  $('#booking-list').addEventListener('click', event => {
    const button = event.target.closest('[data-cancel-booking]');
    if (!button || !confirm('Bu başvuruyu iptal etmek istiyor musun?')) return;
    busy(button, async () => {
      await request(`/api/member/bookings/${button.dataset.cancelBooking}`, { method: 'PATCH', body: { status: 'cancelled' } });
      await refreshMember(); message('Başvurun iptal edildi.');
    });
  });
  $('#plan-list').addEventListener('click', event => {
    const button = event.target.closest('[data-plan]');
    if (!button) return;
    busy(button, async () => {
      await request('/api/member/membership', { method: 'POST', body: { planId: button.dataset.plan } });
      await refreshMember(); message('Üyelik başvurun alındı. Ödeme alınmadı; yönetici onayı bekleniyor.');
    });
  });
  if (params.has('kind')) $('#booking').scrollIntoView({ block: 'start' });
  else if (params.has('plan')) $('#membership').scrollIntoView({ block: 'start' });
  else if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

const table = (headings, rows) => `<table class="account-table"><thead><tr>${headings.map(heading => `<th scope="col">${esc(heading)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
function adminButtons(type, item) {
  const approving = type === 'memberships' ? 'active' : 'approved';
  const button = (status, label, primary = false) => `<button type="button" class="button ${primary ? 'primary' : 'secondary'} small" data-admin-action="${type}" data-record="${item.id}" data-status="${status}">${label}</button>`;
  if (item.status === 'pending') return `<div class="table-actions">${button(approving, 'Onayla', true)}${button('rejected', 'Reddet')}</div>`;
  if (item.status === approving) return button('cancelled', 'İptal et');
  return '<span class="muted">Sonuçlandı</span>';
}

function renderAdminUsers() {
  const query = $('#member-search').value.toLocaleLowerCase('tr-TR').trim();
  const users = adminData.users.filter(user => `${user.name} ${user.email}`.toLocaleLowerCase('tr-TR').includes(query));
  $('#admin-users').innerHTML = users.length ? table(['Üye', 'Telefon', 'Hesap durumu', 'İşlem'], users.map(user => `<tr><td><strong>${esc(user.name)}</strong><small>${esc(user.email)}</small><small>Kayıt: ${esc(date(user.createdAt))}</small></td><td>${esc(user.phone || 'Eklenmedi')}</td><td>${badge(user.isActive ? 'active' : 'inactive')}</td><td><button type="button" class="button secondary small" data-admin-user="${user.id}" data-active="${!user.isActive}">${user.isActive ? 'Hesabı askıya al' : 'Hesabı etkinleştir'}</button></td></tr>`)) : empty('Bu aramaya uygun üye bulunamadı.');
}

function renderAdminBookings() {
  const filter = $('#admin-booking-filter').value;
  const bookings = adminData.bookings.filter(item => filter === 'all' || item.status === filter);
  $('#admin-bookings').innerHTML = bookings.length ? table(['Üye', 'Başvuru', 'Tarih / not', 'Durum', 'İşlem'], bookings.map(item => `<tr><td>${esc(item.name)}<small>${esc(item.email)}</small></td><td><strong>${esc(item.itemTitle)}</strong><small>${esc(kindLabels[item.kind])}</small></td><td>${esc(date(item.preferredDate))}${item.note ? `<small class="request-note">${esc(item.note)}</small>` : ''}</td><td>${badge(item.status)}</td><td>${adminButtons('bookings', item)}</td></tr>`)) : empty('Bu durumda bir ders veya seans başvurusu yok.');
}

async function refreshAdmin() {
  adminData = await request('/api/admin/overview');
  $('#admin-stats').innerHTML = stats([
    ['Kayıtlı üye', adminData.users.length],
    ['Bekleyen başvuru', [...adminData.bookings, ...adminData.memberships].filter(item => item.status === 'pending').length],
    ['Yeni mesaj', adminData.messages.filter(item => item.status === 'new').length]
  ]);
  renderAdminUsers(); renderAdminBookings();
  $('#admin-memberships').innerHTML = adminData.memberships.length ? table(['Üye', 'Plan', 'Başvuru tarihi', 'Durum', 'İşlem'], adminData.memberships.map(item => `<tr><td><strong>${esc(item.name)}</strong><small>${esc(item.email)}</small></td><td>${esc(item.planTitle)}</td><td>${esc(date(item.createdAt))}</td><td>${badge(item.status)}</td><td>${adminButtons('memberships', item)}</td></tr>`)) : empty('Henüz üyelik başvurusu yok.');
  $('#admin-messages').innerHTML = adminData.messages.length ? adminData.messages.map(item => `<details class="message-card"><summary><strong>${esc(item.subject)}</strong> · ${esc(item.name)} ${badge(item.status)}</summary><div class="message-body"><p class="muted">${esc(item.email)} · ${esc(date(item.createdAt))}</p><p>${esc(item.message)}</p><button type="button" class="button secondary small" data-admin-action="messages" data-record="${item.id}" data-status="${item.status === 'new' ? 'read' : 'new'}">${item.status === 'new' ? 'Okundu olarak işaretle' : 'Yeni olarak işaretle'}</button></div></details>`).join('') : empty('Henüz iletişim mesajı yok.');
}

async function initAdmin() {
  const { user } = await getSession();
  if (!user) return location.replace('/kilit.html?mode=admin');
  if (user.role !== 'admin') {
    message('Bu sayfa yalnızca yöneticiler içindir. Üye paneline Hesabım bağlantısından ulaşabilirsin.', true);
    return;
  }
  await refreshAdmin();
  const settings = await request('/api/settings');
  for (const [key, value] of Object.entries(settings)) {
    const input = $('#settings-form').elements.namedItem(key);
    if (input) input.value = value;
  }
  $('#admin-content').hidden = false;
  document.querySelectorAll('[data-admin-tab]').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('[data-admin-tab]').forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
    document.querySelectorAll('[data-admin-section]').forEach(section => { section.hidden = section.dataset.adminSection !== button.dataset.adminTab; });
  }));
  $('#member-search').addEventListener('input', renderAdminUsers);
  $('#admin-booking-filter').addEventListener('change', renderAdminBookings);
  $('#admin-content').addEventListener('click', event => {
    const button = event.target.closest('[data-admin-action], [data-admin-user]');
    if (!button) return;
    if (button.dataset.adminUser && button.dataset.active === 'false' && !confirm('Bu üyenin girişini kapatıp açık oturumlarını sonlandırmak istiyor musun?')) return;
    if (button.dataset.status === 'cancelled' && !confirm('Bu onaylı kaydı iptal etmek istiyor musun?')) return;
    busy(button, async () => {
      if (button.dataset.adminUser) await request(`/api/admin/users/${button.dataset.adminUser}`, { method: 'PATCH', body: { isActive: button.dataset.active === 'true' } });
      else await request(`/api/admin/${button.dataset.adminAction}/${button.dataset.record}`, { method: 'PATCH', body: { status: button.dataset.status } });
      await refreshAdmin(); message('Değişiklik kaydedildi.');
    });
  });
  bindForm('#settings-form', async data => { await request('/api/admin/settings', { method: 'PATCH', body: data }); message('Salon bilgileri kaydedildi. İletişim sayfası güncel bilgileri gösterecek.'); });
}

document.addEventListener('click', event => {
  const logoutButton = event.target.closest('[data-logout]');
  if (logoutButton) busy(logoutButton, logout);
  const toggle = event.target.closest('[data-password-target]');
  if (toggle) {
    const field = document.getElementById(toggle.dataset.passwordTarget);
    const visible = field.type === 'password';
    field.type = visible ? 'text' : 'password';
    toggle.textContent = visible ? 'Gizle' : 'Göster';
    toggle.setAttribute('aria-pressed', String(visible));
    toggle.setAttribute('aria-label', visible ? 'Parolayı gizle' : 'Parolayı göster');
  }
});

bindForm('#password-form', async data => {
  if (data.newPassword !== data.repeatPassword) throw new Error('Yeni parolalar eşleşmiyor.');
  await request('/api/auth/password', { method: 'POST', body: { currentPassword: data.currentPassword, newPassword: data.newPassword } });
  location.assign(`/kilit.html?changed=1${document.body.dataset.page === 'admin' ? '&mode=admin' : ''}`);
});

const init = { login: initLogin, member: initMember, admin: initAdmin }[document.body.dataset.page];
if (init) init().catch(error => message(error.message, true));

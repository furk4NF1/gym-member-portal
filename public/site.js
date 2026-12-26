import { getSession, escapeHtml } from './api.js';

const routes = [
  ['home.html', 'Ana sayfa'], ['Services.html', 'Kafeterya'], ['Education.html', 'Eğitimler'],
  ['Antrenör.html', 'Antrenörler'], ['iletişim.html', 'İletişim'],
];

const brand = '<span class="brand-symbol" aria-hidden="true">G</span><span>GYM<span class="brand-sub">SENİN HİKÂYEN</span></span>';
const currentPage = decodeURIComponent(location.pathname).split('/').pop() || 'home.html';

async function renderHeader() {
  const mount = document.querySelector('[data-site-header]');
  if (!mount) return;
  mount.classList.add('site-header');
  mount.innerHTML = `<a class="skip-link" href="#main">İçeriğe geç</a><div class="container header-inner"><a class="brand" href="/home.html" aria-label="GYM ana sayfa">${brand}</a><button class="menu-toggle" type="button" aria-expanded="false" aria-controls="site-navigation">Menü</button><nav class="site-nav" id="site-navigation" aria-label="Ana menü">${routes.map(([href, label]) => `<a href="/${href}" ${currentPage === href ? 'aria-current="page"' : ''}>${label}</a>`).join('')}<a class="mobile-admin-link" href="/kilit.html?mode=admin">Yönetici</a></nav><div class="header-actions"><a class="button small" data-account-link href="/kilit.html">Üye girişi</a></div></div>`;
  const toggle = mount.querySelector('.menu-toggle');
  const nav = mount.querySelector('.site-nav');
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('is-open', open);
  });
  mount.addEventListener('keydown', event => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      toggle.setAttribute('aria-expanded', 'false');
      nav.classList.remove('is-open');
      toggle.focus();
    }
  });
  try {
    const { user } = await getSession();
    if (user) {
      const accountLink = mount.querySelector('[data-account-link]');
      accountLink.href = user.role === 'admin' ? '/admin.html' : '/member.html';
      accountLink.textContent = user.role === 'admin' ? 'Yönetim paneli' : 'Hesabım';
      const adminLink = mount.querySelector('.mobile-admin-link');
      if (user.role === 'admin') adminLink.href = '/admin.html';
    }
  } catch { /* Public navigation remains usable while the session service is unavailable. */ }
}

function renderFooter() {
  const mount = document.querySelector('[data-site-footer]');
  if (!mount) return;
  mount.classList.add('site-footer');
  mount.innerHTML = `<div class="container"><div class="footer-top"><div class="footer-brand"><a class="brand" href="/home.html">${brand}</a><p>Hareket et. Güçlen. Kendine zaman ayır.<br>Senin hikâyen burada başlıyor.</p></div><nav class="footer-links" aria-label="Alt menü"><a href="/Education.html">Eğitimler</a><a href="/Antrenör.html">Antrenörler</a><a href="/iletişim.html">Bize ulaş</a><a href="/kilit.html?mode=admin">Yönetici girişi</a></nav></div><div class="footer-bottom"><p>© ${new Date().getFullYear()} GYM · Spor salonu web projesi</p><p>Bir sonraki adımın için buradayız.</p></div></div>`;
}

export function showMessage(element, message, isError = false) {
  if (!element) return;
  element.textContent = message;
  element.hidden = false;
  element.className = `notice ${isError ? 'error' : 'success'}`;
  element.setAttribute('role', isError ? 'alert' : 'status');
}

export function openDialog({ title, body }) {
  const previousFocus = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.className = 'site-dialog';
  const titleId = `dialog-title-${Date.now()}`;
  dialog.setAttribute('aria-labelledby', titleId);
  dialog.innerHTML = `<div class="dialog-header"><h2 id="${titleId}">${escapeHtml(title)}</h2><button type="button" class="dialog-close" aria-label="Pencereyi kapat">×</button></div><div class="dialog-body"></div>`;
  const content = dialog.querySelector('.dialog-body');
  if (body instanceof Node) content.append(body);
  else content.innerHTML = body;
  dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => { dialog.remove(); previousFocus?.focus(); }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

renderHeader();
renderFooter();

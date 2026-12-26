let session;
let pendingSession;
export function setSession(value) { session = value; pendingSession = null; }
export async function getSession() {
  if (session) return session;
  if (!pendingSession) {
    pendingSession = fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error('Oturum bilgisi alınamadı. Lütfen yeniden deneyin.');
        session = await response.json();
        return session;
      }).finally(() => { pendingSession = null; });
  }
  return pendingSession;
}
export async function request(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && method !== 'HEAD') {
    const current = await getSession();
    if (current.csrfToken) headers['X-CSRF-Token'] = current.csrfToken;
  }
  let response;
  try {
    response = await fetch(path, { method, headers, credentials: 'same-origin', cache: 'no-store', body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new Error('Sunucuya ulaşılamadı. Bağlantıyı kontrol edip tekrar deneyin.'); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || 'İşlem tamamlanamadı. Lütfen yeniden deneyin.');
    error.status = response.status;
    if (response.status === 401 && path !== '/api/auth/login') setSession({ user: null, csrfToken: null });
    throw error;
  }
  if (path === '/api/auth/login' || path === '/api/auth/register') setSession(result);
  if (path === '/api/auth/logout' || path === '/api/auth/password') setSession({ user: null, csrfToken: null });
  return result;
}
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

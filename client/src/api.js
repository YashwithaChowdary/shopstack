// One place for every request to the server.
let token = null;
let onUnauthorized = () => {};

export function setToken(value) { token = value; }
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`/api${path}`, {
      method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Could not reach the server. Check that it is running.');
  }

  let data = null;
  try { data = await res.json(); } catch { /* empty or non-JSON reply */ }

  if (!res.ok) {
    // A 401 while holding a token means it expired or is invalid: log out.
    if (res.status === 401 && token) onUnauthorized();
    const error = new Error((data && data.error) || `Request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return data;
}

// Money is whole cents everywhere; this is the only place it becomes text.
const moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (cents) => moneyFormat.format(cents / 100);

// The server stores UTC as "YYYY-MM-DD HH:MM:SS".
export function formatDate(text) {
  const d = new Date(text.replace(' ', 'T') + 'Z');
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

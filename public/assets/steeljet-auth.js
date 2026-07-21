window.SteelJetAuth = {
  async login(username, password) {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return { authenticated: true, user: data.user || username };
  },
  async logout() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    return { authenticated: false, user: null };
  },
  async session() {
    const res = await fetch('/api/auth/session', { credentials: 'same-origin' });
    const data = await res.json().catch(() => ({ authenticated: false, user: null }));
    return data;
  },
};

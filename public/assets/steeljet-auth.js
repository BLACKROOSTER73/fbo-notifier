// public/assets/steeljet-auth.js
// Thin client for the Cloudflare Pages Functions auth endpoints.
// Exposed globally as window.SteelJetAuth to match the existing
// front-end code in index.html (login/logout/subscribe/refreshSession).

(function () {
  const listeners = new Set();
  let currentState = { authenticated: false, user: null };

  function notify() {
    listeners.forEach((fn) => fn(currentState));
  }

  async function login(username, password) {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(data.error || `Login failed (${res.status})`);
    }

    currentState = { authenticated: true, user: data.user };
    notify();
    return currentState;
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    currentState = { authenticated: false, user: null };
    notify();
    return currentState;
  }

  async function refreshSession() {
    try {
      const res = await fetch('/api/auth/session', { credentials: 'same-origin' });
      const data = await res.json();
      currentState = { authenticated: !!data.authenticated, user: data.user || null };
    } catch {
      currentState = { authenticated: false, user: null };
    }
    notify();
    return currentState;
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  window.SteelJetAuth = { login, logout, refreshSession, subscribe };
})();

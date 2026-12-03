(function () {
  const SCHEDULE_CACHE_ENABLED = true;
  const CACHE_PREFIX = 'schedula.schedules.v1:';
  const MAX_CACHE_AGE_MS = 24 * 60 * 60 * 1000;
  const DEFAULT_MAX_AGE_MS = 5 * 60 * 1000;
  const MAX_ENTRY_BYTES = 1.5 * 1024 * 1024;

  const memoryCache = new Map();
  const inflightMap = new Map();

  function getCurrentUserId() {
    try {
      const user = JSON.parse(localStorage.getItem('user') || 'null');
      if (user?.user_id || user?.id) return user.user_id || user.id;
    } catch {
      // Fall back to JWT payload
    }
    try {
      const token = localStorage.getItem('token') || '';
      const payloadSegment = token.split('.')[1];
      if (!payloadSegment) return null;
      const base64 = payloadSegment.replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(base64));
      return payload?.user_id || payload?.sub || null;
    } catch {
      return null;
    }
  }

  function getToken() {
    try {
      return localStorage.getItem('token') || '';
    } catch {
      return '';
    }
  }

  function makeKey(userId, view) {
    return `${CACHE_PREFIX}${userId}:${view}`;
  }

  function normalizeList(parsed) {
    return Array.isArray(parsed) ? parsed : (parsed?.schedules || []);
  }

  function readCache(userId, view) {
    if (!SCHEDULE_CACHE_ENABLED || !userId) return null;
    const key = makeKey(userId, view);
    let entry = memoryCache.get(key) || null;
    if (!entry) {
      try {
        const stored = localStorage.getItem(key);
        if (stored) entry = JSON.parse(stored);
      } catch {
        entry = null;
      }
    }
    if (!entry || typeof entry.raw !== 'string' || typeof entry.savedAt !== 'number') {
      return null;
    }
    if (Date.now() - entry.savedAt > MAX_CACHE_AGE_MS) {
      memoryCache.delete(key);
      try { localStorage.removeItem(key); } catch {}
      return null;
    }
    memoryCache.set(key, entry);
    return entry;
  }

  function writeCache(userId, view, raw) {
    if (!SCHEDULE_CACHE_ENABLED || !userId || typeof raw !== 'string') return;
    if (raw.length > MAX_ENTRY_BYTES) return;
    const key = makeKey(userId, view);
    const entry = { raw, savedAt: Date.now() };
    memoryCache.set(key, entry);
    try {
      localStorage.setItem(key, JSON.stringify(entry));
    } catch {
      // Ignore quota / private-mode storage errors
    }
  }

  async function fetchSchedules(view) {
    const apiBase = window.APP_CONFIG?.API_BASE || '/api';
    const token = getToken();
    const res = await window.fetch(`${apiBase}/schedules?view=${encodeURIComponent(view)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) {
      const error = new Error(`Failed to load schedules (${res.status})`);
      error.status = res.status;
      throw error;
    }
    return res.text();
  }

  async function load({ view = 'full', onCached, maxAgeMs = DEFAULT_MAX_AGE_MS } = {}) {
    const userId = getCurrentUserId();
    const cached = readCache(userId, view);
    let hadCache = false;

    if (cached) {
      try {
        const cachedList = normalizeList(JSON.parse(cached.raw));
        hadCache = true;
        if (typeof onCached === 'function') {
          onCached(cachedList);
        }
        if (maxAgeMs > 0 && Date.now() - cached.savedAt < maxAgeMs) {
          return { list: cachedList, changed: false, hadCache: true, stale: false };
        }
      } catch {
        hadCache = false;
      }
    }

    const inflightKey = `${userId || 'anon'}:${view}`;
    let promise = inflightMap.get(inflightKey);
    if (!promise) {
      promise = (async () => {
        try {
          const raw = await fetchSchedules(view);
          const list = normalizeList(JSON.parse(raw));
          const changed = !cached || raw !== cached.raw;
          writeCache(userId, view, raw);
          return { list, changed, hadCache, stale: false };
        } catch (error) {
          if (hadCache && cached) {
            return {
              list: normalizeList(JSON.parse(cached.raw)),
              changed: false,
              hadCache: true,
              stale: true,
              error
            };
          }
          throw error;
        }
      })().finally(() => {
        inflightMap.delete(inflightKey);
      });
      inflightMap.set(inflightKey, promise);
    }
    return promise;
  }

  function invalidate() {
    const userId = getCurrentUserId();
    if (!userId) return;
    const prefix = `${CACHE_PREFIX}${userId}:`;
    for (const key of Array.from(memoryCache.keys())) {
      if (key.startsWith(prefix)) memoryCache.delete(key);
    }
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith(prefix)) localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage errors
    }
  }

  function clear() {
    memoryCache.clear();
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith(CACHE_PREFIX)) localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage errors
    }
  }

  window.APP_SCHEDULES = { load, invalidate, clear };
})();

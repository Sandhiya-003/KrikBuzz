import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiFetch, setUnauthorizedHandler } from './api.js';

const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';

const AuthContext = createContext(null);

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // ignore storage errors
  }
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => readStorage(TOKEN_KEY));
  const [user, setUser] = useState(() => {
    const raw = readStorage(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  });
  const [checking, setChecking] = useState(() => Boolean(readStorage(TOKEN_KEY)));
  const [sessionMessage, setSessionMessage] = useState('');

  const clearAuth = useCallback((msg = '') => {
    writeStorage(TOKEN_KEY, null);
    writeStorage(USER_KEY, null);
    setToken(null);
    setUser(null);
    setSessionMessage(msg);
  }, []);

  const saveAuth = useCallback((nextToken, nextUser) => {
    writeStorage(TOKEN_KEY, nextToken);
    writeStorage(USER_KEY, JSON.stringify(nextUser));
    setToken(nextToken);
    setUser(nextUser);
    setSessionMessage('');
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearAuth('Your session expired. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, [clearAuth]);

  useEffect(() => {
    if (!token) {
      setChecking(false);
      return;
    }
    let cancelled = false;
    apiFetch('/api/auth/me')
      .then((data) => {
        if (!cancelled && data.user) {
          saveAuth(token, data.user);
        }
      })
      .catch((err) => {
        if (!cancelled && err.status === 401) {
          clearAuth();
        }
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, saveAuth, clearAuth]);

  const login = useCallback(async (email, password) => {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    saveAuth(data.token, data.user);
    return data.user;
  }, [saveAuth]);

  const signup = useCallback(async (email, password, name) => {
    const data = await apiFetch('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    });
    saveAuth(data.token, data.user);
    return data.user;
  }, [saveAuth]);

  const logout = useCallback(() => {
    clearAuth();
  }, [clearAuth]);

  return (
    <AuthContext.Provider value={{ user, token, checking, sessionMessage, login, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

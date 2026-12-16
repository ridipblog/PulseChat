import { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest, getToken } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }

    apiRequest('/auth/me')
      .then((data) => setUser(data?.user ?? null))
      .catch(() => {
        try {
          localStorage.removeItem('pulsechat_token');
        } catch {}
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  function loginSuccess(token, userData) {
    try {
      localStorage.setItem('pulsechat_token', token);
    } catch {}
    setUser(userData ?? null);
  }

  function logout() {
    try {
      localStorage.removeItem('pulsechat_token');
    } catch {}
    setUser(null);
  }

  function updateUser(partial) {
    setUser((prev) => (prev ? { ...prev, ...partial } : prev));
  }

  return (
    <AuthContext.Provider value={{ user, loading, loginSuccess, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

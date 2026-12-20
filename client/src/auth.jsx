import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getToken, setToken } from './api.js';
import { setDeviceOwner } from './offline.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!getToken());
  const navigate = useNavigate();

  const refresh = useCallback(async () => {
    if (!getToken()) { setUser(null); setLoading(false); return; }
    try { setUser(await api.get('/me')); } catch { setToken(null); setUser(null); }
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
    // Session expired / rejected by the server: forget the page, so the next person starts at the home page.
    const onLogout = () => { setUser(null); navigate('/', { replace: true }); };
    window.addEventListener('nexus:logout', onLogout);
    return () => window.removeEventListener('nexus:logout', onLogout);
  }, [refresh, navigate]);

  const login = async (email, password, to = '/') => {
    const { token, user: u } = await api.post('/auth/login', { email, password });
    setToken(token);
    const fullUser = u?.authority ? u : await api.get('/me').catch(() => u);
    navigate(to, { replace: true });   // the user's home page, or the page a demo step opens
    setUser(fullUser);
    return fullUser;
  };
  const logout = () => {
    setToken(null);
    setUser(null);
    navigate('/', { replace: true });   // don't leave the previous user's page in the address bar
  };
  const has = (...roles) => !!user?.roles?.some((r) => roles.includes(r));
  setDeviceOwner(user?.user_id);   // offline storage belongs to the person logged in (set before pages read it)

  return <AuthContext.Provider value={{ user, loading, login, logout, has, refresh }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

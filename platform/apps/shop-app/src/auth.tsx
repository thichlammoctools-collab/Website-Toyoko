import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setAuthToken, type Account } from './api';

interface AuthCtx { account: Account | null; ready: boolean; signIn: (token: string, a: Account) => void; signOut: () => void }
const Ctx = createContext<AuthCtx | null>(null);
const KEY = 'toyoko.token.v1';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    (async () => {
      const t = await AsyncStorage.getItem(KEY);
      if (t) { setAuthToken(t); try { setAccount(await api.me()); } catch { setAuthToken(null); await AsyncStorage.removeItem(KEY); } }
      setReady(true);
    })();
  }, []);
  const value = useMemo<AuthCtx>(() => ({
    account, ready,
    signIn: (token, a) => { setAuthToken(token); setAccount(a); void AsyncStorage.setItem(KEY, token); },
    signOut: () => { void api.logout().catch(() => undefined); setAuthToken(null); setAccount(null); void AsyncStorage.removeItem(KEY); },
  }), [account, ready]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useAuth = () => { const c = useContext(Ctx); if (!c) throw new Error('AuthProvider missing'); return c; };

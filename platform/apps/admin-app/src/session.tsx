import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setToken, type StaffInfo } from './api';

interface Ctx { staff: StaffInfo | null; ready: boolean; signIn: (token: string, s: StaffInfo) => void; signOut: () => void; can: (perm: string) => boolean }
const C = createContext<Ctx | null>(null);
const KEY = 'toyoko.staff.token.v1';

export function SessionProvider({ children }: { children: ReactNode }) {
  const [staff, setStaff] = useState<StaffInfo | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    (async () => {
      const t = await AsyncStorage.getItem(KEY);
      if (t) { setToken(t); try { setStaff(await api.me()); } catch { setToken(null); await AsyncStorage.removeItem(KEY); } }
      setReady(true);
    })();
  }, []);
  const value = useMemo<Ctx>(() => ({
    staff, ready,
    signIn: (t, s) => { setToken(t); setStaff(s); void AsyncStorage.setItem(KEY, t); },
    signOut: () => { void api.logout().catch(() => undefined); setToken(null); setStaff(null); void AsyncStorage.removeItem(KEY); },
    can: (p) => !!staff && (staff.permissions.includes('*') || staff.permissions.includes(p)),
  }), [staff, ready]);
  return <C.Provider value={value}>{children}</C.Provider>;
}
export const useSession = () => { const c = useContext(C); if (!c) throw new Error('SessionProvider missing'); return c; };

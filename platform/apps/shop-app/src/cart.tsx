import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export interface CartItem { variantId: string; name: string; unitPrice: number; quantity: number }
interface CartCtx { items: CartItem[]; count: number; add: (i: Omit<CartItem, 'quantity'>, q?: number) => void; setQty: (id: string, q: number) => void; clear: () => void }
const Ctx = createContext<CartCtx | null>(null);
const KEY = 'toyoko.cart.v1';

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => { try { const a = v ? JSON.parse(v) : []; if (Array.isArray(a)) setItems(a); } catch { /* giỏ hỏng thì bỏ */ } }).finally(() => setReady(true));
  }, []);
  useEffect(() => { if (ready) void AsyncStorage.setItem(KEY, JSON.stringify(items)); }, [items, ready]);
  const value = useMemo<CartCtx>(() => ({
    items,
    count: items.reduce((n, i) => n + i.quantity, 0),
    add: (i, q = 1) => setItems((cur) => cur.some((c) => c.variantId === i.variantId)
      ? cur.map((c) => (c.variantId === i.variantId ? { ...c, quantity: Math.min(999, c.quantity + q) } : c))
      : [...cur, { ...i, quantity: q }]),
    setQty: (id, q) => setItems((cur) => (q <= 0 ? cur.filter((c) => c.variantId !== id) : cur.map((c) => (c.variantId === id ? { ...c, quantity: Math.min(999, q) } : c)))),
    clear: () => setItems([]),
  }), [items]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useCart = () => { const c = useContext(Ctx); if (!c) throw new Error('CartProvider missing'); return c; };

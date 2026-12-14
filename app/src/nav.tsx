import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { BackHandler } from 'react-native';

/** One screen per step of the flow, as the PRD orders them. */
export type Route =
  | { name: 'scan' }
  | { name: 'who'; barcode: string | null; query: string | null }
  | { name: 'share'; rwaId: string; itemId: string }
  | { name: 'buy'; rwaId: string; itemId: string; mint: string; symbol: string }
  | { name: 'receipt'; signature: string; itemId: string; rwaId: string; mint: string; symbol: string; owner: string; usd: number }
  | { name: 'aisle' }
  | { name: 'wallet-check' };

interface Nav {
  route: Route;
  depth: number;
  push: (route: Route) => void;
  replace: (route: Route) => void;
  back: () => void;
  reset: (route: Route) => void;
}

const NavContext = createContext<Nav | null>(null);

export function NavProvider({ initial, children }: { initial: Route; children: ReactNode }) {
  const [stack, setStack] = useState<Route[]>([initial]);

  const push = useCallback((route: Route) => setStack((s) => [...s, route]), []);
  const replace = useCallback((route: Route) => setStack((s) => [...s.slice(0, -1), route]), []);
  const back = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)), []);
  const reset = useCallback((route: Route) => setStack([route]), []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length <= 1) return false;
      back();
      return true;
    });
    return () => sub.remove();
  }, [stack.length, back]);

  const value = useMemo<Nav>(
    () => ({ route: stack[stack.length - 1]!, depth: stack.length, push, replace, back, reset }),
    [stack, push, replace, back, reset],
  );
  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

export function useNav(): Nav {
  const nav = useContext(NavContext);
  if (!nav) throw new Error('useNav outside NavProvider');
  return nav;
}

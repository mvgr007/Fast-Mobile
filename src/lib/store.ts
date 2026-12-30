import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { LineItem } from "./salao-tipos";

export type { LineItem, Table, TableStatus, Ticket } from "./salao-tipos";
export { contaItens, contaTotal, lineTotal, tableItems, tableTotal } from "./salao-tipos";

/**
 * Estado que pertence só a este aparelho: garçom logado, carrinhos ainda não
 * enviados e a mesa do tablet de autoatendimento. Mesas e pedidos lançados
 * ficam no servidor (ver src/lib/salao.ts).
 */

/** Preferências deste aparelho. A conexão com o FAST fica no servidor (data/config.json). */
export type Config = { kioskTable: number | null };

type State = {
  waiter: string | null;
  config: Config;
  setConfig: (c: Partial<Config>) => void;
  carts: Record<number, LineItem[]>;
  login: (name: string) => void;
  logout: () => void;
  addToCart: (tableId: number, item: Omit<LineItem, "uid">) => void;
  changeQty: (tableId: number, uid: string, delta: number) => void;
  removeItem: (tableId: number, uid: string) => void;
  clearCart: (tableId: number) => void;
};

const uid = () => Math.random().toString(36).slice(2, 10);

export const useStore = create<State>()(
  persist(
    (set) => ({
      waiter: null,
      config: { kioskTable: null },
      setConfig: (c) => set((s) => ({ config: { ...s.config, ...c } })),
      carts: {},
      login: (name) => set({ waiter: name }),
      logout: () => set({ waiter: null }),
      addToCart: (tableId, item) =>
        set((s) => ({ carts: { ...s.carts, [tableId]: [...(s.carts[tableId] ?? []), { ...item, uid: uid() }] } })),
      changeQty: (tableId, id, d) =>
        set((s) => ({
          carts: {
            ...s.carts,
            [tableId]: (s.carts[tableId] ?? []).map((i) => (i.uid === id ? { ...i, qty: i.qty + d } : i)).filter((i) => i.qty > 0),
          },
        })),
      removeItem: (tableId, id) =>
        set((s) => ({
          carts: { ...s.carts, [tableId]: (s.carts[tableId] ?? []).filter((i) => i.uid !== id) },
        })),
      clearCart: (tableId) => set((s) => ({ carts: { ...s.carts, [tableId]: [] } })),
    }),
    {
      name: "fast-mobile-demo",
      skipHydration: true,
      // Guarda só o que é do aparelho; mesas e pedidos antigos (de antes do servidor) são descartados.
      partialize: (s) => ({ waiter: s.waiter, config: s.config, carts: s.carts }),
      merge: (salvo, atual) => {
        const s = (salvo ?? {}) as Partial<State>;
        return {
          ...atual,
          waiter: s.waiter ?? null,
          carts: s.carts ?? {},
          config: { kioskTable: s.config?.kioskTable ?? null },
        };
      },
    },
  ),
);

import type { Sector } from "./mock";

/** Tipos do salão compartilhados entre o servidor e as telas. */

export type TableStatus = "livre" | "ocupada" | "conta";
export type Table = { id: number; status: TableStatus; openedAt?: number | undefined; waiter?: string | undefined };
export type LineItem = { uid: string; productId: string; name: string; qty: number; unit: number; addons: string[]; notes: string };
export type Ticket = {
  id: string;
  tableId: number;
  sector: Sector;
  items: LineItem[];
  /** "entregue": o garçom levou à mesa; some do monitor da cozinha, mas continua na conta. */
  status: "novo" | "preparando" | "pronto" | "entregue";
  createdAt: number;
  waiter: string;
  deliveredAt?: number | undefined;
  deliveredBy?: string | undefined;
};

/** Pedido de atenção feito pelo tablet da mesa: chamar o garçom ou pedir a conta. */
export type MotivoChamado = "atendimento" | "conta";
export type Chamado = { id: string; tableId: number; motivo: MotivoChamado; createdAt: number };

/** Estado do salão visto por todos os aparelhos. `versao` sobe a cada alteração. */
export type Salao = { versao: number; tables: Table[]; tickets: Ticket[]; chamados: Chamado[] };

export const lineTotal = (i: LineItem) => i.qty * i.unit;
export const tableItems = (tickets: Ticket[], tableId: number) => tickets.filter((t) => t.tableId === tableId).flatMap((t) => t.items);
export const tableTotal = (tickets: Ticket[], tableId: number) => tableItems(tickets, tableId).reduce((a, i) => a + lineTotal(i), 0);

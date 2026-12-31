import type { Sector } from "./mock";

/** Tipos do salão compartilhados entre o servidor e as telas. */

/** "bloqueada": modo FAST, conta com status que não aceita lançamentos (Reservado, Bloqueado...). */
export type TableStatus = "livre" | "ocupada" | "conta" | "bloqueada";
export type Table = {
  id: number;
  status: TableStatus;
  openedAt?: number | undefined;
  waiter?: string | undefined;
  /** Modo FAST: a conta está "Em Uso" no FAST (pode ter sido aberta no caixa, sem garçom do app). */
  emUsoNoFast?: boolean | undefined;
  /** Modo FAST: o D15_STATUS como o FAST escreve ("Disponível", "Em Uso", "Reservado"...). É o que o mapa mostra. */
  situacaoFast?: string | undefined;
};
/** Status de conta do FAST (D15_STATUS), na ordem em que o mapa lista os filtros. */
export const STATUS_FAST = ["Disponível", "Em Uso", "Reservado", "Bloqueado", "Vinculado", "Aguardando Fechamento", "Inativo"] as const;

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
  /** Modo FAST com gravação ligada: número do orçamento (D46_CODIGO) em que o pedido entrou. */
  orcamento?: number | undefined;
};

/** Pedido de atenção feito pelo tablet da mesa: chamar o garçom ou pedir a conta. */
export type MotivoChamado = "atendimento" | "conta";
export type Chamado = { id: string; tableId: number; motivo: MotivoChamado; createdAt: number };

/**
 * Serviço cadastrado no FAST (couvert, couvert artístico, taxa de rolha...).
 * Não passa pela cozinha: entra direto na conta da mesa. No FAST, vai para D48_LANCTO_ORCAMENTO_OUTROS.
 */
export type Servico = {
  id: string;
  name: string;
  price: number;
  desc?: string | undefined;
  /** Quantidade sugerida ao abrir (D38_QTDE_PADRAO no FAST). */
  qtdPadrao?: number | undefined;
};
export type LancamentoServico = {
  id: string;
  tableId: number;
  servicoId: string;
  name: string;
  qty: number;
  unit: number;
  createdAt: number;
  waiter: string;
};

/** Estado do salão visto por todos os aparelhos. `versao` sobe a cada alteração. */
export type Salao = { versao: number; tables: Table[]; tickets: Ticket[]; chamados: Chamado[]; servicos: LancamentoServico[] };

export const lineTotal = (i: LineItem) => i.qty * i.unit;
export const tableItems = (tickets: Ticket[], tableId: number) => tickets.filter((t) => t.tableId === tableId).flatMap((t) => t.items);
export const tableTotal = (tickets: Ticket[], tableId: number) => tableItems(tickets, tableId).reduce((a, i) => a + lineTotal(i), 0);

/** Serviço lançado, no mesmo formato de um item, para listar na conta e na pré-conta. */
export const servicoComoItem = (s: LancamentoServico): LineItem =>
  ({ uid: s.id, productId: `servico:${s.servicoId}`, name: s.name, qty: s.qty, unit: s.unit, addons: [], notes: "" });

/** Tudo o que a mesa consumiu: produtos e serviços. */
export const contaItens = (s: Pick<Salao, "tickets" | "servicos">, tableId: number) => [
  ...tableItems(s.tickets, tableId),
  ...s.servicos.filter((x) => x.tableId === tableId).map(servicoComoItem),
];
export const contaTotal = (s: Pick<Salao, "tickets" | "servicos">, tableId: number) =>
  contaItens(s, tableId).reduce((a, i) => a + lineTotal(i), 0);

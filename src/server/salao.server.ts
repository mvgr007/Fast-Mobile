import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { products } from "@/lib/mock";
import type { Chamado, LancamentoServico, LineItem, MotivoChamado, Salao, Table, TableStatus, Ticket } from "@/lib/salao-tipos";

import { pastaDados } from "./config.server";
import { obterCardapio } from "./produtos.server";
import { listarServicos } from "./servicos.server";

/**
 * Estado do salão (mesas e pedidos de produção) guardado no servidor, para que
 * garçons, cozinha e tablets de autoatendimento vejam a mesma coisa.
 * Fica em memória e é gravado em data/salao.json a cada alteração.
 * Na integração com o FAST, estas operações passam a ler e gravar no banco dele.
 */

const TOTAL_MESAS = 20;
/** Pedidos já recebidos, para ignorar reenvios do mesmo pedido (rede instável). */
const MAX_PEDIDOS_LEMBRADOS = 500;

type Persistido = Salao & { pedidosRecebidos: string[] };

const uid = () => randomUUID().slice(0, 8);

function item(productId: string, qty: number): LineItem {
  const p = products.find((x) => x.id === productId)!;
  return { uid: uid(), productId, name: p.name, qty, unit: p.price, addons: [], notes: "" };
}

/** Mesas e pedidos de exemplo do modo demonstração. */
export function salaoDemonstracao(agora = Date.now()): Persistido {
  const tables: Table[] = Array.from({ length: TOTAL_MESAS }, (_, i) => ({ id: i + 1, status: "livre" as TableStatus }));
  tables[2] = { id: 3, status: "ocupada", openedAt: agora - 35 * 60000, waiter: "Carlos" };
  tables[6] = { id: 7, status: "conta", openedAt: agora - 80 * 60000, waiter: "Juliana" };
  tables[11] = { id: 12, status: "ocupada", openedAt: agora - 12 * 60000, waiter: "Rafael" };
  const t = (tableId: number, sector: Ticket["sector"], items: LineItem[], status: Ticket["status"], minutos: number, waiter: string): Ticket =>
    ({ id: uid(), tableId, sector, items, status, createdAt: agora - minutos * 60000, waiter });
  return {
    versao: 1,
    tables,
    tickets: [
      t(3, "cozinha", [item("p3", 2), item("p4", 1)], "preparando", 20, "Carlos"),
      t(3, "bar", [item("p12", 2)], "pronto", 30, "Carlos"),
      t(7, "cozinha", [item("p9", 1), item("p15", 2)], "entregue", 70, "Juliana"),
      t(7, "bar", [item("p13", 3), item("p14", 1)], "entregue", 75, "Juliana"),
      t(12, "cozinha", [item("p5", 1)], "novo", 4, "Rafael"),
      t(12, "bar", [item("p10", 3)], "novo", 4, "Rafael"),
    ],
    chamados: [],
    servicos: [],
    pedidosRecebidos: [],
  };
}

function arquivo() {
  return path.join(pastaDados(), "salao.json");
}

let estado: Persistido | undefined;
let carregando: Promise<Persistido> | undefined;
let gravacao: Promise<void> = Promise.resolve();

async function carregar(): Promise<Persistido> {
  if (estado) return estado;
  carregando ??= (async () => {
    try {
      estado = JSON.parse(await readFile(arquivo(), "utf8")) as Persistido;
      estado.pedidosRecebidos ??= [];
      estado.chamados ??= [];
      estado.servicos ??= [];
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code !== "ENOENT") throw erro;
      estado = salaoDemonstracao();
      await gravar(estado);
    }
    return estado;
  })().finally(() => { carregando = undefined; });
  return carregando;
}

/** Grava em fila, uma de cada vez, sempre a versão mais recente. */
function gravar(s: Persistido) {
  gravacao = gravacao.then(async () => {
    await mkdir(pastaDados(), { recursive: true });
    const temporario = `${arquivo()}.tmp`;
    await writeFile(temporario, JSON.stringify(s), "utf8");
    await rename(temporario, arquivo());
  });
  return gravacao;
}

function publico(s: Persistido): Salao {
  return { versao: s.versao, tables: s.tables, tickets: s.tickets, chamados: s.chamados, servicos: s.servicos };
}

async function alterar(mudar: (s: Persistido) => void): Promise<Salao> {
  const s = await carregar();
  mudar(s);
  s.versao += 1;
  await gravar(s);
  return publico(s);
}

export class ErroSalao extends Error {}

function mesa(s: Persistido, tableId: number) {
  const m = s.tables.find((t) => t.id === tableId);
  if (!m) throw new ErroSalao(`Mesa ${tableId} não existe.`);
  return m;
}

export async function obterSalao(): Promise<Salao> {
  return publico(await carregar());
}

export type NovoItem = Omit<LineItem, "uid">;

/**
 * Lança um pedido na mesa, separado em um ticket de produção por setor.
 * `pedidoId` vem do aparelho: se o mesmo pedido chegar de novo, é ignorado.
 */
export async function enviarPedido(pedidoId: string, tableId: number, waiter: string, itens: NovoItem[]): Promise<Salao> {
  if (itens.length === 0) throw new ErroSalao("O pedido não tem itens.");
  const s = await carregar();
  if (s.pedidosRecebidos.includes(pedidoId)) return publico(s);
  mesa(s, tableId);
  // Nome, preço, adicionais e setor vêm do cardápio do servidor (FAST), nunca do aparelho.
  const { produtos } = await obterCardapio();
  const conferidos = itens.map((i) => {
    const p = produtos.find((x) => x.id === i.productId);
    if (!p) throw new ErroSalao(`Produto ${i.name} não está mais no cardápio.`);
    const adicionais = (p.addons ?? []).filter((a) => i.addons.includes(a.name));
    const unit = p.price + adicionais.reduce((t, a) => t + a.price, 0);
    return { item: { ...i, name: p.name, unit, addons: adicionais.map((a) => a.name) }, setor: p.sector };
  });
  return alterar((s) => {
    const m = mesa(s, tableId);
    const porSetor = new Map<Ticket["sector"], LineItem[]>();
    for (const { item, setor } of conferidos) {
      porSetor.set(setor, [...(porSetor.get(setor) ?? []), { ...item, uid: uid() }]);
    }
    const agora = Date.now();
    for (const [sector, items] of porSetor) {
      s.tickets.push({ id: uid(), tableId, sector, items, status: "novo", createdAt: agora, waiter });
    }
    m.status = "ocupada";
    m.openedAt ??= agora;
    m.waiter ??= waiter;
    s.pedidosRecebidos = [...s.pedidosRecebidos, pedidoId].slice(-MAX_PEDIDOS_LEMBRADOS);
  });
}

/**
 * Lança um serviço (couvert, couvert artístico...) na conta da mesa. Não vai para a cozinha.
 * Nome e preço vêm do cadastro no servidor, nunca do aparelho.
 * `lancamentoId` vem do aparelho: se o mesmo lançamento chegar de novo, é ignorado.
 */
export async function lancarServico(lancamentoId: string, tableId: number, waiter: string, servicoId: string, qty: number): Promise<Salao> {
  const s = await carregar();
  if (s.pedidosRecebidos.includes(lancamentoId)) return publico(s);
  mesa(s, tableId);
  const servico = (await listarServicos()).find((x) => x.id === servicoId);
  if (!servico) throw new ErroSalao("Este serviço não está mais cadastrado.");
  return alterar((s) => {
    const m = mesa(s, tableId);
    const agora = Date.now();
    const lancamento: LancamentoServico = { id: uid(), tableId, servicoId, name: servico.name, qty, unit: servico.price, createdAt: agora, waiter };
    s.servicos.push(lancamento);
    if (m.status === "livre") m.status = "ocupada";
    m.openedAt ??= agora;
    m.waiter ??= waiter;
    s.pedidosRecebidos = [...s.pedidosRecebidos, lancamentoId].slice(-MAX_PEDIDOS_LEMBRADOS);
  });
}

/** Andamento na cozinha: novo → preparando → pronto. A entrega é do garçom (marcarEntregue). */
export async function atualizarTicket(ticketId: string, status: Exclude<Ticket["status"], "entregue">): Promise<Salao> {
  return alterar((s) => {
    const t = s.tickets.find((x) => x.id === ticketId);
    if (!t) throw new ErroSalao("Pedido não encontrado. Ele pode ter sido finalizado em outro aparelho.");
    if (t.status === "entregue") throw new ErroSalao("Este pedido já foi entregue na mesa.");
    t.status = status;
  });
}

/**
 * Garçom levou o pedido pronto à mesa: sai do monitor da cozinha e continua na conta.
 * Dois garçons tocando "Entregue" no mesmo pedido não é erro.
 */
export async function marcarEntregue(ticketId: string, garcom: string): Promise<Salao> {
  const s = await carregar();
  const t = s.tickets.find((x) => x.id === ticketId);
  if (!t) throw new ErroSalao("Pedido não encontrado. Ele pode ter sido finalizado em outro aparelho.");
  if (t.status === "entregue") return publico(s);
  if (t.status !== "pronto") throw new ErroSalao("Este pedido ainda não está pronto na cozinha.");
  return alterar((s) => {
    const x = s.tickets.find((y) => y.id === ticketId)!;
    x.status = "entregue";
    x.deliveredAt = Date.now();
    x.deliveredBy = garcom;
  });
}

export async function pedirConta(tableId: number): Promise<Salao> {
  return alterar((s) => {
    mesa(s, tableId).status = "conta";
  });
}

export async function fecharMesa(tableId: number): Promise<Salao> {
  return alterar((s) => {
    mesa(s, tableId);
    s.tickets = s.tickets.filter((t) => t.tableId !== tableId);
    s.chamados = s.chamados.filter((c) => c.tableId !== tableId);
    s.servicos = s.servicos.filter((x) => x.tableId !== tableId);
    s.tables = s.tables.map((t) => (t.id === tableId ? { id: t.id, status: "livre" } : t));
  });
}

/**
 * Tablet da mesa chama o garçom ou pede a conta. Se já houver um chamado aberto
 * com o mesmo motivo para a mesa, não cria outro (cliente tocando várias vezes).
 */
export async function chamarGarcom(tableId: number, motivo: MotivoChamado): Promise<Salao> {
  const s = await carregar();
  mesa(s, tableId);
  if (motivo === "conta" && !s.tickets.some((t) => t.tableId === tableId) && !s.servicos.some((x) => x.tableId === tableId)) {
    throw new ErroSalao("Ainda não há consumo nesta mesa.");
  }
  if (s.chamados.some((c) => c.tableId === tableId && c.motivo === motivo)) return publico(s);
  return alterar((s) => {
    const chamado: Chamado = { id: uid(), tableId, motivo, createdAt: Date.now() };
    s.chamados.push(chamado);
    if (motivo === "conta") mesa(s, tableId).status = "conta";
  });
}

/** Garçom confirma que atendeu. Atender duas vezes (dois garçons) não é erro. */
export async function atenderChamado(chamadoId: string): Promise<Salao> {
  const s = await carregar();
  if (!s.chamados.some((c) => c.id === chamadoId)) return publico(s);
  return alterar((s) => {
    s.chamados = s.chamados.filter((c) => c.id !== chamadoId);
  });
}

export async function reiniciarDemonstracao(): Promise<Salao> {
  const atual = await carregar();
  const novo = salaoDemonstracao();
  novo.versao = atual.versao + 1;
  estado = novo;
  await gravar(novo);
  return publico(novo);
}

/** Só para testes: esquece o estado em memória. */
export function descartarCache() {
  estado = undefined;
}

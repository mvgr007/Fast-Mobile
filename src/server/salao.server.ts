import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { products } from "@/lib/mock";
import type { Chamado, LancamentoServico, LineItem, MotivoChamado, Salao, Table, TableStatus, Ticket } from "@/lib/salao-tipos";

import { lerConfig, pastaDados, type ModoDados } from "./config.server";
import { contasDasLinhas, descartarContas, lerContasFast } from "./contas.server";
import { gravarOrcamento, marcarContaEmUso, VALORES_PROVISORIOS } from "./orcamento.server";
import { faltaDeEstoque, lerEstoqueFast, obterCardapio } from "./produtos.server";
import { listarServicos } from "./servicos.server";

/**
 * Estado do salão (mesas e pedidos de produção) guardado no servidor, para que
 * garçons, cozinha e tablets de autoatendimento vejam a mesma coisa.
 * Fica em memória e é gravado a cada alteração: data/salao.json na demonstração e
 * data/salao-fast.json no modo FAST, para os pedidos de exemplo não se misturarem com os reais.
 * No modo FAST, as mesas/comandas e se estão em uso vêm de D15_CONTAS; pedidos e chamados
 * ainda ficam aqui até a gravação do orçamento no FAST ser ligada.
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

function arquivo(modo: ModoDados) {
  return path.join(pastaDados(), modo === "fast" ? "salao-fast.json" : "salao.json");
}

/** Modo FAST começa sem mesas: elas chegam de D15_CONTAS na primeira leitura. */
function salaoVazio(): Persistido {
  return { versao: 1, tables: [], tickets: [], chamados: [], servicos: [], pedidosRecebidos: [] };
}

let estado: Persistido | undefined;
let modoEstado: ModoDados | undefined;
let carregando: Promise<Persistido> | undefined;
let gravacao: Promise<void> = Promise.resolve();

async function carregar(): Promise<Persistido> {
  const { modo } = await lerConfig();
  if (estado && modoEstado === modo) return estado;
  carregando ??= (async () => {
    let s: Persistido;
    try {
      s = JSON.parse(await readFile(arquivo(modo), "utf8")) as Persistido;
      s.pedidosRecebidos ??= [];
      s.chamados ??= [];
      s.servicos ??= [];
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code !== "ENOENT") throw erro;
      s = modo === "fast" ? salaoVazio() : salaoDemonstracao();
      await gravar(s, modo);
    }
    estado = s;
    modoEstado = modo;
    return s;
  })().finally(() => { carregando = undefined; });
  return carregando;
}

/** Grava em fila, uma de cada vez, sempre a versão mais recente. */
function gravar(s: Persistido, modo: ModoDados = modoEstado ?? "demo") {
  gravacao = gravacao.then(async () => {
    await mkdir(pastaDados(), { recursive: true });
    const destino = arquivo(modo);
    const temporario = `${destino}.tmp`;
    await writeFile(temporario, JSON.stringify(s), "utf8");
    await rename(temporario, destino);
  });
  return gravacao;
}

const temConsumo = (s: Persistido, id: number) => s.tickets.some((t) => t.tableId === id) || s.servicos.some((x) => x.tableId === id);

/**
 * Modo FAST: alinha as mesas com D15_CONTAS. O FAST manda em quais existem e quais estão
 * em uso; o FastMobile acrescenta o que só ele sabe (garçom, hora, pedido de conta).
 * Se o banco não responder, segue com a última lista conhecida.
 */
async function sincronizarComFast(s: Persistido): Promise<void> {
  let contas;
  try {
    contas = contasDasLinhas(await lerContasFast());
  } catch (erro) {
    if (s.tables.length === 0) throw new ErroSalao(erro instanceof Error ? erro.message : String(erro));
    console.error("[salão] usando a última lista de contas:", erro);
    return;
  }
  const ids = new Set(contas.map((c) => c.id));
  const mesas: Table[] = contas.map((c) => {
    const { situacaoFast: _anterior, ...local } = s.tables.find((t) => t.id === c.id) ?? ({ id: c.id } as Partial<Table>);
    const consumo = temConsumo(s, c.id);
    if (c.lancavel && !c.emUso && !consumo) return { id: c.id, status: "livre" };
    // Reservado, Bloqueado, Vinculado, Aguardando Fechamento, Inativo...: aparece, mas não aceita lançamentos.
    const status: TableStatus = !c.lancavel ? "bloqueada" : local.status === "conta" ? "conta" : "ocupada";
    // Aberta no caixa do FAST: hora e usuário vêm da abertura (D5); aberta pelo app, vale o que o app sabe.
    const openedAt = local.openedAt ?? c.abertaEm;
    const waiter = local.waiter ?? c.abertaPor;
    return {
      ...local, id: c.id, status, emUsoNoFast: c.emUso,
      ...(openedAt ? { openedAt } : {}), ...(waiter ? { waiter } : {}), ...(c.lancavel ? {} : { situacaoFast: c.situacao }),
    };
  });
  // Mesa que saiu do FAST mas ainda tem pedido aqui: não some até ser fechada.
  for (const t of s.tables) if (!ids.has(t.id) && temConsumo(s, t.id)) mesas.push(t);
  if (JSON.stringify(mesas) === JSON.stringify(s.tables)) return;
  s.tables = mesas;
  s.versao += 1;
  await gravar(s);
}

/** Estado atual; no modo FAST, já com as mesas alinhadas ao banco do FAST. */
async function estadoAtual(): Promise<Persistido> {
  const s = await carregar();
  if (modoEstado === "fast") await sincronizarComFast(s);
  return s;
}

function publico(s: Persistido): Salao {
  return { versao: s.versao, tables: s.tables, tickets: s.tickets, chamados: s.chamados, servicos: s.servicos };
}

async function alterar(mudar: (s: Persistido) => void): Promise<Salao> {
  const s = await estadoAtual();
  mudar(s);
  s.versao += 1;
  await gravar(s);
  return publico(s);
}

export class ErroSalao extends Error {}

function mesa(s: Persistido, tableId: number) {
  const m = s.tables.find((t) => t.id === tableId);
  if (!m) throw new ErroSalao(`O número ${tableId} não existe no cadastro.`);
  return m;
}

/** Mesa que aceita pedido e serviço: no modo FAST, só com D15_STATUS "Disponível" ou "Em Uso". */
function mesaParaLancar(s: Persistido, tableId: number) {
  const m = mesa(s, tableId);
  if (m.status === "bloqueada") {
    throw new ErroSalao(`O número ${tableId} está "${m.situacaoFast ?? "indisponível"}" no FAST. Pelo FAST Mobile, só é possível lançar quando está "Disponível" ou "Em Uso".`);
  }
  return m;
}

export async function obterSalao(): Promise<Salao> {
  return publico(await estadoAtual());
}

export type NovoItem = Omit<LineItem, "uid">;

/** Garçom com sessão no modo FAST: o D1_CODIGO vai para o orçamento. Autoatendimento não tem. */
export type GarcomFast = { codigo?: number | undefined; usuario: string };

/** Pedidos sendo gravados no FAST agora: um reenvio que chega no meio não grava duas vezes. */
const emGravacao = new Set<string>();

/** Texto da observação do item no orçamento: adicionais e observação do garçom. */
const obsDoItem = (i: NovoItem) => [i.addons.length ? `+ ${i.addons.join(", ")}` : "", i.notes.trim()].filter(Boolean).join(" · ");

/**
 * Lança um pedido na mesa, separado em um ticket de produção por setor.
 * `pedidoId` vem do aparelho: se o mesmo pedido chegar de novo, é ignorado.
 */
export async function enviarPedido(pedidoId: string, tableId: number, waiter: string, itens: NovoItem[], garcomFast?: GarcomFast): Promise<Salao> {
  if (itens.length === 0) throw new ErroSalao("O pedido não tem itens.");
  const s = await estadoAtual();
  if (s.pedidosRecebidos.includes(pedidoId)) return publico(s);
  mesaParaLancar(s, tableId);
  // Nome, preço, adicionais e setor vêm do cardápio do servidor (FAST), nunca do aparelho.
  const { produtos } = await obterCardapio();
  const conferidos = itens.map((i) => {
    const p = produtos.find((x) => x.id === i.productId);
    if (!p) throw new ErroSalao(`Produto ${i.name} não está mais no cardápio.`);
    const adicionais = (p.addons ?? []).filter((a) => i.addons.includes(a.name));
    const unit = p.price + adicionais.reduce((t, a) => t + a.price, 0);
    return { item: { ...i, name: p.name, unit, addons: adicionais.map((a) => a.name) }, setor: p.sector };
  });
  // D9_CONTROLAR_ESTOQUE = "S": não vende sem estoque. Os outros produtos vendem mesmo zerados.
  if (itens.some((i) => produtos.find((p) => p.id === i.productId)?.estoque !== undefined)) {
    const falta = faltaDeEstoque(itens, produtos, await lerEstoqueFast());
    if (falta) throw new ErroSalao(falta);
  }
  // Gravação no Orçamento do FAST (quando ligada): só depois de gravado o pedido conta como recebido.
  const { modo, orcamento: cfgOrcamento } = await lerConfig();
  let orcamento: number | undefined;
  if (modo === "fast" && cfgOrcamento.gravar) {
    if (cfgOrcamento.d66Codigo === null) throw new ErroSalao("A gravação no FAST está ligada sem o código da moeda (D66). Avise o responsável pelo sistema.");
    if (!garcomFast?.codigo) throw new ErroSalao("Pedido do autoatendimento ainda não pode ser enviado ao FAST. Chame o garçom.");
    if (emGravacao.has(pedidoId)) throw new ErroSalao("Este pedido ainda está sendo enviado ao FAST. Aguarde um instante.");
    emGravacao.add(pedidoId);
    try {
      orcamento = await gravarOrcamento(
        {
          comanda: tableId,
          garcomCodigo: garcomFast.codigo,
          garcomUsuario: garcomFast.usuario,
          quando: new Date(),
          itens: conferidos.map(({ item }) => ({ produtoId: item.productId, qtd: item.qty, unitario: item.unit, obs: obsDoItem(item) })),
        },
        { ...VALORES_PROVISORIOS, d66Codigo: cfgOrcamento.d66Codigo },
      );
    } catch (erro) {
      throw new ErroSalao(erro instanceof Error ? erro.message : String(erro));
    } finally {
      emGravacao.delete(pedidoId);
    }
    // Comanda "Disponível" que recebeu pedido passa a "Em Uso" no FAST; o mapa relê na hora.
    if (await marcarContaEmUso(tableId)) descartarContas();
  }
  return alterar((s) => {
    const m = mesaParaLancar(s, tableId);
    const porSetor = new Map<Ticket["sector"], LineItem[]>();
    for (const { item, setor } of conferidos) {
      porSetor.set(setor, [...(porSetor.get(setor) ?? []), { ...item, uid: uid() }]);
    }
    const agora = Date.now();
    for (const [sector, items] of porSetor) {
      s.tickets.push({ id: uid(), tableId, sector, items, status: "novo", createdAt: agora, waiter, ...(orcamento ? { orcamento } : {}) });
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
  const s = await estadoAtual();
  if (s.pedidosRecebidos.includes(lancamentoId)) return publico(s);
  mesaParaLancar(s, tableId);
  const servico = (await listarServicos()).find((x) => x.id === servicoId);
  if (!servico) throw new ErroSalao("Este serviço não está mais cadastrado.");
  return alterar((s) => {
    const m = mesaParaLancar(s, tableId);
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
  const s = await estadoAtual();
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
    const m = mesa(s, tableId);
    if (m.status !== "bloqueada") m.status = "conta";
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
  const s = await estadoAtual();
  mesa(s, tableId);
  if (motivo === "conta" && !s.tickets.some((t) => t.tableId === tableId) && !s.servicos.some((x) => x.tableId === tableId)) {
    throw new ErroSalao("Ainda não há consumo nesta mesa.");
  }
  if (s.chamados.some((c) => c.tableId === tableId && c.motivo === motivo)) return publico(s);
  return alterar((s) => {
    const chamado: Chamado = { id: uid(), tableId, motivo, createdAt: Date.now() };
    s.chamados.push(chamado);
    const m = mesa(s, tableId);
    if (motivo === "conta" && m.status !== "bloqueada") m.status = "conta";
  });
}

/** Garçom confirma que atendeu. Atender duas vezes (dois garçons) não é erro. */
export async function atenderChamado(chamadoId: string): Promise<Salao> {
  const s = await estadoAtual();
  if (!s.chamados.some((c) => c.id === chamadoId)) return publico(s);
  return alterar((s) => {
    s.chamados = s.chamados.filter((c) => c.id !== chamadoId);
  });
}

export async function reiniciarDemonstracao(): Promise<Salao> {
  const atual = await carregar();
  if (modoEstado !== "demo") throw new ErroSalao("Reiniciar só é permitido no modo demonstração.");
  const novo = salaoDemonstracao();
  novo.versao = atual.versao + 1;
  estado = novo;
  await gravar(novo);
  return publico(novo);
}

/** Só para testes: esquece o estado em memória. */
export function descartarCache() {
  estado = undefined;
  modoEstado = undefined;
}

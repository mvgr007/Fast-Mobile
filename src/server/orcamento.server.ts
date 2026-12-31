import sql from "mssql";

import { explicarErro, obterPool } from "./fast-db.server";

/**
 * Gravação do pedido no módulo Orçamento do FAST (D46_ORCAMENTO + D47_LANCTO_ORCAMENTO).
 * Cada envio vira um orçamento novo; o FAST importa o orçamento para a conta da comanda
 * (D46_CODIGO_WEB) e cuida do resto (estoque, impressão, fechamento).
 *
 * Regras da Insertsoft (30/12/2026):
 * - D46_CODIGO = CONTADORES 'D46_CODIGO' + 1, na mesma transação;
 * - D46_STATUS "Aberta", como o próprio FAST grava (com "DISPONÍVEL" o orçamento não aparecia no FAST);
 * - D46_USUARIO / D47_USUARIO = nome fantasia do garçom logado;
 * - D2_CODIGO = 0 (vendedor) por enquanto;
 * - D47_VALOR_UNITARIO = preço da ViewProdutos; D47_VALOR_VENDA = unitário × quantidade;
 * - D47_ID é automático (IDENTITY);
 * - D79_CODIGO = 1 (ABERTO em D79_STATUS).
 * - D66_CODIGO (moeda) = 1, até a Insertsoft dizer outro (configuração `orcamento.d66Codigo`);
 * - composição, lote e nº de série em branco; o FAST completa ao passar o orçamento para Contas;
 * - cotação 1 e custo do produto: com 0 o FAST dá "divisão por zero" ao abrir o orçamento.
 *   O custo vem da ViewProdutos quando a Insertsoft acrescentar a coluna (ver COLUNAS_CUSTO);
 * - prazo de garantia e percentuais (desconto, acréscimo, crédito) com 0, como o FAST grava.
 */

export class ErroOrcamento extends Error {}

export const STATUS_ORCAMENTO = "Aberta";
/** Rastreabilidade do orçamento em D79_STATUS: 1 = ABERTO (definido pelo usuário em 31/12/2026). */
export const D79_ORCAMENTO = 1;
export const VENDEDOR_PADRAO = 0;

/** Campos que o FAST completa ao levar o orçamento para Contas. D66 (moeda) vem da configuração. */
export type ValoresOrcamento = {
  d66Codigo: number;
  cotacaoMoeda: number;
  composicao: string;
  lote: string;
  nroSerie: string;
  valorCusto: number;
  percComissao: number;
};

export const VALORES_PROVISORIOS: Omit<ValoresOrcamento, "d66Codigo"> = {
  cotacaoMoeda: 1,
  composicao: "",
  lote: "",
  nroSerie: "",
  valorCusto: 0,
  percComissao: 0,
};

export type ItemPedidoFast = { produtoId: string; qtd: number; unitario: number; obs?: string | undefined };

/** Nomes possíveis das colunas de custo e comissão na ViewProdutos (a primeira que existir vale). */
export const COLUNAS_CUSTO = ["D9_VALOR_CUSTO", "ValorCusto", "VALOR_CUSTO", "Custo"] as const;
export const COLUNAS_COMISSAO = ["D9_PERC_COMIS", "PercComis", "PERC_COMIS", "Comissao"] as const;

/** Escolhe, entre as colunas da view, a primeira da lista de candidatas (sem diferenciar maiúsculas). */
export function escolherColuna(colunas: string[], candidatas: readonly string[]): string | null {
  const porNome = new Map(colunas.map((c) => [c.toUpperCase(), c]));
  for (const c of candidatas) {
    const achada = porNome.get(c.toUpperCase());
    if (achada) return achada;
  }
  return null;
}

type CustoProduto = { custo: number; comissao: number };
export type PedidoFast = { comanda: number; garcomCodigo: number; garcomUsuario: string; itens: ItemPedidoFast[]; quando: Date };

export type LinhaD47 = { produtoId: string; qtd: number; unitario: number; venda: number; obs: string | null; nroItem: number };

/** D46_USUARIO e D47_USUARIO são varchar(20). */
export const usuarioFast = (nome: string) => nome.trim().slice(0, 20);

/**
 * Linhas do D47. A chave do D47 (orçamento + produto + vendedor + composição + lote + série) não
 * aceita o mesmo produto duas vezes no orçamento: linhas repetidas viram uma, somando as
 * quantidades e juntando as observações.
 */
export function linhasD47(itens: ItemPedidoFast[]): LinhaD47[] {
  const porProduto = new Map<string, LinhaD47 & { obsLista: string[] }>();
  for (const i of itens) {
    const obs = i.obs?.trim();
    const atual = porProduto.get(i.produtoId);
    if (atual) {
      atual.qtd += i.qtd;
      if (obs) atual.obsLista.push(`${i.qtd}x ${obs}`);
      continue;
    }
    porProduto.set(i.produtoId, { produtoId: i.produtoId, qtd: i.qtd, unitario: i.unitario, venda: 0, obs: null, nroItem: porProduto.size + 1, obsLista: obs ? [`${i.qtd}x ${obs}`] : [] });
  }
  return [...porProduto.values()].map(({ obsLista, ...l }) => {
    // Uma linha só do produto: a observação vai como o garçom escreveu, sem "1x".
    const unica = obsLista.length === 1 && obsLista[0]!.startsWith(`${l.qtd}x `);
    const obs = unica ? obsLista[0]!.slice(`${l.qtd}x `.length) : obsLista.join("; ");
    return {
      ...l,
      // Centavos: evita 3 × 1,13 = 3,3899999...
      venda: Math.round(l.unitario * l.qtd * 100) / 100,
      obs: obs ? obs.slice(0, 2000) : null,
    };
  });
}

const SQL_CONTADOR = `
  UPDATE CONTADORES SET ID_VALOR = ID_VALOR + 1
  OUTPUT inserted.ID_VALOR
   WHERE ID_IDENTIFICADOR = 'D46_CODIGO'`;

const SQL_D46 = `
  INSERT INTO D46_ORCAMENTO (D46_CODIGO, D1_CODIGO, D46_DT_EMISSAO, D46_STATUS, D46_USUARIO, D46_CODIGO_WEB, D79_CODIGO)
  VALUES (@codigo, @d1, @quando, @status, @usuario, @comanda, @d79)`;

const SQL_D47 = `
  INSERT INTO D47_LANCTO_ORCAMENTO (D46_CODIGO, D9_CODIGO, D2_CODIGO, D47_COMPOSICAO_PRODUTO, D47_QTDE, D47_VALOR_UNITARIO,
    D47_VALOR_VENDA, D47_DT_LANCTO, D47_VALOR_CUSTO, D47_PERC_COMIS, D47_USUARIO, D47_NRO_SERIE, D47_OBS,
    D47_COTACAO_MOEDA, D47_LOTE, D66_CODIGO, D47_NRO_ITEM, D47_PRAZO_GARANTIA, D47_PERC_DESCONTO, D47_PERC_ACRESCIMO, D47_PERC_CREDITO)
  VALUES (@codigo, @produto, @d2, @composicao, @qtd, @unitario, @venda, @quando, @custo, @comis, @usuario, @serie, @obs,
    @cotacao, @lote, @d66, @item, 0, 0, 0, 0)`;

/** Custo e comissão de cada produto, da ViewProdutos, se a view tiver essas colunas. */
async function lerCustos(req: () => sql.Request, codigos: string[]): Promise<Map<string, CustoProduto>> {
  const colunas = (await req().query<{ COLUMN_NAME: string }>("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'ViewProdutos'")).recordset.map((c) => c.COLUMN_NAME);
  const custo = escolherColuna(colunas, COLUNAS_CUSTO);
  const comissao = escolherColuna(colunas, COLUNAS_COMISSAO);
  if (!custo && !comissao) return new Map();
  // Nomes de coluna vêm da lista fixa acima (conferidos no INFORMATION_SCHEMA); códigos vão como parâmetros.
  const r = req();
  codigos.forEach((c, i) => r.input(`p${i}`, sql.VarChar(16), c));
  const sqlCustos = `SELECT D9_CODIGO, ${custo ? `[${custo}]` : "0"} AS custo, ${comissao ? `[${comissao}]` : "0"} AS comissao
    FROM ViewProdutos WHERE D9_CODIGO IN (${codigos.map((_, i) => `@p${i}`).join(", ")})`;
  const linhas = (await r.query<{ D9_CODIGO: string; custo: number | null; comissao: number | null }>(sqlCustos)).recordset;
  return new Map(linhas.map((l) => [l.D9_CODIGO.trim(), { custo: l.custo ?? 0, comissao: l.comissao ?? 0 }]));
}

/** Como o FAST escreve o status da conta em uso (D15_STATUS). */
export const STATUS_CONTA_EM_USO = "Em Uso";

// Só troca se ainda estiver "Disponível" (sem diferenciar maiúsculas e acentos): não mexe em
// conta Reservada, Bloqueada etc., nem desfaz uma mudança feita no caixa ao mesmo tempo.
const SQL_CONTA_EM_USO = `
  UPDATE D15_CONTAS SET D15_STATUS = @emUso
   WHERE D15_CODIGO = @comanda AND D59_CODIGO = 1
     AND UPPER(LTRIM(RTRIM(D15_STATUS))) COLLATE Latin1_General_CI_AI = 'DISPONIVEL'`;

/**
 * Comanda que recebeu pedido passa de "Disponível" para "Em Uso" (pedido do usuário, 31/12/2026).
 * Depois do orçamento gravado e sem desfazê-lo: se o banco negar (o usuário do FastMobile ainda
 * não tem UPDATE em D15_CONTAS), o pedido continua valendo e só registra o aviso.
 * Devolve true se a comanda mudou de status.
 */
export async function marcarContaEmUso(comanda: number): Promise<boolean> {
  try {
    const pool = await obterPool();
    const r = await pool.request()
      .input("emUso", sql.VarChar(30), STATUS_CONTA_EM_USO)
      .input("comanda", sql.Int, comanda)
      .query(SQL_CONTA_EM_USO);
    return (r.rowsAffected[0] ?? 0) > 0;
  } catch (erro) {
    console.error(`[orçamento] não foi possível marcar a comanda ${comanda} como "${STATUS_CONTA_EM_USO}":`, explicarErro(erro));
    return false;
  }
}

/** Grava o pedido como um orçamento novo, tudo ou nada. Devolve o D46_CODIGO. */
export async function gravarOrcamento(p: PedidoFast, v: ValoresOrcamento): Promise<number> {
  if (p.itens.length === 0) throw new ErroOrcamento("O pedido não tem itens.");
  const pool = await obterPool().catch((erro: unknown) => {
    throw new ErroOrcamento(`Sem conexão com o banco do FAST. ${explicarErro(erro)}`);
  });
  const t = new sql.Transaction(pool);
  await t.begin();
  try {
    const contador = (await new sql.Request(t).query<{ ID_VALOR: number }>(SQL_CONTADOR)).recordset[0];
    if (!contador) throw new ErroOrcamento("O contador D46_CODIGO não existe na tabela CONTADORES do FAST.");
    const codigo = contador.ID_VALOR;
    const usuario = usuarioFast(p.garcomUsuario);
    const linhas = linhasD47(p.itens);
    const custos = await lerCustos(() => new sql.Request(t), linhas.map((l) => l.produtoId));
    await new sql.Request(t)
      .input("codigo", sql.Int, codigo)
      .input("d1", sql.Int, p.garcomCodigo)
      .input("quando", sql.DateTime, p.quando)
      .input("status", sql.VarChar(20), STATUS_ORCAMENTO)
      .input("usuario", sql.VarChar(20), usuario)
      .input("comanda", sql.BigInt, p.comanda)
      .input("d79", sql.Int, D79_ORCAMENTO)
      .query(SQL_D46);
    for (const l of linhas) {
      const c = custos.get(l.produtoId);
      await new sql.Request(t)
        .input("codigo", sql.Int, codigo)
        .input("produto", sql.VarChar(16), l.produtoId)
        .input("d2", sql.Int, VENDEDOR_PADRAO)
        .input("composicao", sql.VarChar(150), v.composicao)
        .input("qtd", sql.Float, l.qtd)
        .input("unitario", sql.Float, l.unitario)
        .input("venda", sql.Float, l.venda)
        .input("quando", sql.DateTime, p.quando)
        .input("custo", sql.Float, c?.custo ?? v.valorCusto)
        .input("comis", sql.Float, c?.comissao ?? v.percComissao)
        .input("usuario", sql.VarChar(20), usuario)
        .input("serie", sql.VarChar(30), v.nroSerie)
        .input("obs", sql.VarChar(2000), l.obs)
        .input("cotacao", sql.Float, v.cotacaoMoeda)
        .input("lote", sql.VarChar(20), v.lote)
        .input("d66", sql.Int, v.d66Codigo)
        .input("item", sql.Int, l.nroItem)
        .query(SQL_D47);
    }
    await t.commit();
    return codigo;
  } catch (erro) {
    await t.rollback().catch(() => {});
    if (erro instanceof ErroOrcamento) throw erro;
    throw new ErroOrcamento(`O FAST recusou o pedido. ${explicarErro(erro)}`);
  }
}

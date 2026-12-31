import sql from "mssql";

import { explicarErro, obterPool } from "./fast-db.server";

/**
 * Gravação do pedido no módulo Orçamento do FAST (D46_ORCAMENTO + D47_LANCTO_ORCAMENTO).
 * Cada envio vira um orçamento novo; o FAST importa o orçamento para a conta da comanda
 * (D46_CODIGO_WEB) e cuida do resto (estoque, impressão, fechamento).
 *
 * Regras da Insertsoft (30/12/2026):
 * - D46_CODIGO = CONTADORES 'D46_CODIGO' + 1, na mesma transação;
 * - D46_STATUS sempre "DISPONÍVEL";
 * - D46_USUARIO / D47_USUARIO = nome fantasia do garçom logado;
 * - D2_CODIGO = 0 (vendedor) por enquanto;
 * - D47_VALOR_UNITARIO = preço da ViewProdutos; D47_VALOR_VENDA = unitário × quantidade;
 * - D47_ID é automático (IDENTITY);
 * - D79_CODIGO = 1 (ABERTO em D79_STATUS).
 * - D66_CODIGO (moeda) = 1, até a Insertsoft dizer outro (configuração `orcamento.d66Codigo`);
 * - composição, lote, nº de série, custo, comissão e cotação vão em branco: o FAST preenche ao
 *   passar o orçamento para Contas. Os campos numéricos não aceitam nulo, então vão com 0.
 */

export class ErroOrcamento extends Error {}

export const STATUS_ORCAMENTO = "DISPONÍVEL";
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
  cotacaoMoeda: 0,
  composicao: "",
  lote: "",
  nroSerie: "",
  valorCusto: 0,
  percComissao: 0,
};

export type ItemPedidoFast = { produtoId: string; qtd: number; unitario: number; obs?: string | undefined };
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
    D47_COTACAO_MOEDA, D47_LOTE, D66_CODIGO, D47_NRO_ITEM)
  VALUES (@codigo, @produto, @d2, @composicao, @qtd, @unitario, @venda, @quando, @custo, @comis, @usuario, @serie, @obs,
    @cotacao, @lote, @d66, @item)`;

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
    await new sql.Request(t)
      .input("codigo", sql.Int, codigo)
      .input("d1", sql.Int, p.garcomCodigo)
      .input("quando", sql.DateTime, p.quando)
      .input("status", sql.VarChar(20), STATUS_ORCAMENTO)
      .input("usuario", sql.VarChar(20), usuario)
      .input("comanda", sql.BigInt, p.comanda)
      .input("d79", sql.Int, D79_ORCAMENTO)
      .query(SQL_D46);
    for (const l of linhasD47(p.itens)) {
      await new sql.Request(t)
        .input("codigo", sql.Int, codigo)
        .input("produto", sql.VarChar(16), l.produtoId)
        .input("d2", sql.Int, VENDEDOR_PADRAO)
        .input("composicao", sql.VarChar(150), v.composicao)
        .input("qtd", sql.Float, l.qtd)
        .input("unitario", sql.Float, l.unitario)
        .input("venda", sql.Float, l.venda)
        .input("quando", sql.DateTime, p.quando)
        .input("custo", sql.Float, v.valorCusto)
        .input("comis", sql.Float, v.percComissao)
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

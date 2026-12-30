import { categories as categoriasDemo, products as produtosDemo, type Product, type Sector } from "@/lib/mock";

import { lerConfig } from "./config.server";
import { explicarErro, obterPool } from "./fast-db.server";

/**
 * Cardápio. No modo demonstração usa os produtos de exemplo; no modo FAST lê a
 * ViewProdutos, montada pela Insertsoft para o FastMobile.
 */

export class ErroCardapio extends Error {}

export type Cardapio = { produtos: Product[]; categorias: string[] };

export type LinhaViewProdutos = {
  D9_CODIGO: string;
  D9_DESCRICAO: string;
  Qtde: number;
  ValorVenda: number | null;
  SubGrupo: string;
  Grupo: string;
  CaminhoImpressao: string;
};

// Só leitura, só as colunas usadas.
const SQL_PRODUTOS = `
  SELECT D9_CODIGO, D9_DESCRICAO, Qtde, ValorVenda, SubGrupo, Grupo, CaminhoImpressao
    FROM ViewProdutos
   ORDER BY SubGrupo, D9_DESCRICAO`;

/**
 * Bebidas vão para o bar; o resto para a cozinha. Provisório: o FAST define a produção
 * pelo CaminhoImpressao, e falta a Insertsoft dizer como mapear isso para os setores.
 */
function setorDoGrupo(grupo: string): Sector {
  return /BEBIDA/i.test(grupo) ? "bar" : "cozinha";
}

export function produtoDaLinha(l: LinhaViewProdutos): Product {
  return {
    id: l.D9_CODIGO.trim(),
    name: l.D9_DESCRICAO.trim(),
    price: l.ValorVenda ?? 0,
    // SubGrupo (CERVEJAS, REFEICAO...) é o que mais se parece com as categorias de um cardápio.
    category: l.SubGrupo.trim() || l.Grupo.trim() || "OUTROS",
    sector: setorDoGrupo(l.Grupo),
  };
}

export function montarCardapio(linhas: LinhaViewProdutos[]): Cardapio {
  const produtos = linhas.filter((l) => l.D9_CODIGO?.trim() && l.D9_DESCRICAO?.trim()).map(produtoDaLinha);
  const categorias = [...new Set(produtos.map((p) => p.category))];
  return { produtos, categorias };
}

// Garçons abrem o cardápio o tempo todo; o banco é consultado no máximo a cada 60 s.
const VALIDADE_MS = 60_000;
let cache: { ate: number; cardapio: Promise<Cardapio> } | undefined;

async function lerCardapioFast(): Promise<Cardapio> {
  try {
    const pool = await obterPool();
    return montarCardapio((await pool.request().query<LinhaViewProdutos>(SQL_PRODUTOS)).recordset);
  } catch (erro) {
    throw new ErroCardapio(`Não foi possível ler os produtos do FAST. ${explicarErro(erro)}`);
  }
}

export async function obterCardapio(agora = Date.now()): Promise<Cardapio> {
  const { modo } = await lerConfig();
  if (modo !== "fast") return { produtos: produtosDemo, categorias: categoriasDemo };
  if (!cache || cache.ate < agora) {
    const cardapio = lerCardapioFast();
    cache = { ate: agora + VALIDADE_MS, cardapio };
    // Falhou: não guarda o erro, para a próxima abertura tentar de novo.
    cardapio.catch(() => { if (cache?.cardapio === cardapio) cache = undefined; });
  }
  return cache.cardapio;
}

/** Esquece o cardápio guardado (troca de conexão ou de modo). */
export function descartarCardapio() {
  cache = undefined;
}

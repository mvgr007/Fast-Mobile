import { categories as categoriasDemo, products as produtosDemo, type Product, type Sector } from "@/lib/mock";

import { lerConfig } from "./config.server";
import { explicarErro, obterPool } from "./fast-db.server";
import { descartarFiguras, lerFigurasPrincipais } from "./figuras.server";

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
  /** "S": o FAST controla o estoque e não vende sem quantidade. Outro valor (N, nulo): vende mesmo zerado. */
  D9_CONTROLAR_ESTOQUE?: string | null;
  ValorVenda: number | null;
  /** Grupo de produtos do FAST em 4 níveis: MasterGrupo (mais alto), MasterSubGrupo, Grupo, SubGrupo (mais baixo). */
  MasterGrupo?: string | null;
  MasterSubGrupo?: string | null;
  SubGrupo: string;
  Grupo: string;
  CaminhoImpressao: string;
};

// Só leitura, só as colunas usadas.
const SQL_PRODUTOS = `
  SELECT D9_CODIGO, D9_DESCRICAO, Qtde, D9_CONTROLAR_ESTOQUE, ValorVenda, MasterGrupo, MasterSubGrupo, Grupo, SubGrupo, CaminhoImpressao
    FROM ViewProdutos
   ORDER BY SubGrupo, D9_DESCRICAO`;

// Estoque na hora do envio, sem o cache do cardápio: só os produtos com controle de estoque.
const SQL_ESTOQUE = `SELECT D9_CODIGO, Qtde FROM ViewProdutos WHERE D9_CONTROLAR_ESTOQUE = 'S'`;

export const controlaEstoque = (flag: string | null | undefined) => flag?.trim().toUpperCase() === "S";

const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();

/** Nível "Geral" (ou vazio) do grupo de produtos: não aparece no cardápio. */
export const nivelGeral = (nome: string | null | undefined) => !nome?.trim() || semAcento(nome) === "GERAL";

/** Níveis do grupo do produto, do mais alto ao mais baixo, sem os "Geral". Vazio = os 4 são "Geral". */
export function gruposDaLinha(l: Pick<LinhaViewProdutos, "MasterGrupo" | "MasterSubGrupo" | "Grupo" | "SubGrupo">): string[] {
  return [l.MasterGrupo, l.MasterSubGrupo, l.Grupo, l.SubGrupo].filter((n): n is string => !nivelGeral(n)).map((n) => n.trim());
}

/**
 * Bebidas vão para o bar; o resto para a cozinha. Provisório: o FAST define a produção
 * pela impressora do subgrupo (CaminhoImpressao); as praças por impressora ainda vão ser feitas.
 */
function setorDosGrupos(grupos: string[]): Sector {
  return grupos.some((g) => /BEBIDA/i.test(g)) ? "bar" : "cozinha";
}

export function produtoDaLinha(l: LinhaViewProdutos): Product {
  const grupos = gruposDaLinha(l);
  return {
    id: l.D9_CODIGO.trim(),
    name: l.D9_DESCRICAO.trim(),
    price: l.ValorVenda ?? 0,
    // Nível mais baixo que não é "Geral" (CERVEJAS, REFEICAO...): a categoria do autoatendimento.
    category: grupos.at(-1) ?? "OUTROS",
    grupos,
    sector: setorDosGrupos(grupos),
    ...(controlaEstoque(l.D9_CONTROLAR_ESTOQUE) ? { estoque: l.Qtde ?? 0 } : {}),
  };
}

/** Estoque atual (ViewProdutos.Qtde) dos produtos que o FAST controla, pelo código. */
export async function lerEstoqueFast(): Promise<Map<string, number>> {
  try {
    const pool = await obterPool();
    const linhas = (await pool.request().query<{ D9_CODIGO: string; Qtde: number | null }>(SQL_ESTOQUE)).recordset;
    return new Map(linhas.map((l) => [l.D9_CODIGO.trim(), l.Qtde ?? 0]));
  } catch (erro) {
    throw new ErroCardapio(`Não foi possível conferir o estoque no FAST. ${explicarErro(erro)}`);
  }
}

/**
 * Confere o pedido contra o estoque. Só produtos com controle de estoque; o mesmo produto em
 * várias linhas (adicionais ou observações diferentes) soma as quantidades. Devolve o aviso ou null.
 */
export function faltaDeEstoque(itens: { productId: string; qty: number }[], produtos: Product[], estoque: Map<string, number>): string | null {
  const pedido = new Map<string, number>();
  for (const i of itens) pedido.set(i.productId, (pedido.get(i.productId) ?? 0) + i.qty);
  for (const [id, qtd] of pedido) {
    const p = produtos.find((x) => x.id === id);
    if (!p || p.estoque === undefined) continue;
    // Produto que deixou de controlar estoque desde o cardápio: some do SQL_ESTOQUE e vende normalmente.
    if (!estoque.has(id)) continue;
    const disponivel = Math.max(0, estoque.get(id) ?? 0);
    if (disponivel <= 0) return `${p.name} está sem estoque no FAST.`;
    if (qtd > disponivel) return `Estoque insuficiente de ${p.name}: o pedido tem ${qtd} e o FAST tem ${disponivel}.`;
  }
  return null;
}

export function montarCardapio(linhas: LinhaViewProdutos[]): Cardapio {
  // Produto com os 4 níveis do grupo em "Geral" não aparece no FastMobile.
  const produtos = linhas
    .filter((l) => l.D9_CODIGO?.trim() && l.D9_DESCRICAO?.trim() && gruposDaLinha(l).length > 0)
    .map(produtoDaLinha);
  const categorias = [...new Set(produtos.map((p) => p.category))];
  return { produtos, categorias };
}

// Garçons abrem o cardápio o tempo todo; o banco é consultado no máximo a cada 60 s.
const VALIDADE_MS = 60_000;
let cache: { ate: number; cardapio: Promise<Cardapio> } | undefined;

async function lerCardapioFast(): Promise<Cardapio> {
  try {
    const pool = await obterPool();
    const cardapio = montarCardapio((await pool.request().query<LinhaViewProdutos>(SQL_PRODUTOS)).recordset);
    // Sem as figuras (D94), o cardápio continua funcionando, só sem fotos.
    try {
      const figuras = await lerFigurasPrincipais();
      cardapio.produtos = cardapio.produtos.map((p) => (figuras.has(p.id) ? { ...p, imageUrl: figuras.get(p.id)! } : p));
    } catch (erro) {
      console.error("[cardápio] sem as figuras dos produtos:", erro);
    }
    return cardapio;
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
  descartarFiguras();
}

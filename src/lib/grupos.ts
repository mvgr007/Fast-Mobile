import type { Product } from "./mock";

/**
 * Navegação pelo grupo de produtos do FAST (até 4 níveis): o garçom vê o nível mais alto,
 * toca num grupo e desce até os produtos. Os níveis "Geral" já vêm retirados pelo servidor.
 */

/** Níveis do produto, do mais alto ao mais baixo. Demonstração (sem grupos): só a categoria. */
export const gruposDo = (p: Product) => (p.grupos?.length ? p.grupos : [p.category]);

export type Subgrupo = { nome: string; qtd: number };
export type NivelCardapio = { caminho: string[]; subgrupos: Subgrupo[]; produtos: Product[] };

const comeca = (grupos: string[], caminho: string[]) => caminho.every((g, i) => grupos[i] === g);

/**
 * O que mostrar num ponto do caminho: os grupos do nível de baixo (com quantos produtos têm,
 * somando os níveis inferiores) e os produtos que estão exatamente nesse grupo.
 * Caminho que deixou de existir (cardápio mudou no FAST) volta até o último nível que existe.
 */
export function nivelDoCardapio(produtos: Product[], caminho: string[]): NivelCardapio {
  let atual = caminho;
  while (atual.length > 0 && !produtos.some((p) => comeca(gruposDo(p), atual))) atual = atual.slice(0, -1);
  const qtd = new Map<string, number>();
  const aqui: Product[] = [];
  for (const p of produtos) {
    const g = gruposDo(p);
    if (!comeca(g, atual)) continue;
    const proximo = g[atual.length];
    if (proximo === undefined) aqui.push(p);
    else qtd.set(proximo, (qtd.get(proximo) ?? 0) + 1);
  }
  return { caminho: atual, subgrupos: [...qtd].map(([nome, n]) => ({ nome, qtd: n })), produtos: aqui };
}

/** Grupo em maiúsculas do FAST ("NÃO ALCOÓLICAS") exibido como "Não Alcoólicas". */
export const nomeDoGrupo = (nome: string) =>
  nome.toLocaleLowerCase("pt-BR").replace(/(^|[\s/-])(\p{L})/gu, (_, sep: string, l: string) => sep + l.toLocaleUpperCase("pt-BR"));

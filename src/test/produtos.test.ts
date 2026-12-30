import { describe, expect, it } from "vitest";

import { faltaDeEstoque, montarCardapio } from "@/server/produtos.server";

const linha = (codigo: string, descricao: string, grupo: string, subGrupo: string, valor: number | null) =>
  ({ D9_CODIGO: codigo, D9_DESCRICAO: descricao, Qtde: 0, ValorVenda: valor, SubGrupo: subGrupo, Grupo: grupo, CaminhoImpressao: "LPT1" });

describe("cardápio da ViewProdutos", () => {
  it("usa o subgrupo como categoria, manda bebidas para o bar e mantém a ordem das categorias", () => {
    const c = montarCardapio([
      linha("1", "CERVEJA SKOL ", "BEBIDAS", "CERVEJAS", 1.13),
      linha("5", "ALMOCO POR QUILO", "ALIMENTOS", "REFEICAO", 17.55),
      linha("7891149010400", "CERVEJA BRAHMA", "BEBIDAS", "CERVEJAS", null),
    ]);
    expect(c.categorias).toEqual(["CERVEJAS", "REFEICAO"]);
    expect(c.produtos[0]).toEqual({ id: "1", name: "CERVEJA SKOL", price: 1.13, category: "CERVEJAS", sector: "bar" });
    expect(c.produtos[1]).toMatchObject({ sector: "cozinha", category: "REFEICAO" });
    expect(c.produtos[2]).toMatchObject({ id: "7891149010400", price: 0 });
  });

  it("ignora linhas sem código ou sem descrição", () => {
    expect(montarCardapio([linha(" ", "X", "G", "S", 1), linha("2", "  ", "G", "S", 1)]).produtos).toHaveLength(0);
  });

  it("guarda o estoque só dos produtos com D9_CONTROLAR_ESTOQUE = S", () => {
    const { produtos } = montarCardapio([
      { ...linha("1", "CERVEJA SKOL", "BEBIDAS", "CERVEJAS", 1.13), Qtde: 112, D9_CONTROLAR_ESTOQUE: "S" },
      { ...linha("5", "ALMOCO POR QUILO", "ALIMENTOS", "REFEICAO", 17.55), D9_CONTROLAR_ESTOQUE: "N" },
      { ...linha("6", "SORVETE POR QUILO", "ALIMENTOS", "SOBREMESA", 9), D9_CONTROLAR_ESTOQUE: null },
    ]);
    expect(produtos.map((p) => p.estoque)).toEqual([112, undefined, undefined]);
  });
});

describe("conferência de estoque no envio", () => {
  const produtos = [
    { id: "1", name: "CERVEJA SKOL", price: 1, category: "C", sector: "bar" as const, estoque: 3 },
    { id: "5", name: "ALMOCO POR QUILO", price: 1, category: "R", sector: "cozinha" as const },
  ];

  it("produto sem controle de estoque vende mesmo zerado", () => {
    expect(faltaDeEstoque([{ productId: "5", qty: 10 }], produtos, new Map([["1", 3]]))).toBeNull();
  });

  it("produto controlado: soma as linhas do mesmo produto e recusa acima do estoque", () => {
    const estoque = new Map([["1", 3]]);
    expect(faltaDeEstoque([{ productId: "1", qty: 2 }, { productId: "1", qty: 1 }], produtos, estoque)).toBeNull();
    expect(faltaDeEstoque([{ productId: "1", qty: 2 }, { productId: "1", qty: 2 }], produtos, estoque)).toMatch(/pedido tem 4 e o FAST tem 3/);
    expect(faltaDeEstoque([{ productId: "1", qty: 1 }], produtos, new Map([["1", 0]]))).toMatch(/sem estoque/);
  });
});

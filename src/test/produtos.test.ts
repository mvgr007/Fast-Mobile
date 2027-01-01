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
    expect(c.produtos[0]).toEqual({ id: "1", name: "CERVEJA SKOL", price: 1.13, category: "CERVEJAS", grupos: ["BEBIDAS", "CERVEJAS"], sector: "bar" });
    expect(c.produtos[1]).toMatchObject({ sector: "cozinha", category: "REFEICAO" });
    expect(c.produtos[2]).toMatchObject({ id: "7891149010400", price: 0 });
  });

  it("grupo de produtos em até 4 níveis, pulando os \"Geral\"; os 4 em \"Geral\" não aparecem", () => {
    const l = (codigo: string, m: string, ms: string, g: string, sg: string) =>
      ({ ...linha(codigo, `PRODUTO ${codigo}`, g, sg, 1), MasterGrupo: m, MasterSubGrupo: ms });
    const { produtos } = montarCardapio([
      l("1", "GERAL", "BEBIDAS", "ALCOÓLICAS", "CERVEJAS"),
      l("2", "GERAL", "GERAL", "ALIMENTOS", "LANCHES"),
      l("3", "Geral", "GERAL", "geral", " GERAL "),
      l("4", "RESTAURANTE", "GERAL", "PRATOS", "MASSAS"),
    ]);
    expect(produtos.map((p) => [p.id, p.grupos, p.category, p.sector])).toEqual([
      ["1", ["BEBIDAS", "ALCOÓLICAS", "CERVEJAS"], "CERVEJAS", "bar"],
      ["2", ["ALIMENTOS", "LANCHES"], "LANCHES", "cozinha"],
      ["4", ["RESTAURANTE", "PRATOS", "MASSAS"], "MASSAS", "cozinha"],
    ]);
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

describe("figuras dos produtos (D94)", () => {
  it("monta o endereço da figura principal, com versão, e usa o link quando não há imagem no banco", async () => {
    const { enderecosDasFiguras, tipoDaImagem } = await import("@/server/figuras.server");
    const data = new Date(2026, 11, 4, 16, 30);
    const enderecos = enderecosDasFiguras([
      { D9_CODIGO: "1 ", D94_CODIGO: 2, D94_DT_IMAGEM: data, bytes: 6915, D94_FIGURA_LINK: null },
      { D9_CODIGO: "9", D94_CODIGO: 7, D94_DT_IMAGEM: null, bytes: null, D94_FIGURA_LINK: "https://exemplo.com/x.jpg" },
      { D9_CODIGO: "8", D94_CODIGO: 8, D94_DT_IMAGEM: null, bytes: 0, D94_FIGURA_LINK: "C:\\fotos\\x.jpg" },
    ]);
    expect(enderecos.get("1")).toBe(`/figura/1?v=2-${data.getTime()}`);
    expect(enderecos.get("9")).toBe("https://exemplo.com/x.jpg");
    expect(enderecos.has("8")).toBe(false);
    expect(tipoDaImagem(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(tipoDaImagem(new Uint8Array([0x42, 0x4d, 0, 0]))).toBe("image/bmp");
    expect(tipoDaImagem(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});

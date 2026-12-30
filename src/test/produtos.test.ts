import { describe, expect, it } from "vitest";

import { montarCardapio } from "@/server/produtos.server";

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
});

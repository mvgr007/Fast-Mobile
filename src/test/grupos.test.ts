import { describe, expect, it } from "vitest";

import { nivelDoCardapio, nomeDoGrupo } from "@/lib/grupos";
import type { Product } from "@/lib/mock";

const p = (id: string, grupos: string[]): Product => ({ id, name: id, price: 1, category: grupos.at(-1) ?? "", sector: "bar", grupos });
const cardapio = [
  p("skol", ["BEBIDAS", "ALCOÓLICAS", "CERVEJAS"]),
  p("brahma", ["BEBIDAS", "ALCOÓLICAS", "CERVEJAS"]),
  p("coca", ["BEBIDAS", "NÃO ALCOÓLICAS", "REFRIGERANTES"]),
  p("whisky", ["BEBIDAS", "WHISKY"]),
  p("lanche", ["ALIMENTOS", "LANCHES"]),
];

describe("navegação pelo grupo de produtos", () => {
  it("começa pelo nível mais alto, com a quantidade de produtos de cada grupo", () => {
    expect(nivelDoCardapio(cardapio, [])).toEqual({
      caminho: [],
      subgrupos: [{ nome: "BEBIDAS", qtd: 4 }, { nome: "ALIMENTOS", qtd: 1 }],
      produtos: [],
    });
  });

  it("desce um nível por vez até os produtos", () => {
    expect(nivelDoCardapio(cardapio, ["BEBIDAS"]).subgrupos).toEqual([
      { nome: "ALCOÓLICAS", qtd: 2 },
      { nome: "NÃO ALCOÓLICAS", qtd: 1 },
      { nome: "WHISKY", qtd: 1 },
    ]);
    const cervejas = nivelDoCardapio(cardapio, ["BEBIDAS", "ALCOÓLICAS", "CERVEJAS"]);
    expect(cervejas.subgrupos).toEqual([]);
    expect(cervejas.produtos.map((x) => x.id)).toEqual(["skol", "brahma"]);
  });

  it("o grupo leva a primeira foto dos seus produtos", () => {
    const comFoto = [p("a", ["BEBIDAS", "CERVEJAS"]), { ...p("b", ["BEBIDAS", "CERVEJAS"]), imageUrl: "/figura/b" }];
    expect(nivelDoCardapio(comFoto, [])).toMatchObject({ subgrupos: [{ nome: "BEBIDAS", qtd: 2, foto: "/figura/b" }] });
  });

  it("grupo que saiu do cardápio volta ao último nível que existe", () => {
    expect(nivelDoCardapio(cardapio, ["BEBIDAS", "VINHOS"]).caminho).toEqual(["BEBIDAS"]);
  });

  it("mostra o nome do grupo sem tudo em maiúsculas", () => {
    expect(nomeDoGrupo("NÃO ALCOÓLICAS")).toBe("Não Alcoólicas");
  });
});

import { describe, expect, it } from "vitest";

import { COLUNAS_CUSTO, D79_ORCAMENTO, escolherColuna, linhasD47, STATUS_ORCAMENTO, usuarioFast } from "@/server/orcamento.server";

describe("linhas do orçamento (D47)", () => {
  it("valor de venda = unitário × quantidade, em centavos", () => {
    expect(linhasD47([{ produtoId: "2", qtd: 3, unitario: 1.13 }])).toEqual([{ produtoId: "2", qtd: 3, unitario: 1.13, venda: 3.39, obs: null, nroItem: 1 }]);
  });

  it("o mesmo produto duas vezes vira uma linha, somando quantidades e juntando observações", () => {
    const linhas = linhasD47([
      { produtoId: "5", qtd: 1, unitario: 17.55, obs: "sem cebola" },
      { produtoId: "2", qtd: 2, unitario: 1.13 },
      { produtoId: "5", qtd: 2, unitario: 17.55, obs: " bem passado " },
    ]);
    expect(linhas).toEqual([
      { produtoId: "5", qtd: 3, unitario: 17.55, venda: 52.65, obs: "1x sem cebola; 2x bem passado", nroItem: 1 },
      { produtoId: "2", qtd: 2, unitario: 1.13, venda: 2.26, obs: null, nroItem: 2 },
    ]);
  });

  it("observação de uma linha só vai sem o \"1x\"", () => {
    expect(linhasD47([{ produtoId: "1", qtd: 2, unitario: 1, obs: "gelada" }])[0]!.obs).toBe("gelada");
  });

  it("rastreabilidade do orçamento é sempre 1 (ABERTO)", () => {
    expect(D79_ORCAMENTO).toBe(1);
  });

  it("status \"Aberta\", como o FAST grava", () => {
    expect(STATUS_ORCAMENTO).toBe("Aberta");
  });

  it("usa a coluna de custo da ViewProdutos quando existir", () => {
    expect(escolherColuna(["D9_CODIGO", "ValorVenda"], COLUNAS_CUSTO)).toBeNull();
    expect(escolherColuna(["D9_CODIGO", "d9_valor_custo"], COLUNAS_CUSTO)).toBe("d9_valor_custo");
  });

  it("usuário do FAST cabe em 20 caracteres", () => {
    expect(usuarioFast("  MARCOS RUBIO  ")).toBe("MARCOS RUBIO");
    expect(usuarioFast("NOME FANTASIA MUITO COMPRIDO")).toHaveLength(20);
  });
});

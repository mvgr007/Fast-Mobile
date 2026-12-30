import { describe, expect, it } from "vitest";

import { NOME_PADRAO, termos } from "@/lib/termo";

describe("nome do atendimento", () => {
  it("monta as frases de mesa", () => {
    const t = termos(NOME_PADRAO);
    expect([t.Um, t.Varios, t.da, t.na, t.ocupada, t.cupom]).toEqual(["Mesa", "Mesas", "da mesa", "na mesa", "Ocupada", "MESA"]);
  });

  it("acerta o gênero e tira acento no cupom", () => {
    const t = termos({ singular: "Cartão", plural: "Cartões", feminino: false });
    expect([t.varios, t.da, t.na, t.ocupada, t.liberada, t.cupom]).toEqual(["cartões", "do cartão", "no cartão", "Ocupado", "liberado", "CARTAO"]);
  });
});

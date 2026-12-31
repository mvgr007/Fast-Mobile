// @vitest-environment node
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { contaAceitaLancamento, contaEmUso, contasDasLinhas, nomeDasContas, type LinhaConta } from "@/server/contas.server";

const conta = (codigo: number, status: string, nome = "COMANDA"): LinhaConta => ({ D15_CODIGO: codigo, D59_CODIGO: 1, D15_NOME: nome, D15_STATUS: status });

describe("contas do FAST (D15_CONTAS)", () => {
  it("só \"Disponível\" e \"Em Uso\" aceitam lançamentos; os outros status bloqueiam", () => {
    expect(contaEmUso("Disponível")).toBe(false);
    expect(contaEmUso("Em Uso")).toBe(true);
    expect(contaAceitaLancamento(" DISPONIVEL ")).toBe(true);
    expect(contaAceitaLancamento("em  uso")).toBe(true);
    for (const status of ["Reservado", "Bloqueado", "Vinculado", "Aguardando Fechamento", "Inativo", ""]) {
      expect(contaAceitaLancamento(status)).toBe(false);
    }
    expect(contasDasLinhas([conta(1, "Disponível"), conta(10, "Em Uso"), conta(10, "Disponível"), conta(11, "Reservado")])).toEqual([
      { id: 1, emUso: false, lancavel: true, situacao: "Disponível" },
      { id: 10, emUso: true, lancavel: true, situacao: "Em Uso" },
      { id: 11, emUso: false, lancavel: false, situacao: "Reservado" },
    ]);
  });

  it("traz hora e usuário da abertura (D5) só para conta em uso", () => {
    const aberta = new Date(2026, 11, 29, 8, 43);
    const linhas = [
      { ...conta(10, "Em Uso"), D5_DT_ABERTURA: aberta, D5_USUARIO_ABERTURA: " CAIXA1 " },
      { ...conta(11, "Disponível"), D5_DT_ABERTURA: aberta, D5_USUARIO_ABERTURA: "CAIXA1" },
    ];
    expect(contasDasLinhas(linhas)).toEqual([
      { id: 10, emUso: true, lancavel: true, situacao: "Em Uso", abertaEm: aberta.getTime(), abertaPor: "CAIXA1" },
      { id: 11, emUso: false, lancavel: true, situacao: "Disponível" },
    ]);
  });

  it("tira o nome do atendimento do D15_NOME, com plural e gênero", () => {
    expect(nomeDasContas([conta(1, "Disponível"), conta(2, "Disponível")])).toEqual({ singular: "Comanda", plural: "Comandas", feminino: true });
    expect(nomeDasContas([conta(1, "Disponível", "CARTÃO")])).toEqual({ singular: "Cartão", plural: "Cartões", feminino: false });
    expect(nomeDasContas([conta(1, "Disponível", "MESA VIP")])).toEqual({ singular: "Mesa Vip", plural: "Mesas Vip", feminino: true });
    expect(nomeDasContas([])).toBeNull();
  });
});

// Mapa no modo FAST, com o banco simulado.
const linhasFast = vi.hoisted(() => ({ atual: [] as LinhaConta[] }));
vi.mock("@/server/contas.server", async (original) => ({
  ...(await original<typeof import("@/server/contas.server")>()),
  lerContasFast: async () => linhasFast.atual,
}));
vi.mock("@/server/produtos.server", async (original) => ({
  ...(await original<typeof import("@/server/produtos.server")>()),
  obterCardapio: async () => ({
    produtos: [{ id: "1", name: "CERVEJA SKOL", price: 1.13, category: "CERVEJAS", sector: "bar" }],
    categorias: ["CERVEJAS"],
  }),
}));

const orcamentos = vi.hoisted(() => ({ gravados: [] as unknown[], proximo: 1, emUso: [] as number[] }));
vi.mock("@/server/orcamento.server", async (original) => ({
  ...(await original<typeof import("@/server/orcamento.server")>()),
  gravarOrcamento: async (p: unknown, v: unknown) => {
    orcamentos.gravados.push({ p, v });
    return orcamentos.proximo++;
  },
  marcarContaEmUso: async (comanda: number) => {
    orcamentos.emUso.push(comanda);
    return true;
  },
}));

let pasta: string;
beforeAll(async () => {
  pasta = await mkdtemp(path.join(os.tmpdir(), "fastmobile-contas-"));
  process.env["FASTMOBILE_DATA_DIR"] = pasta;
  const { atualizarConfig } = await import("@/server/config.server");
  await atualizarConfig((c) => ({ ...c, modo: "fast" }));
});
afterAll(async () => {
  delete process.env["FASTMOBILE_DATA_DIR"];
  await rm(pasta, { recursive: true, force: true });
});

describe("mapa no modo FAST", () => {
  it("mostra as contas do FAST, sem os dados de demonstração, e marca as que estão em uso no FAST", async () => {
    linhasFast.atual = [conta(1, "Disponível"), conta(2, "Disponível"), conta(10, "Em Uso")];
    const { obterSalao } = await import("@/server/salao.server");
    const s = await obterSalao();
    expect(s.tables).toEqual([
      { id: 1, status: "livre", situacaoFast: "Disponível" },
      { id: 2, status: "livre", situacaoFast: "Disponível" },
      { id: 10, status: "ocupada", emUsoNoFast: true, situacaoFast: "Em Uso" },
    ]);
    expect(s.tickets).toHaveLength(0);
  });

  it("pedido no FastMobile ocupa a comanda; quando o FAST a libera e não há pedido, volta a livre", async () => {
    const { enviarPedido, fecharMesa, obterSalao } = await import("@/server/salao.server");
    const s = await enviarPedido("pedido-fast-1", 2, "JOAQUIM", [{ productId: "1", name: "x", qty: 2, unit: 0, addons: [], notes: "" }]);
    expect(s.tables.find((t) => t.id === 2)).toMatchObject({ status: "ocupada", waiter: "JOAQUIM" });
    await expect(enviarPedido("pedido-fast-2", 99, "JOAQUIM", [{ productId: "1", name: "x", qty: 1, unit: 0, addons: [], notes: "" }])).rejects.toThrow(/99 não existe/);

    linhasFast.atual = [conta(1, "Disponível"), conta(2, "Disponível"), conta(10, "Disponível")];
    expect((await obterSalao()).tables.find((t) => t.id === 10)).toEqual({ id: 10, status: "livre", situacaoFast: "Disponível" });
    await fecharMesa(2);
    expect((await obterSalao()).tables.find((t) => t.id === 2)).toEqual({ id: 2, status: "livre", situacaoFast: "Disponível" });

    const arquivo = JSON.parse(await readFile(path.join(pasta, "salao-fast.json"), "utf8"));
    expect(arquivo.pedidosRecebidos).toContain("pedido-fast-1");
  });

  it("comanda Reservada, Bloqueada etc. aparece no mapa, mas recusa pedido e serviço", async () => {
    const { enviarPedido, lancarServico, obterSalao } = await import("@/server/salao.server");
    linhasFast.atual = [conta(1, "Disponível"), conta(2, "Aguardando Fechamento"), conta(3, "Reservado")];
    const s = await obterSalao();
    expect(s.tables.find((t) => t.id === 3)).toEqual({ id: 3, status: "bloqueada", emUsoNoFast: false, situacaoFast: "Reservado" });
    await expect(enviarPedido("pedido-bloq-1", 3, "JOAQUIM", [{ productId: "1", name: "x", qty: 1, unit: 0, addons: [], notes: "" }]))
      .rejects.toThrow(/3 está "Reservado" no FAST/);
    await expect(lancarServico("servico-bloq-1", 2, "JOAQUIM", "1", 1)).rejects.toThrow(/"Aguardando Fechamento"/);

    // Voltou a "Em Uso" no FAST: aceita de novo e deixa de mostrar o status antigo.
    linhasFast.atual = [conta(1, "Disponível"), conta(2, "Aguardando Fechamento"), conta(3, "Em Uso")];
    const depois = await enviarPedido("pedido-bloq-2", 3, "JOAQUIM", [{ productId: "1", name: "x", qty: 1, unit: 0, addons: [], notes: "" }]);
    expect(depois.tables.find((t) => t.id === 3)).toMatchObject({ status: "ocupada", emUsoNoFast: true, situacaoFast: "Em Uso" });
  });

  it("com a gravação ligada, cada envio vira um orçamento no FAST com o garçom logado", async () => {
    const { atualizarConfig } = await import("@/server/config.server");
    const { enviarPedido } = await import("@/server/salao.server");
    linhasFast.atual = [conta(10, "Em Uso")];
    const item = { productId: "1", name: "x", qty: 2, unit: 0, addons: [], notes: "gelada" };

    await atualizarConfig((c) => ({ ...c, orcamento: { gravar: true, d66Codigo: null } }));
    await expect(enviarPedido("orc-0", 10, "MARCOS RUBIO", [item], { codigo: 7, usuario: "MARCOS RUBIO" })).rejects.toThrow(/moeda \(D66\)/);

    await atualizarConfig((c) => ({ ...c, orcamento: { gravar: true, d66Codigo: 1 } }));
    await expect(enviarPedido("orc-kiosk", 10, "Autoatendimento", [item])).rejects.toThrow(/autoatendimento/);
    const s = await enviarPedido("orc-1", 10, "MARCOS RUBIO", [item], { codigo: 7, usuario: "MARCOS RUBIO" });
    expect(orcamentos.gravados).toHaveLength(1);
    expect(orcamentos.gravados[0]).toMatchObject({
      p: { comanda: 10, garcomCodigo: 7, garcomUsuario: "MARCOS RUBIO", itens: [{ produtoId: "1", qtd: 2, unitario: 1.13, obs: "gelada" }] },
      v: { d66Codigo: 1, cotacaoMoeda: 1, composicao: "", lote: "", nroSerie: "", valorCusto: 0, percComissao: 0 },
    });
    expect(s.tickets.at(-1)).toMatchObject({ tableId: 10, orcamento: 1 });
    expect(orcamentos.emUso).toEqual([10]);

    // Reenvio do mesmo pedido (Wi-Fi instável): não grava outro orçamento.
    await enviarPedido("orc-1", 10, "MARCOS RUBIO", [item], { codigo: 7, usuario: "MARCOS RUBIO" });
    expect(orcamentos.gravados).toHaveLength(1);
    await atualizarConfig((c) => ({ ...c, orcamento: { gravar: false, d66Codigo: 1 } }));
  });
});

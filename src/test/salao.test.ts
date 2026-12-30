// @vitest-environment node
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { contaItens, contaTotal, tableItems } from "@/lib/salao-tipos";
import {
  atenderChamado,
  atualizarTicket,
  chamarGarcom,
  descartarCache,
  enviarPedido,
  fecharMesa,
  lancarServico,
  marcarEntregue,
  obterSalao,
  pedirConta,
  reiniciarDemonstracao,
} from "@/server/salao.server";

let pasta: string;
beforeAll(async () => {
  pasta = await mkdtemp(path.join(os.tmpdir(), "fastmobile-salao-"));
  process.env["FASTMOBILE_DATA_DIR"] = pasta;
});
afterAll(async () => {
  delete process.env["FASTMOBILE_DATA_DIR"];
  await rm(pasta, { recursive: true, force: true });
});

const burger = { productId: "p1", name: "X-Burger", qty: 2, unit: 28, addons: [], notes: "sem cebola" };
const cerveja = { productId: "p12", name: "Cerveja 600ml", qty: 1, unit: 16, addons: [], notes: "" };

describe("salão compartilhado", () => {
  it("começa com as mesas de demonstração", async () => {
    const s = await obterSalao();
    expect(s.tables).toHaveLength(20);
    expect(s.tables.find((t) => t.id === 3)?.status).toBe("ocupada");
  });

  it("separa o pedido por setor, ocupa a mesa e ignora reenvio do mesmo pedido", async () => {
    const antes = await obterSalao();
    const s = await enviarPedido("pedido-0001", 5, "Carlos", [burger, cerveja]);
    const novos = s.tickets.filter((t) => t.tableId === 5);
    expect(novos.map((t) => t.sector).sort()).toEqual(["bar", "cozinha"]);
    expect(novos.every((t) => t.status === "novo" && t.waiter === "Carlos")).toBe(true);
    expect(s.tables.find((t) => t.id === 5)).toMatchObject({ status: "ocupada", waiter: "Carlos" });
    expect(s.versao).toBeGreaterThan(antes.versao);

    const repetido = await enviarPedido("pedido-0001", 5, "Carlos", [burger, cerveja]);
    expect(repetido.tickets.filter((t) => t.tableId === 5)).toHaveLength(2);
    expect(repetido.versao).toBe(s.versao);
  });

  it("recusa produto fora do cardápio, mesa inexistente e pedido vazio", async () => {
    await expect(enviarPedido("pedido-0002", 5, "Carlos", [{ ...burger, productId: "x" }])).rejects.toThrow(/cardápio/);
    await expect(enviarPedido("pedido-0003", 99, "Carlos", [burger])).rejects.toThrow(/99 não existe/);
    await expect(enviarPedido("pedido-0004", 5, "Carlos", [])).rejects.toThrow(/sem itens|não tem itens/);
  });

  it("usa nome, preço e adicionais do cardápio do servidor, não os que o aparelho mandou", async () => {
    const s = await enviarPedido("pedido-preco", 6, "Carlos", [
      { productId: "p1", name: "Qualquer", qty: 1, unit: 0.01, addons: ["Bacon", "Inventado"], notes: "" },
    ]);
    const item = s.tickets.filter((t) => t.tableId === 6).flatMap((t) => t.items)[0]!;
    expect(item).toMatchObject({ name: "X-Burger", unit: 33, addons: ["Bacon"] });
    await fecharMesa(6);
  });

  it("muda status na cozinha, pede conta e libera a mesa", async () => {
    const ticket = (await obterSalao()).tickets.find((t) => t.tableId === 5)!;
    expect((await atualizarTicket(ticket.id, "pronto")).tickets.find((t) => t.id === ticket.id)?.status).toBe("pronto");
    expect((await pedirConta(5)).tables.find((t) => t.id === 5)?.status).toBe("conta");
    const livre = await fecharMesa(5);
    expect(livre.tables.find((t) => t.id === 5)).toEqual({ id: 5, status: "livre" });
    expect(livre.tickets.some((t) => t.tableId === 5)).toBe(false);
    await expect(atualizarTicket(ticket.id, "novo")).rejects.toThrow(/não encontrado/);
  });

  it("grava em data/salao.json e recarrega depois de reiniciar o servidor", async () => {
    await enviarPedido("pedido-0005", 8, "Juliana", [cerveja]);
    const versao = (await obterSalao()).versao;
    descartarCache();
    const recarregado = await obterSalao();
    expect(recarregado.versao).toBe(versao);
    expect(recarregado.tables.find((t) => t.id === 8)?.status).toBe("ocupada");
    const arquivo = JSON.parse(await readFile(path.join(pasta, "salao.json"), "utf8"));
    expect(arquivo.pedidosRecebidos).toContain("pedido-0005");
  });

  it("garçom marca como entregue só o que está pronto; sai da cozinha e continua na conta", async () => {
    const s = await enviarPedido("pedido-entrega", 9, "Rafael", [burger]);
    const t = s.tickets.find((x) => x.tableId === 9)!;
    await expect(marcarEntregue(t.id, "Rafael")).rejects.toThrow(/ainda não está pronto/);
    await atualizarTicket(t.id, "pronto");
    const entregue = await marcarEntregue(t.id, "Carlos");
    expect(entregue.tickets.find((x) => x.id === t.id)).toMatchObject({ status: "entregue", deliveredBy: "Carlos" });
    expect(tableItems(entregue.tickets, 9).map((i) => i.name)).toContain("X-Burger");
    // Segundo toque em "Entregue" não dá erro; a cozinha não consegue voltar o status.
    await expect(marcarEntregue(t.id, "Rafael")).resolves.toBeTruthy();
    await expect(atualizarTicket(t.id, "preparando")).rejects.toThrow(/já foi entregue/);
  });

  it("registra chamado do tablet sem duplicar e o garçom atende", async () => {
    const s = await chamarGarcom(12, "atendimento");
    const chamado = s.chamados.find((c) => c.tableId === 12)!;
    expect(chamado.motivo).toBe("atendimento");
    const repetido = await chamarGarcom(12, "atendimento");
    expect(repetido.chamados.filter((c) => c.tableId === 12)).toHaveLength(1);
    expect(repetido.versao).toBe(s.versao);
    expect((await atenderChamado(chamado.id)).chamados).toHaveLength(0);
    // Segundo garçom tocando "Atender" no mesmo chamado não dá erro.
    await expect(atenderChamado(chamado.id)).resolves.toBeTruthy();
  });

  it("pedido de conta pelo tablet marca a mesa e some quando a mesa é fechada", async () => {
    await expect(chamarGarcom(15, "conta")).rejects.toThrow(/consumo/);
    const s = await chamarGarcom(12, "conta");
    expect(s.tables.find((t) => t.id === 12)?.status).toBe("conta");
    expect(s.chamados.some((c) => c.tableId === 12 && c.motivo === "conta")).toBe(true);
    expect((await fecharMesa(12)).chamados.some((c) => c.tableId === 12)).toBe(false);
  });

  it("lança couvert na conta com o preço do cadastro, sem ir para a cozinha e sem duplicar", async () => {
    const antes = await obterSalao();
    const s = await lancarServico("servico-0001", 16, "Patrícia", "s1", 3);
    expect(s.tickets.length).toBe(antes.tickets.length);
    expect(s.servicos.filter((x) => x.tableId === 16)).toMatchObject([{ name: "Couvert artístico", qty: 3, unit: 15, waiter: "Patrícia" }]);
    expect(s.tables.find((t) => t.id === 16)).toMatchObject({ status: "ocupada", waiter: "Patrícia" });
    expect(contaItens(s, 16).map((i) => i.name)).toEqual(["Couvert artístico"]);
    expect(contaTotal(s, 16)).toBe(45);

    const repetido = await lancarServico("servico-0001", 16, "Patrícia", "s1", 3);
    expect(repetido.servicos.filter((x) => x.tableId === 16)).toHaveLength(1);
    await expect(lancarServico("servico-0002", 16, "Patrícia", "nao-existe", 1)).rejects.toThrow(/não está mais cadastrado/);
    await expect(lancarServico("servico-0003", 99, "Patrícia", "s1", 1)).rejects.toThrow(/99 não existe/);

    // Só com couvert a mesa já pode pedir a conta; ao fechar, o couvert sai junto.
    await expect(chamarGarcom(16, "conta")).resolves.toBeTruthy();
    expect((await fecharMesa(16)).servicos.some((x) => x.tableId === 16)).toBe(false);
  });

  it("reinicia a demonstração mantendo a versão crescente", async () => {
    const antes = (await obterSalao()).versao;
    const s = await reiniciarDemonstracao();
    expect(s.versao).toBe(antes + 1);
    expect(s.tables.find((t) => t.id === 8)?.status).toBe("livre");
  });
});

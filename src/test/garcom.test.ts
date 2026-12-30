// @vitest-environment node
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { atualizarConfig } from "@/server/config.server";
import {
  autenticarGarcom,
  criarSessaoGarcom,
  lerSessaoGarcom,
  reiniciarTentativas,
} from "@/server/garcom.server";

let pasta: string;
beforeAll(async () => {
  pasta = await mkdtemp(path.join(os.tmpdir(), "fastmobile-garcom-"));
  process.env["FASTMOBILE_DATA_DIR"] = pasta;
});
afterAll(async () => {
  delete process.env["FASTMOBILE_DATA_DIR"];
  await rm(pasta, { recursive: true, force: true });
});
beforeEach(() => reiniciarTentativas());

describe("login do garçom", () => {
  it("no modo demonstração aceita o usuário de exemplo, sem diferenciar maiúsculas", async () => {
    await expect(autenticarGarcom(" Carlos ", "1111")).resolves.toEqual({ usuario: "carlos", nome: "Carlos" });
  });

  it("recusa senha errada, usuário inexistente e campos vazios", async () => {
    await expect(autenticarGarcom("carlos", "9999")).rejects.toThrow("Usuário ou senha incorretos.");
    await expect(autenticarGarcom("ninguem", "1111")).rejects.toThrow("Usuário ou senha incorretos.");
    await expect(autenticarGarcom("", "1111")).rejects.toThrow(/Informe/);
  });

  it("trava o usuário por 1 minuto após 5 senhas erradas, sem afetar os outros", async () => {
    const agora = Date.now();
    for (let i = 0; i < 5; i++) await expect(autenticarGarcom("juliana", "0000", agora)).rejects.toThrow(/incorretos/);
    await expect(autenticarGarcom("juliana", "2222", agora + 1000)).rejects.toThrow(/Muitas tentativas/);
    await expect(autenticarGarcom("rafael", "3333", agora + 1000)).resolves.toMatchObject({ nome: "Rafael" });
    await expect(autenticarGarcom("juliana", "2222", agora + 61_000)).resolves.toMatchObject({ nome: "Juliana" });
  });

  it("no modo FAST sem banco avisa que não há conexão, sem contar como senha errada", async () => {
    await atualizarConfig((c) => ({ ...c, modo: "fast" }));
    const erro = console.error;
    console.error = () => {};
    try {
      for (let i = 0; i < 6; i++) await expect(autenticarGarcom("carlos", "1111")).rejects.toThrow(/Sem conexão com o banco do FAST/);
    } finally {
      console.error = erro;
      await atualizarConfig((c) => ({ ...c, modo: "demo" }));
    }
    // Seis falhas de conexão não travaram o usuário.
    await expect(autenticarGarcom("carlos", "1111")).resolves.toMatchObject({ nome: "Carlos" });
  });
});

describe("sessão do garçom", () => {
  const g = { usuario: "carlos", nome: "Carlos" };

  it("devolve o garçom de um token íntegro e recusa adulterado, de outro segredo ou vencido", () => {
    const agora = Date.now();
    const token = criarSessaoGarcom("s1", g, agora);
    expect(lerSessaoGarcom("s1", token, agora)).toEqual(g);
    expect(lerSessaoGarcom("s2", token, agora)).toBeNull();
    expect(lerSessaoGarcom("s1", token, agora + 13 * 60 * 60 * 1000)).toBeNull();
    expect(lerSessaoGarcom("s1", undefined, agora)).toBeNull();

    // Trocar o nome no token (para lançar pedido em nome de outro) invalida a assinatura.
    const [, assinatura] = token.split(".");
    const forjado = Buffer.from(JSON.stringify({ usuario: "rafael", nome: "Rafael", exp: agora + 1e6 })).toString("base64url");
    expect(lerSessaoGarcom("s1", `${forjado}.${assinatura}`, agora)).toBeNull();
  });
});

describe("login do garçom no FAST (D1_PESSOAS)", () => {
  const linha = (codigo: number, nome: string, senha: string | null, funcionario = true) =>
    ({ D1_CODIGO: codigo, D1_NOMEFANTASIA: nome, D1_SENHA: senha, FUNCIONARIO: funcionario ? 1 : 0 });

  it("aceita a senha certa e guarda o D1_CODIGO do funcionário para o orçamento", async () => {
    const { conferirFuncionario } = await import("@/server/garcom.server");
    expect(conferirFuncionario([linha(42, " CARLOS ", "1234")], "1234")).toEqual({ usuario: "CARLOS", nome: "CARLOS", codigo: 42 });
  });

  it("recusa senha errada e usuário inexistente", async () => {
    const { conferirFuncionario } = await import("@/server/garcom.server");
    expect(conferirFuncionario([linha(42, "CARLOS", "1234")], "9999")).toBeNull();
    expect(conferirFuncionario([], "1234")).toBeNull();
  });

  it("avisa quando o usuário existe mas não tem senha cadastrada no FAST", async () => {
    const { conferirFuncionario } = await import("@/server/garcom.server");
    const msg = "O usuário JOAQUIM não tem senha cadastrada. A senha deve ser cadastrada no FAST.";
    expect(() => conferirFuncionario([linha(43, " JOAQUIM ", null)], "1234")).toThrow(msg);
    expect(() => conferirFuncionario([linha(43, "JOAQUIM", "   ")], "1234")).toThrow(msg);
    // Homônimo com senha: vale a senha dele; o sem senha não atrapalha.
    expect(conferirFuncionario([linha(43, "JOAQUIM", ""), linha(44, "JOAQUIM", "1234")], "1234")?.codigo).toBe(44);
  });

  it("avisa quando a pessoa existe mas não tem a característica FUNCIONÁRIO, mesmo com senha", async () => {
    const { conferirFuncionario } = await import("@/server/garcom.server");
    const msg = /MANOEL não está cadastrado com a característica "FUNCIONÁRIO"/;
    expect(() => conferirFuncionario([linha(50, "MANOEL", "1234", false)], "1234")).toThrow(msg);
    expect(() => conferirFuncionario([linha(50, "MANOEL", null, false)], "")).toThrow(msg);
    // Cliente e funcionário com o mesmo nome: vale o funcionário.
    expect(conferirFuncionario([linha(50, "ANA", "1234", false), linha(51, "ANA", "1234")], "1234")?.codigo).toBe(51);
    // Cliente com senha não conta: o funcionário homônimo sem senha recebe o aviso de senha.
    expect(() => conferirFuncionario([linha(50, "ANA", "1234", false), linha(51, "ANA", null)], "1234")).toThrow(/não tem senha cadastrada/);
  });

  it("com dois funcionários de mesmo nome, entra o da senha certa; se a senha também for igual, pede para corrigir", async () => {
    const { conferirFuncionario } = await import("@/server/garcom.server");
    expect(conferirFuncionario([linha(1, "ANA", "1111"), linha(2, "ANA", "2222")], "2222")?.codigo).toBe(2);
    expect(() => conferirFuncionario([linha(1, "ANA", "1111"), linha(2, "ANA", "1111")], "1111")).toThrow(/mais de um funcionário/);
  });

  it("a sessão guarda o código do funcionário", () => {
    const token = criarSessaoGarcom("segredo", { usuario: "CARLOS", nome: "CARLOS", codigo: 42 });
    expect(lerSessaoGarcom("segredo", token)).toEqual({ usuario: "CARLOS", nome: "CARLOS", codigo: 42 });
  });
});

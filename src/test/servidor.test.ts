// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { criarToken, reiniciarBloqueio, tokenValido, verificarSenha } from "@/server/auth.server";
import {
  SENHA_ADMIN_PADRAO,
  atualizarConfig,
  conferirSenha,
  descreverServidor,
  gerarHashSenha,
  lerConfig,
  type ConexaoFast,
} from "@/server/config.server";
import { montarConfigMssql, testarConexao, validarConexao } from "@/server/fast-db.server";

const conexao: ConexaoFast = {
  servidor: "192.168.0.10",
  instancia: "",
  porta: 1433,
  banco: "FAST",
  usuario: "fastmobile",
  senha: "segredo",
  criptografar: false,
};

let pasta: string;
beforeAll(async () => {
  pasta = await mkdtemp(path.join(os.tmpdir(), "fastmobile-"));
  process.env["FASTMOBILE_DATA_DIR"] = pasta;
});
afterAll(async () => {
  delete process.env["FASTMOBILE_DATA_DIR"];
  await rm(pasta, { recursive: true, force: true });
});

describe("senha do administrador", () => {
  it("guarda só o hash e confere a senha", () => {
    const hash = gerarHashSenha("1234");
    expect(hash).not.toContain("1234");
    expect(conferirSenha("1234", hash)).toBe(true);
    expect(conferirSenha("4321", hash)).toBe(false);
  });

  it("bloqueia após 5 tentativas erradas", async () => {
    reiniciarBloqueio();
    const agora = Date.now();
    for (let i = 0; i < 5; i++) expect((await verificarSenha("errada", agora)).ok).toBe(false);
    const bloqueado = await verificarSenha(SENHA_ADMIN_PADRAO, agora + 1000);
    expect(bloqueado).toEqual({ ok: false, erro: expect.stringContaining("Muitas tentativas") });
    expect((await verificarSenha(SENHA_ADMIN_PADRAO, agora + 61_000)).ok).toBe(true);
  });
});

describe("sessão de administrador", () => {
  it("aceita token íntegro e recusa adulterado, de outro segredo ou expirado", () => {
    const agora = Date.now();
    const token = criarToken("a", agora);
    expect(tokenValido("a", token, agora)).toBe(true);
    expect(tokenValido("b", token, agora)).toBe(false);
    expect(tokenValido("a", token.replace(/.$/, (c) => (c === "0" ? "1" : "0")), agora)).toBe(false);
    expect(tokenValido("a", token, agora + 31 * 60_000)).toBe(false);
    expect(tokenValido("a", undefined, agora)).toBe(false);
  });
});

describe("arquivo de configuração", () => {
  it("cria data/config.json em modo demo com a senha padrão e grava alterações", async () => {
    const inicial = await lerConfig();
    expect(inicial.modo).toBe("demo");
    expect(conferirSenha(SENHA_ADMIN_PADRAO, inicial.adminSenhaHash)).toBe(true);

    await atualizarConfig((c) => ({ ...c, modo: "fast", conexao }));
    const gravado = JSON.parse(await readFile(path.join(pasta, "config.json"), "utf8"));
    expect(gravado.modo).toBe("fast");
    expect(gravado.conexao.banco).toBe("FAST");
  });

  it("volta à senha padrão quando o hash é apagado do arquivo", async () => {
    const arquivo = path.join(pasta, "config.json");
    const atual = JSON.parse(await readFile(arquivo, "utf8"));
    await writeFile(arquivo, JSON.stringify({ ...atual, adminSenhaHash: "" }));
    vi.resetModules();
    const config = await import("@/server/config.server");
    const lida = await config.lerConfig();
    expect(config.conferirSenha(SENHA_ADMIN_PADRAO, lida.adminSenhaHash)).toBe(true);
    expect(lida.modo).toBe("fast");
    const gravado = JSON.parse(await readFile(arquivo, "utf8"));
    expect(gravado.adminSenhaHash).not.toBe("");
  });

  it("usa \"Mesa\" quando o arquivo antigo não tem o nome do atendimento e grava o novo nome", async () => {
    const arquivo = path.join(pasta, "config.json");
    const { nomeAtendimento: _antigo, ...semNome } = JSON.parse(await readFile(arquivo, "utf8"));
    await writeFile(arquivo, JSON.stringify(semNome));
    vi.resetModules();
    const config = await import("@/server/config.server");
    expect((await config.lerConfig()).nomeAtendimento).toEqual({ singular: "Mesa", plural: "Mesas", feminino: true });
    await config.atualizarConfig((c) => ({ ...c, nomeAtendimento: { singular: "Comanda", plural: "Comandas", feminino: true } }));
    expect(JSON.parse(await readFile(arquivo, "utf8")).nomeAtendimento.singular).toBe("Comanda");
  });

  it("descreve o servidor sem expor credenciais", () => {
    expect(descreverServidor(conexao)).toBe("192.168.0.10:1433");
    expect(descreverServidor({ ...conexao, instancia: "SQLEXPRESS" })).toBe("192.168.0.10\\SQLEXPRESS");
  });
});

describe("conexão com o SQL Server do FAST", () => {
  it("usa a porta na instância padrão e o nome na instância nomeada", () => {
    expect(montarConfigMssql(conexao)).toMatchObject({ server: "192.168.0.10", port: 1433, database: "FAST" });
    const nomeada = montarConfigMssql({ ...conexao, instancia: "SQLEXPRESS" });
    expect(nomeada.port).toBeUndefined();
    expect(nomeada.options?.instanceName).toBe("SQLEXPRESS");
  });

  it("aceita o TLS antigo de SQL Server 2012 ou anterior, que o OpenSSL 3 recusa por padrão", () => {
    const tls = montarConfigMssql(conexao).options?.cryptoCredentialsDetails;
    expect(tls).toMatchObject({ minVersion: "TLSv1" });
    expect(String((tls as { ciphers?: string }).ciphers)).toContain("@SECLEVEL=0");
    expect(montarConfigMssql(conexao).options?.trustServerCertificate).toBe(true);
  });

  it("valida campos obrigatórios antes de conectar", async () => {
    expect(validarConexao({ ...conexao, servidor: " " })).toMatch(/servidor/);
    expect(validarConexao({ ...conexao, banco: "" })).toMatch(/banco/);
    expect(await testarConexao({ ...conexao, usuario: "" })).toEqual({ ok: false, erro: expect.stringMatching(/usuário/) });
  });

  it("explica quando o servidor não aceita conexão", async () => {
    const r = await testarConexao({ ...conexao, servidor: "127.0.0.1", porta: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/Não foi possível abrir conexão|não respondeu/);
  }, 15_000);
});

describe("serviços do FAST (D38_SERVICOS_CONTAS)", () => {
  it("converte a linha do banco no serviço que o garçom lança", async () => {
    const { servicoDaLinha } = await import("@/server/servicos.server");
    const base = { D38_TIPO: "S", D38_TIPO_VALOR: "V", D38_HABILITA_SERVICO: null, D38_LANCTO_AUTOMATICO: "N" };
    expect(servicoDaLinha({ ...base, D38_CODIGO: 7, D38_NOME: " COUVERT ARTISTICO  ", D38_VALOR: 15, D38_OBS: " Por pessoa ", D38_QTDE_PADRAO: 1 }))
      .toEqual({ id: "7", name: "COUVERT ARTISTICO", price: 15, desc: "Por pessoa", qtdPadrao: 1 });
    // Campos opcionais vazios no FAST: preço zero, sem descrição, quantidade escolhida pelo garçom.
    expect(servicoDaLinha({ ...base, D38_CODIGO: 8, D38_NOME: "ROLHA", D38_VALOR: null, D38_OBS: "  ", D38_QTDE_PADRAO: 0 }))
      .toEqual({ id: "8", name: "ROLHA", price: 0, desc: undefined, qtdPadrao: undefined });
  });
});

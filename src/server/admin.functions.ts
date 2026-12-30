import { createServerFn } from "@tanstack/react-start";
import { deleteCookie, getCookie, setCookie } from "@tanstack/react-start/server";
import { z } from "zod";

import { COOKIE_ADMIN, DURACAO_SESSAO_S, criarToken, tokenValido, verificarSenha } from "./auth.server";
import {
  SENHA_ADMIN_PADRAO,
  atualizarConfig,
  conferirSenha,
  descreverServidor,
  gerarHashSenha,
  lerConfig,
  type ConexaoFast,
} from "./config.server";
import { fecharPool, testarConexao, validarConexao } from "./fast-db.server";
import { descartarContas, lerContasFast, nomeDasContas } from "./contas.server";
import { descartarCardapio } from "./produtos.server";
import { lerServicosFast } from "./servicos.server";

/**
 * Funções de servidor da tela de configurações. O navegador só recebe dados
 * sem a senha do banco; tudo que altera a configuração exige sessão de admin.
 */

const conexaoSchema = z.object({
  servidor: z.string().trim().max(255),
  instancia: z.string().trim().max(128),
  porta: z.number().int().min(1).max(65535),
  banco: z.string().trim().max(128),
  usuario: z.string().trim().max(128),
  /** Vazio = manter a senha já gravada no servidor. */
  senha: z.string().max(256),
  criptografar: z.boolean(),
});

type ConexaoForm = z.infer<typeof conexaoSchema>;

async function exigirAdmin() {
  const { segredoSessao } = await lerConfig();
  if (!tokenValido(segredoSessao, getCookie(COOKIE_ADMIN))) {
    throw new Error("Sessão de administrador expirada. Digite a senha novamente.");
  }
}

async function completarSenha(form: ConexaoForm): Promise<ConexaoFast> {
  if (form.senha) return form;
  const { conexao } = await lerConfig();
  return { ...form, senha: conexao.senha };
}

/** Situação do servidor para a tela inicial. Não exige login e não expõe credenciais. */
export const obterStatusServidor = createServerFn({ method: "GET" }).handler(async () => {
  const config = await lerConfig();
  return {
    modo: config.modo,
    servidor: config.modo === "fast" ? descreverServidor(config.conexao) : "",
    banco: config.modo === "fast" ? config.conexao.banco : "",
  };
});

export const entrarAdmin = createServerFn({ method: "POST" })
  .validator(z.object({ senha: z.string().max(256) }))
  .handler(async ({ data }) => {
    const r = await verificarSenha(data.senha);
    if (!r.ok) return r;
    const { segredoSessao } = await lerConfig();
    setCookie(COOKIE_ADMIN, criarToken(segredoSessao), {
      httpOnly: true,
      sameSite: "strict",
      path: "/",
      maxAge: DURACAO_SESSAO_S,
    });
    return r;
  });

/**
 * Como a loja chama o atendimento ("Mesa", "Comanda"...). Não exige login: aparece em todas as telas.
 * No modo FAST vem do D15_NOME das contas; o nome das Configurações fica como reserva
 * (demonstração, ou banco fora do ar).
 */
export const obterNomeAtendimento = createServerFn({ method: "GET" }).handler(async () => {
  const config = await lerConfig();
  if (config.modo === "fast") {
    const doFast = await lerContasFast().then(nomeDasContas, () => null);
    if (doFast) return { ...doFast, origem: "fast" as const };
  }
  return { ...config.nomeAtendimento, origem: "config" as const };
});

const nomeSchema = z.object({
  singular: z.string().trim().min(1, "Informe o nome no singular.").max(20, "Use até 20 letras."),
  plural: z.string().trim().min(1, "Informe o nome no plural.").max(20, "Use até 20 letras."),
  feminino: z.boolean(),
});

export const salvarNomeAtendimento = createServerFn({ method: "POST" })
  .validator(nomeSchema)
  .handler(async ({ data }) => {
    await exigirAdmin();
    await atualizarConfig((atual) => ({ ...atual, nomeAtendimento: data }));
    return { ok: true as const };
  });

/** Confere a senha sem abrir sessão (ex.: sair do autoatendimento). */
export const conferirSenhaAdmin = createServerFn({ method: "POST" })
  .validator(z.object({ senha: z.string().max(256) }))
  .handler(async ({ data }) => verificarSenha(data.senha));

export const sairAdmin = createServerFn({ method: "POST" }).handler(async () => {
  deleteCookie(COOKIE_ADMIN, { path: "/" });
  return { ok: true as const };
});

export const obterConfigConexao = createServerFn({ method: "GET" }).handler(async () => {
  await exigirAdmin();
  const config = await lerConfig();
  const { senha, ...conexao } = config.conexao;
  return {
    modo: config.modo,
    conexao: { ...conexao, senha: "" as string },
    temSenhaBanco: senha.length > 0,
    senhaAdminPadrao: conferirSenha(SENHA_ADMIN_PADRAO, config.adminSenhaHash),
  };
});

export const testarConexaoFast = createServerFn({ method: "POST" })
  .validator(conexaoSchema)
  .handler(async ({ data }) => {
    await exigirAdmin();
    return testarConexao(await completarSenha(data));
  });

export const salvarConfigConexao = createServerFn({ method: "POST" })
  .validator(z.object({ modo: z.enum(["demo", "fast"]), conexao: conexaoSchema }))
  .handler(async ({ data }) => {
    await exigirAdmin();
    const conexao = await completarSenha(data.conexao);
    if (data.modo === "fast") {
      const invalido = validarConexao(conexao);
      if (invalido) return { ok: false as const, erro: invalido };
    }
    await atualizarConfig((atual) => ({ ...atual, modo: data.modo, conexao }));
    await fecharPool();
    descartarCardapio();
    descartarContas();
    return { ok: true as const };
  });

/**
 * Conferência: serviços de D38_SERVICOS_CONTAS como estão no banco, usando a conexão salva.
 * Funciona também no modo demonstração, para conferir antes de trocar para o banco do FAST.
 */
export const conferirServicosFast = createServerFn({ method: "GET" }).handler(async () => {
  await exigirAdmin();
  const { conexao } = await lerConfig();
  const invalido = validarConexao(conexao);
  if (invalido) return { ok: false as const, erro: `Salve a conexão com o banco do FAST primeiro. ${invalido}` };
  try {
    return { ok: true as const, linhas: await lerServicosFast() };
  } catch (e) {
    return { ok: false as const, erro: e instanceof Error ? e.message : String(e) };
  }
});

export const alterarSenhaAdmin = createServerFn({ method: "POST" })
  .validator(z.object({ nova: z.string().min(4, "A senha precisa ter ao menos 4 caracteres.").max(256) }))
  .handler(async ({ data }) => {
    await exigirAdmin();
    await atualizarConfig((atual) => ({ ...atual, adminSenhaHash: gerarHashSenha(data.nova) }));
    return { ok: true as const };
  });

import { createHmac, timingSafeEqual } from "node:crypto";

import { getCookie } from "@tanstack/react-start/server";
import sql from "mssql";

import { waiters } from "@/lib/mock";

import { lerConfig } from "./config.server";
import { obterPool } from "./fast-db.server";

/**
 * Login do garçom. O garçom entra com o MESMO usuário e senha que usa no FAST;
 * o servidor confere e abre uma sessão, e os pedidos saem no nome de quem está
 * logado (o aparelho não escolhe o nome).
 *
 * A conferência fica atrás de `FonteUsuarios`: no modo demonstração usa os
 * garçons de exemplo; no modo FAST consulta os funcionários em D1_PESSOAS.
 */

/** `codigo` é o D1_CODIGO do funcionário no FAST: vai no orçamento como D46.D1_CODIGO. */
export type Garcom = { usuario: string; nome: string; codigo?: number | undefined };

export class ErroLogin extends Error {}

interface FonteUsuarios {
  autenticar(usuario: string, senha: string): Promise<Garcom | null>;
}

function iguais(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const fonteDemonstracao: FonteUsuarios = {
  async autenticar(usuario, senha) {
    const w = waiters.find((x) => x.usuario === usuario.trim().toLowerCase());
    return w && iguais(senha, w.pin) ? { usuario: w.usuario, nome: w.name } : null;
  },
};

/**
 * Garçons do FAST, como a Insertsoft indicou: pessoas de D1_PESSOAS com a característica
 * (ramo de atividade, D7_RAMO_DE_ATIVIDADE) FUNCIONÁRIO. O usuário é o D1_NOMEFANTASIA e a
 * senha fica em D1_SENHA, em texto. A consulta busca só quem está tentando entrar, com qualquer
 * característica, para poder dizer o que falta no cadastro; a senha é conferida aqui no
 * servidor e nunca sai dele nem vai para o aparelho.
 */
const SQL_PESSOA = `
  SELECT a.D1_CODIGO, a.D1_NOMEFANTASIA, a.D1_SENHA,
         CASE WHEN b.D7_NOME = @ramo THEN 1 ELSE 0 END AS FUNCIONARIO
    FROM D1_PESSOAS a
    LEFT JOIN D7_RAMO_DE_ATIVIDADE b ON a.D7_CODIGO = b.D7_CODIGO
   WHERE LTRIM(RTRIM(a.D1_NOMEFANTASIA)) = @usuario`;

export type LinhaPessoa = { D1_CODIGO: number; D1_NOMEFANTASIA: string; D1_SENHA: string | null; FUNCIONARIO: number };

const temSenha = (l: LinhaPessoa) => !!l.D1_SENHA?.trim();

/**
 * Decide o login a partir das pessoas com o nome digitado. Separado da consulta para testar sem banco.
 * Avisa o que falta no cadastro (característica ou senha) em vez de "senha incorreta", porque
 * nesses casos nenhuma senha funcionaria até alguém corrigir o cadastro no FAST.
 */
export function conferirFuncionario(linhas: LinhaPessoa[], senha: string): Garcom | null {
  const primeiro = linhas[0];
  if (!primeiro) return null;
  const nome = primeiro.D1_NOMEFANTASIA.trim();
  const funcionarios = linhas.filter((l) => l.FUNCIONARIO === 1);
  if (funcionarios.length === 0) {
    throw new ErroLogin(`O usuário ${nome} não está cadastrado com a característica "FUNCIONÁRIO". Para entrar no FAST Mobile, o cadastro no FAST precisa ter essa característica.`);
  }
  if (!funcionarios.some(temSenha)) {
    throw new ErroLogin(`O usuário ${nome} não tem senha cadastrada. A senha deve ser cadastrada no FAST.`);
  }
  const certos = funcionarios.filter((l) => temSenha(l) && iguais(senha, l.D1_SENHA!));
  if (certos.length > 1) {
    throw new ErroLogin("Há mais de um funcionário com este nome e senha no FAST. Peça ao responsável para corrigir o cadastro.");
  }
  const f = certos[0];
  if (!f) return null;
  const nomeFuncionario = f.D1_NOMEFANTASIA.trim();
  return { usuario: nomeFuncionario, nome: nomeFuncionario, codigo: f.D1_CODIGO };
}

const fonteFast: FonteUsuarios = {
  async autenticar(usuario, senha) {
    let linhas: LinhaPessoa[];
    try {
      const pool = await obterPool();
      const r = await pool.request()
        .input("ramo", sql.VarChar(40), "FUNCIONÁRIO")
        .input("usuario", sql.VarChar(100), usuario.trim())
        .query<LinhaPessoa>(SQL_PESSOA);
      linhas = r.recordset;
    } catch (erro) {
      // Falha de banco não conta como senha errada; o detalhe fica só no log do servidor.
      console.error("[login garçom] falha ao consultar o FAST:", erro);
      throw new ErroLogin("Sem conexão com o banco do FAST. Avise o responsável pelo sistema.");
    }
    return conferirFuncionario(linhas, senha);
  },
};

// Contra tentativa e erro: 5 senhas erradas seguidas no mesmo usuário travam por 1 minuto.
const MAX_TENTATIVAS = 5;
const BLOQUEIO_MS = 60_000;
const falhas = new Map<string, { n: number; ate: number }>();

export async function autenticarGarcom(usuario: string, senha: string, agora = Date.now()): Promise<Garcom> {
  const chave = usuario.trim().toLowerCase();
  if (!chave || !senha) throw new ErroLogin("Informe usuário e senha.");
  const f = falhas.get(chave);
  if (f && agora < f.ate) throw new ErroLogin(`Muitas tentativas. Aguarde ${Math.ceil((f.ate - agora) / 1000)} s.`);

  const { modo } = await lerConfig();
  const garcom = await (modo === "fast" ? fonteFast : fonteDemonstracao).autenticar(usuario, senha);
  if (garcom) {
    falhas.delete(chave);
    return garcom;
  }
  const n = (f && agora >= f.ate && f.ate > 0 ? 0 : (f?.n ?? 0)) + 1;
  falhas.set(chave, n >= MAX_TENTATIVAS ? { n: 0, ate: agora + BLOQUEIO_MS } : { n, ate: 0 });
  throw new ErroLogin("Usuário ou senha incorretos.");
}

export function reiniciarTentativas() {
  falhas.clear();
}

// Sessão: dados do garçom + validade, assinados com o segredo do servidor.
export const COOKIE_GARCOM = "fm_garcom";
/** Um turno de trabalho. */
export const DURACAO_SESSAO_GARCOM_S = 12 * 60 * 60;

function assinar(segredo: string, valor: string) {
  return createHmac("sha256", segredo).update(`garcom:${valor}`).digest("base64url");
}

export function criarSessaoGarcom(segredo: string, g: Garcom, agora = Date.now()) {
  const dados = Buffer.from(JSON.stringify({ ...g, exp: agora + DURACAO_SESSAO_GARCOM_S * 1000 })).toString("base64url");
  return `${dados}.${assinar(segredo, dados)}`;
}

export function lerSessaoGarcom(segredo: string, token: string | undefined, agora = Date.now()): Garcom | null {
  if (!token) return null;
  const [dados, assinatura] = token.split(".");
  if (!dados || !assinatura || !iguais(assinar(segredo, dados), assinatura)) return null;
  try {
    const s = JSON.parse(Buffer.from(dados, "base64url").toString("utf8")) as Garcom & { exp: number };
    if (typeof s.exp !== "number" || s.exp < agora || !s.usuario || !s.nome) return null;
    return { usuario: s.usuario, nome: s.nome, ...(typeof s.codigo === "number" ? { codigo: s.codigo } : {}) };
  } catch {
    return null;
  }
}

export const MSG_SESSAO_GARCOM = "Sessão do garçom expirada. Entre novamente.";

/** Garçom logado nesta requisição, ou erro se não houver sessão válida. */
export async function exigirGarcom(): Promise<Garcom> {
  const { segredoSessao } = await lerConfig();
  const g = lerSessaoGarcom(segredoSessao, getCookie(COOKIE_GARCOM));
  if (!g) throw new Error(MSG_SESSAO_GARCOM);
  return g;
}

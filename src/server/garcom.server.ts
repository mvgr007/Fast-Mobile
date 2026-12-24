import { createHmac, timingSafeEqual } from "node:crypto";

import { getCookie } from "@tanstack/react-start/server";

import { waiters } from "@/lib/mock";

import { lerConfig } from "./config.server";

/**
 * Login do garçom. O garçom entra com o MESMO usuário e senha que usa no FAST;
 * o servidor confere e abre uma sessão, e os pedidos saem no nome de quem está
 * logado (o aparelho não escolhe o nome).
 *
 * A conferência fica atrás de `FonteUsuarios`: no modo demonstração usa os
 * garçons de exemplo; no modo FAST vai consultar a tabela de usuários do FAST.
 */

export type Garcom = { usuario: string; nome: string };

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
 * Usuários do FAST. Falta a Insertsoft informar:
 * - em qual tabela ficam os usuários (ou vendedores/atendentes) e seus campos;
 * - como a senha é guardada (texto, criptografia própria do FAST ou hash);
 * - qual nível de acesso libera o uso do FastMobile.
 * Até lá o modo FAST recusa o login com uma mensagem clara.
 */
const fonteFast: FonteUsuarios = {
  async autenticar() {
    throw new ErroLogin("O login com os usuários do FAST ainda não foi ligado ao banco. Use o modo demonstração por enquanto.");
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
    return { usuario: s.usuario, nome: s.nome };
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

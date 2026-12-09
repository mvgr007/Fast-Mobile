import { createHmac, timingSafeEqual } from "node:crypto";

import { conferirSenha, lerConfig } from "./config.server";

/** Sessão de administrador: token assinado em cookie httpOnly, válido por 30 minutos. */

export const COOKIE_ADMIN = "fm_admin";
export const DURACAO_SESSAO_S = 30 * 60;

function assinar(segredo: string, valor: string) {
  return createHmac("sha256", segredo).update(valor).digest("hex");
}

export function criarToken(segredo: string, agora = Date.now()) {
  const expira = String(agora + DURACAO_SESSAO_S * 1000);
  return `${expira}.${assinar(segredo, expira)}`;
}

export function tokenValido(segredo: string, token: string | undefined, agora = Date.now()) {
  if (!token) return false;
  const [expira, assinatura] = token.split(".");
  if (!expira || !assinatura || Number(expira) < agora) return false;
  const esperado = Buffer.from(assinar(segredo, expira), "hex");
  const recebido = Buffer.from(assinatura, "hex");
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido);
}

// Bloqueio simples contra tentativa e erro: 5 erros seguidos travam por 1 minuto.
const MAX_TENTATIVAS = 5;
const BLOQUEIO_MS = 60_000;
let falhas = 0;
let bloqueadoAte = 0;

export type ResultadoSenha = { ok: true } | { ok: false; erro: string };

export async function verificarSenha(senha: string, agora = Date.now()): Promise<ResultadoSenha> {
  if (agora < bloqueadoAte) {
    const s = Math.ceil((bloqueadoAte - agora) / 1000);
    return { ok: false, erro: `Muitas tentativas. Aguarde ${s} s.` };
  }
  const { adminSenhaHash } = await lerConfig();
  if (conferirSenha(senha, adminSenhaHash)) {
    falhas = 0;
    return { ok: true };
  }
  falhas += 1;
  if (falhas >= MAX_TENTATIVAS) {
    falhas = 0;
    bloqueadoAte = agora + BLOQUEIO_MS;
  }
  return { ok: false, erro: "Senha incorreta." };
}

export function reiniciarBloqueio() {
  falhas = 0;
  bloqueadoAte = 0;
}

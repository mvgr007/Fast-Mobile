import { createServerFn } from "@tanstack/react-start";
import { deleteCookie, getCookie, setCookie } from "@tanstack/react-start/server";
import { z } from "zod";

import { lerConfig } from "./config.server";
import {
  COOKIE_GARCOM,
  DURACAO_SESSAO_GARCOM_S,
  ErroLogin,
  autenticarGarcom,
  criarSessaoGarcom,
  lerSessaoGarcom,
} from "./garcom.server";

/** Login do garçom com o usuário e a senha do FAST. */

export const entrarGarcom = createServerFn({ method: "POST" })
  .validator(z.object({ usuario: z.string().max(100), senha: z.string().max(256) }))
  .handler(async ({ data }) => {
    try {
      const garcom = await autenticarGarcom(data.usuario, data.senha);
      const { segredoSessao } = await lerConfig();
      setCookie(COOKIE_GARCOM, criarSessaoGarcom(segredoSessao, garcom), {
        httpOnly: true,
        sameSite: "strict",
        path: "/",
        maxAge: DURACAO_SESSAO_GARCOM_S,
      });
      return { ok: true as const, nome: garcom.nome };
    } catch (e) {
      if (e instanceof ErroLogin) return { ok: false as const, erro: e.message };
      throw e;
    }
  });

export const sairGarcom = createServerFn({ method: "POST" }).handler(async () => {
  deleteCookie(COOKIE_GARCOM, { path: "/" });
  return { ok: true as const };
});

/** Garçom logado neste aparelho, ou null. */
export const obterGarcom = createServerFn({ method: "GET" }).handler(async () => {
  const { segredoSessao } = await lerConfig();
  const g = lerSessaoGarcom(segredoSessao, getCookie(COOKIE_GARCOM));
  return g ? { nome: g.nome } : null;
});

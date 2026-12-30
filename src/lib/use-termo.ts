import { useQuery } from "@tanstack/react-query";

import { NOME_PADRAO, termos } from "./termo";
import { obterNomeAtendimento } from "@/server/admin.functions";

export const CHAVE_NOME_ATENDIMENTO = ["nome-atendimento"] as const;

/**
 * Palavras do atendimento ("Mesa", "Comanda"...) configuradas no servidor.
 * Enquanto carrega, usa "Mesa". Confere de novo a cada minuto e ao voltar para o app.
 */
export function useTermo() {
  const { data } = useQuery({ queryKey: CHAVE_NOME_ATENDIMENTO, queryFn: () => obterNomeAtendimento(), staleTime: 60_000 });
  return termos(data ?? NOME_PADRAO);
}

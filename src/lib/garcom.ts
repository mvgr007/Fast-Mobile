import { useQuery } from "@tanstack/react-query";

import { obterGarcom } from "@/server/garcom.functions";

/** Garçom com sessão aberta no servidor para este aparelho (null = ninguém logado). */
export const CHAVE_GARCOM = ["garcom"] as const;

export function useGarcom() {
  return useQuery({ queryKey: CHAVE_GARCOM, queryFn: () => obterGarcom(), staleTime: 60_000 });
}

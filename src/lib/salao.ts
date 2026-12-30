import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { CHAVE_GARCOM } from "./garcom";
import { registrarErro } from "./logger";
import type { LineItem, MotivoChamado, Salao, Ticket } from "./salao-tipos";
import {
  buscarCardapio,
  buscarSalao,
  buscarServicos,
  chamarAtendimento,
  concluirChamado,
  entregarTicket,
  lancarPedido,
  lancarServicoMesa,
  liberarMesa,
  mudarStatusTicket,
  reiniciarDemo,
  solicitarConta,
} from "@/server/salao.functions";

/**
 * Mesas e pedidos compartilhados por todos os aparelhos, lidos do servidor.
 * Atualiza a cada 3 s para a cozinha e o mapa de mesas verem os pedidos novos.
 */

const CHAVE = ["salao"] as const;
const INTERVALO_MS = 3000;
const VAZIO: Salao = { versao: 0, tables: [], tickets: [], chamados: [], servicos: [] };

export function useSalao() {
  const q = useQuery({
    queryKey: CHAVE,
    queryFn: () => buscarSalao(),
    refetchInterval: INTERVALO_MS,
    refetchIntervalInBackground: false,
  });
  return { ...(q.data ?? VAZIO), carregando: q.isPending, erro: q.isError };
}

/** Produtos e categorias do cardápio (do FAST ou de demonstração). */
export function useCardapio() {
  const q = useQuery({ queryKey: ["cardapio"], queryFn: () => buscarCardapio(), staleTime: 60_000 });
  return {
    produtos: q.data?.produtos ?? [],
    categorias: q.data?.categorias ?? [],
    carregando: q.isPending,
    erro: q.error ? mensagem(q.error) : null,
  };
}

/** Serviços cadastrados (couvert etc.); mudam pouco, então não ficam no polling de 3 s. */
export function useServicos(ativo = true) {
  const q = useQuery({ queryKey: ["servicos"], queryFn: () => buscarServicos(), enabled: ativo, staleTime: 5 * 60_000 });
  return { servicos: q.data ?? [], carregando: q.isPending && ativo, erro: q.error ? mensagem(q.error) : null };
}

/** Id do pedido gerado no aparelho; não usa crypto.randomUUID porque ele não existe em http:// pela rede local. */
export function novoPedidoId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function mensagem(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

export function useAcoesSalao() {
  const qc = useQueryClient();
  const aoMudar = (s: Salao) => qc.setQueryData(CHAVE, s);
  const opcoes = <T,>(fn: (v: T) => Promise<Salao>) => ({
    mutationFn: fn,
    onSuccess: aoMudar,
    onError: (e: unknown) => {
      const msg = mensagem(e);
      // Falha de rede (servidor fora do ar) vai para o log; erro de regra só avisa.
      if (e instanceof TypeError) registrarErro("REDE_CONECTOR_OFFLINE", msg);
      else toast.error(msg);
      void qc.invalidateQueries({ queryKey: CHAVE });
      // Sessão vencida: a tela do garçom confere de novo e volta para o login.
      if (msg.includes("Sessão do garçom")) void qc.invalidateQueries({ queryKey: CHAVE_GARCOM });
    },
  });

  const enviar = useMutation(
    opcoes((v: { pedidoId: string; tableId: number; origem: "garcom" | "autoatendimento"; itens: Omit<LineItem, "uid">[] }) => lancarPedido({ data: v })),
  );
  const servico = useMutation(
    opcoes((v: { lancamentoId: string; tableId: number; servicoId: string; qty: number }) => lancarServicoMesa({ data: v })),
  );
  const ticket = useMutation(opcoes((v: { ticketId: string; status: Exclude<Ticket["status"], "entregue"> }) => mudarStatusTicket({ data: v })));
  const entregar = useMutation(opcoes((ticketId: string) => entregarTicket({ data: { ticketId } })));
  const conta = useMutation(opcoes((tableId: number) => solicitarConta({ data: { tableId } })));
  const fechar = useMutation(opcoes((tableId: number) => liberarMesa({ data: { tableId } })));
  const reiniciar = useMutation(opcoes(() => reiniciarDemo()));
  const chamar = useMutation(opcoes((v: { tableId: number; motivo: MotivoChamado }) => chamarAtendimento({ data: v })));
  const atender = useMutation(opcoes((chamadoId: string) => concluirChamado({ data: { chamadoId } })));

  // Devolvem true/false em vez de lançar: o erro já foi avisado em onError.
  const ok = <T,>(fn: (v: T) => Promise<unknown>) => async (v: T) => {
    try { await fn(v); return true; } catch { return false; }
  };

  return {
    enviarPedido: ok(enviar.mutateAsync),
    enviando: enviar.isPending,
    lancarServico: ok(servico.mutateAsync),
    lancandoServico: servico.isPending,
    mudarTicket: ticket.mutate,
    marcarEntregue: entregar.mutate,
    pedirConta: ok(conta.mutateAsync),
    fecharMesa: ok(fechar.mutateAsync),
    reiniciarDemo: () => reiniciar.mutate(),
    chamarGarcom: ok(chamar.mutateAsync),
    chamando: chamar.isPending,
    atenderChamado: atender.mutate,
  };
}

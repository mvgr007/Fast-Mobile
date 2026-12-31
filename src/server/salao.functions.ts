import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { lerConfig } from "./config.server";
import { exigirGarcom } from "./garcom.server";
import { obterCardapio } from "./produtos.server";
import { listarServicos } from "./servicos.server";
import {
  atenderChamado,
  atualizarTicket,
  chamarGarcom,
  enviarPedido,
  fecharMesa,
  lancarServico,
  marcarEntregue,
  obterSalao,
  pedirConta,
  reiniciarDemonstracao,
} from "./salao.server";

/** Funções de servidor do salão, chamadas pelas telas de garçom, cozinha e autoatendimento. */

const mesaSchema = z.number().int().min(1).max(9999);

const itemSchema = z.object({
  productId: z.string().min(1).max(64),
  name: z.string().min(1).max(200),
  qty: z.number().int().min(1).max(999),
  unit: z.number().min(0).max(1_000_000),
  addons: z.array(z.string().max(200)).max(50),
  notes: z.string().max(500),
});

export const buscarSalao = createServerFn({ method: "GET" }).handler(() => obterSalao());

/** Cardápio para o garçom e para o tablet de autoatendimento (que não tem sessão). */
export const buscarCardapio = createServerFn({ method: "GET" }).handler(() => obterCardapio());

export const lancarPedido = createServerFn({ method: "POST" })
  .validator(
    z.object({
      pedidoId: z.string().min(8).max(64),
      tableId: mesaSchema,
      /** Pedido do garçom sai no nome de quem está logado; o do tablet, como "Autoatendimento". */
      origem: z.enum(["garcom", "autoatendimento"]),
      itens: z.array(itemSchema).min(1).max(200),
    }),
  )
  .handler(async ({ data }) => {
    if (data.origem === "autoatendimento") return enviarPedido(data.pedidoId, data.tableId, "Autoatendimento", data.itens);
    const g = await exigirGarcom();
    return enviarPedido(data.pedidoId, data.tableId, g.nome, data.itens, { codigo: g.codigo, usuario: g.usuario });
  });

/** Cadastro de serviços (couvert etc.) para o garçom escolher. */
export const buscarServicos = createServerFn({ method: "GET" }).handler(async () => {
  await exigirGarcom();
  return listarServicos();
});

export const lancarServicoMesa = createServerFn({ method: "POST" })
  .validator(
    z.object({
      lancamentoId: z.string().min(8).max(64),
      tableId: mesaSchema,
      servicoId: z.string().min(1).max(64),
      qty: z.number().int().min(1).max(999),
    }),
  )
  .handler(async ({ data }) => {
    const { nome } = await exigirGarcom();
    return lancarServico(data.lancamentoId, data.tableId, nome, data.servicoId, data.qty);
  });

export const mudarStatusTicket = createServerFn({ method: "POST" })
  .validator(z.object({ ticketId: z.string().min(1).max(64), status: z.enum(["novo", "preparando", "pronto"]) }))
  .handler(({ data }) => atualizarTicket(data.ticketId, data.status));

export const entregarTicket = createServerFn({ method: "POST" })
  .validator(z.object({ ticketId: z.string().min(1).max(64) }))
  .handler(async ({ data }) => marcarEntregue(data.ticketId, (await exigirGarcom()).nome));

export const solicitarConta = createServerFn({ method: "POST" })
  .validator(z.object({ tableId: mesaSchema }))
  .handler(async ({ data }) => {
    await exigirGarcom();
    return pedirConta(data.tableId);
  });

export const liberarMesa = createServerFn({ method: "POST" })
  .validator(z.object({ tableId: mesaSchema }))
  .handler(async ({ data }) => {
    await exigirGarcom();
    return fecharMesa(data.tableId);
  });

export const chamarAtendimento = createServerFn({ method: "POST" })
  .validator(z.object({ tableId: mesaSchema, motivo: z.enum(["atendimento", "conta"]) }))
  .handler(({ data }) => chamarGarcom(data.tableId, data.motivo));

export const concluirChamado = createServerFn({ method: "POST" })
  .validator(z.object({ chamadoId: z.string().min(1).max(64) }))
  .handler(async ({ data }) => {
    await exigirGarcom();
    return atenderChamado(data.chamadoId);
  });

export const reiniciarDemo = createServerFn({ method: "POST" }).handler(async () => {
  const { modo } = await lerConfig();
  if (modo !== "demo") throw new Error("Reiniciar só é permitido no modo demonstração.");
  return reiniciarDemonstracao();
});

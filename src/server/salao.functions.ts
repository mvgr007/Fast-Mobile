import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { lerConfig } from "./config.server";
import {
  atenderChamado,
  atualizarTicket,
  chamarGarcom,
  enviarPedido,
  fecharMesa,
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

export const lancarPedido = createServerFn({ method: "POST" })
  .validator(
    z.object({
      pedidoId: z.string().min(8).max(64),
      tableId: mesaSchema,
      waiter: z.string().min(1).max(100),
      itens: z.array(itemSchema).min(1).max(200),
    }),
  )
  .handler(({ data }) => enviarPedido(data.pedidoId, data.tableId, data.waiter, data.itens));

export const mudarStatusTicket = createServerFn({ method: "POST" })
  .validator(z.object({ ticketId: z.string().min(1).max(64), status: z.enum(["novo", "preparando", "pronto"]) }))
  .handler(({ data }) => atualizarTicket(data.ticketId, data.status));

export const solicitarConta = createServerFn({ method: "POST" })
  .validator(z.object({ tableId: mesaSchema }))
  .handler(({ data }) => pedirConta(data.tableId));

export const liberarMesa = createServerFn({ method: "POST" })
  .validator(z.object({ tableId: mesaSchema }))
  .handler(({ data }) => fecharMesa(data.tableId));

export const chamarAtendimento = createServerFn({ method: "POST" })
  .validator(z.object({ tableId: mesaSchema, motivo: z.enum(["atendimento", "conta"]) }))
  .handler(({ data }) => chamarGarcom(data.tableId, data.motivo));

export const concluirChamado = createServerFn({ method: "POST" })
  .validator(z.object({ chamadoId: z.string().min(1).max(64) }))
  .handler(({ data }) => atenderChamado(data.chamadoId));

export const reiniciarDemo = createServerFn({ method: "POST" }).handler(async () => {
  const { modo } = await lerConfig();
  if (modo !== "demo") throw new Error("Reiniciar só é permitido no modo demonstração.");
  return reiniciarDemonstracao();
});

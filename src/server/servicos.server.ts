import { servicosDemo } from "@/lib/mock";
import type { Servico } from "@/lib/salao-tipos";

import { lerConfig } from "./config.server";

/**
 * Cadastro de serviços (couvert, couvert artístico...) que o garçom pode lançar na mesa.
 * No modo demonstração usa uma lista de exemplo; no modo FAST vai ler a tabela de
 * serviços do FAST (D38), cujos campos a Insertsoft ainda vai confirmar.
 */

export class ErroServicos extends Error {}

type FonteServicos = { listar(): Promise<Servico[]> };

const fonteDemonstracao: FonteServicos = {
  listar: async () => servicosDemo,
};

const fonteFast: FonteServicos = {
  listar: async () => {
    throw new ErroServicos("A lista de serviços do FAST ainda não foi ligada ao banco. Use o modo demonstração por enquanto.");
  },
};

export async function listarServicos(): Promise<Servico[]> {
  const { modo } = await lerConfig();
  return (modo === "fast" ? fonteFast : fonteDemonstracao).listar();
}

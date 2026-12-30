import { servicosDemo } from "@/lib/mock";
import type { Servico } from "@/lib/salao-tipos";

import { lerConfig } from "./config.server";
import { explicarErro, obterPool } from "./fast-db.server";

/**
 * Cadastro de serviços (couvert, couvert artístico...) que o garçom pode lançar na mesa.
 * No modo demonstração usa uma lista de exemplo; no modo FAST lê D38_SERVICOS_CONTAS.
 */

export class ErroServicos extends Error {}

/** Linha de D38_SERVICOS_CONTAS com os campos que o FastMobile usa ou mostra na conferência. */
export type LinhaD38 = {
  D38_CODIGO: number;
  D38_NOME: string;
  D38_VALOR: number | null;
  D38_OBS: string | null;
  D38_TIPO: string;
  D38_TIPO_VALOR: string | null;
  D38_HABILITA_SERVICO: string | null;
  D38_LANCTO_AUTOMATICO: string;
  D38_QTDE_PADRAO: number | null;
};

// Só leitura. D38_IMAGEM (varbinary) fica de fora para não trafegar imagens à toa.
const SQL_SERVICOS = `
  SELECT D38_CODIGO, D38_NOME, D38_VALOR, D38_OBS, D38_TIPO, D38_TIPO_VALOR,
         D38_HABILITA_SERVICO, D38_LANCTO_AUTOMATICO, D38_QTDE_PADRAO
    FROM D38_SERVICOS_CONTAS
   ORDER BY D38_NOME`;

const MAX_DESCRICAO = 120;

export function servicoDaLinha(l: LinhaD38): Servico {
  const obs = l.D38_OBS?.trim() ?? "";
  const qtd = l.D38_QTDE_PADRAO && l.D38_QTDE_PADRAO >= 1 ? Math.round(l.D38_QTDE_PADRAO) : undefined;
  return {
    id: String(l.D38_CODIGO),
    name: l.D38_NOME.trim(),
    price: l.D38_VALOR ?? 0,
    desc: obs ? obs.slice(0, MAX_DESCRICAO) : undefined,
    qtdPadrao: qtd,
  };
}

/** Lê D38_SERVICOS_CONTAS como está no banco, para o lançamento e para a conferência do administrador. */
export async function lerServicosFast(): Promise<LinhaD38[]> {
  try {
    const pool = await obterPool();
    return (await pool.request().query<LinhaD38>(SQL_SERVICOS)).recordset;
  } catch (erro) {
    throw new ErroServicos(`Não foi possível ler os serviços do FAST. ${explicarErro(erro)}`);
  }
}

type FonteServicos = { listar(): Promise<Servico[]> };

const fonteDemonstracao: FonteServicos = {
  listar: async () => servicosDemo,
};

const fonteFast: FonteServicos = {
  // Ainda sem filtro de ativo/tipo: falta a Insertsoft confirmar o significado de
  // D38_TIPO, D38_TIPO_VALOR e D38_HABILITA_SERVICO (a conferência nas Configurações mostra os valores).
  listar: async () => (await lerServicosFast()).filter((l) => l.D38_NOME?.trim()).map(servicoDaLinha),
};

export async function listarServicos(): Promise<Servico[]> {
  const { modo } = await lerConfig();
  return (modo === "fast" ? fonteFast : fonteDemonstracao).listar();
}

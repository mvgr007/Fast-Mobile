import type { NomeAtendimento } from "@/lib/termo";

import { explicarErro, obterPool } from "./fast-db.server";

/**
 * Contas do FAST (D15_CONTAS): as mesas/comandas que aparecem no mapa do FastMobile.
 * O número é o D15_CODIGO, o nome ("COMANDA", "MESA"...) é o D15_NOME e a situação
 * ("Disponível", "Em Uso") é o D15_STATUS. A abertura em uso (hora, quem abriu) fica em
 * D5_AUXILIAR_CONTAS, na linha cujo D5_CODIGO é o D15_CODIGO_LANCTO da conta.
 * Sempre o centro de custo principal (D59_CODIGO = 1), como a Insertsoft definiu.
 */

export const CENTRO_DE_CUSTO = 1;

export class ErroContas extends Error {}

export type LinhaConta = {
  D15_CODIGO: number;
  D59_CODIGO: number;
  D15_NOME: string;
  D15_STATUS: string;
  D5_DT_ABERTURA?: Date | null;
  D5_USUARIO_ABERTURA?: string | null;
};

/**
 * Conta do FAST como o mapa precisa: número, se está em uso, se aceita lançamentos
 * e o D15_STATUS como o FAST escreve ("Reservado", "Aguardando Fechamento"...).
 */
export type ContaFast = {
  id: number;
  emUso: boolean;
  lancavel: boolean;
  situacao: string;
  abertaEm?: number | undefined;
  abertaPor?: string | undefined;
};

const SQL_CONTAS = `
  SELECT c.D15_CODIGO, c.D59_CODIGO, c.D15_NOME, c.D15_STATUS, a.D5_DT_ABERTURA, a.D5_USUARIO_ABERTURA
    FROM D15_CONTAS c
    LEFT JOIN D5_AUXILIAR_CONTAS a
      ON a.D15_CODIGO = c.D15_CODIGO AND a.D59_CODIGO = c.D59_CODIGO
     AND a.D5_CODIGO = c.D15_CODIGO_LANCTO AND a.D5_DT_FECHAMENTO IS NULL
   WHERE c.D59_CODIGO = ${CENTRO_DE_CUSTO}
   ORDER BY c.D15_CODIGO`;

const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();

/**
 * Status de D15_STATUS: Disponível, Em Uso, Reservado, Bloqueado, Vinculado,
 * Aguardando Fechamento e Inativo. Como o FastMobile grava no orçamento (D46) e não em D16,
 * a Insertsoft liberou lançar em "Disponível" e "Em Uso"; qualquer outro status bloqueia.
 */
export const STATUS_QUE_ACEITAM_LANCAMENTO = ["Disponível", "Em Uso"] as const;
const LANCAVEIS = new Set(STATUS_QUE_ACEITAM_LANCAMENTO.map(semAcento));

export function contaEmUso(status: string) {
  return semAcento(status) === "EM USO";
}

export function contaAceitaLancamento(status: string) {
  return LANCAVEIS.has(semAcento(status));
}

export function contasDasLinhas(linhas: LinhaConta[]): ContaFast[] {
  // D15_CODIGO repetido em outro D59_CODIGO (ainda não visto): fica o primeiro.
  const vistos = new Set<number>();
  const contas: ContaFast[] = [];
  for (const l of linhas) {
    if (vistos.has(l.D15_CODIGO)) continue;
    vistos.add(l.D15_CODIGO);
    const situacao = l.D15_STATUS?.trim() || "Sem status";
    const emUso = contaEmUso(situacao);
    const lancavel = contaAceitaLancamento(situacao);
    // Hora e usuário da abertura (D5) valem para qualquer conta que não esteja livre.
    const aberta = semAcento(situacao) !== "DISPONIVEL";
    const abertura = aberta && l.D5_DT_ABERTURA ? new Date(l.D5_DT_ABERTURA).getTime() : undefined;
    const quem = aberta ? l.D5_USUARIO_ABERTURA?.trim() || undefined : undefined;
    contas.push({ id: l.D15_CODIGO, emUso, lancavel, situacao, ...(abertura ? { abertaEm: abertura } : {}), ...(quem ? { abertaPor: quem } : {}) });
  }
  return contas;
}

const capitalizar = (t: string) =>
  t.toLocaleLowerCase("pt-BR").replace(/(^|\s)(\p{L})/gu, (_, espaco: string, letra: string) => espaco + letra.toLocaleUpperCase("pt-BR"));

function plural(palavra: string) {
  if (/ão$/i.test(palavra)) return palavra.replace(/ão$/i, "ões");
  if (/[aeiou]$/i.test(palavra)) return `${palavra}s`;
  if (/[rsz]$/i.test(palavra)) return `${palavra}es`;
  if (/l$/i.test(palavra)) return palavra.replace(/l$/i, "is");
  return `${palavra}s`;
}

/**
 * Nome do atendimento a partir das contas: o D15_NOME mais usado ("COMANDA" → "Comanda").
 * Gênero pela última letra da primeira palavra (comanda, mesa, ficha: "a"; cartão: "o").
 */
export function nomeDasContas(linhas: LinhaConta[]): NomeAtendimento | null {
  const contagem = new Map<string, number>();
  for (const l of linhas) {
    const n = l.D15_NOME?.trim();
    if (n) contagem.set(n, (contagem.get(n) ?? 0) + 1);
  }
  const maisUsado = [...contagem.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!maisUsado) return null;
  // A primeira palavra manda no plural e no gênero: "Comanda" → "Comandas", "Mesa Vip" → "Mesas Vip".
  const [primeira = "", ...resto] = capitalizar(maisUsado).split(" ");
  return { singular: [primeira, ...resto].join(" "), plural: [plural(primeira), ...resto].join(" "), feminino: /a$/i.test(primeira) };
}

// Todos os aparelhos consultam o salão a cada 3 s; o banco é lido no máximo uma vez nesse intervalo.
const VALIDADE_MS = 3000;
let cache: { ate: number; linhas: Promise<LinhaConta[]> } | undefined;

export async function lerContasFast(agora = Date.now()): Promise<LinhaConta[]> {
  if (!cache || cache.ate < agora) {
    const linhas = (async () => {
      try {
        const pool = await obterPool();
        return (await pool.request().query<LinhaConta>(SQL_CONTAS)).recordset;
      } catch (erro) {
        throw new ErroContas(`Não foi possível ler as contas do FAST. ${explicarErro(erro)}`);
      }
    })();
    cache = { ate: agora + VALIDADE_MS, linhas };
    linhas.catch(() => { if (cache?.linhas === linhas) cache = undefined; });
  }
  return cache.linhas;
}

export function descartarContas() {
  cache = undefined;
}

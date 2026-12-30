import sql from "mssql";

import { explicarErro, obterPool } from "./fast-db.server";

/**
 * Figuras dos produtos (D94_PRODUTOS_FIGURAS). Um produto pode ter várias; a principal é a
 * primeira cadastrada, a de menor D94_CODIGO (regra da Insertsoft). A imagem fica no próprio
 * banco (D94_FIGURA, varbinary) e o servidor a entrega em /figura/<código do produto>.
 */

/** Figura principal de cada produto, sem a imagem: só o que o cardápio precisa para montar o endereço. */
export type FiguraPrincipal = { D9_CODIGO: string; D94_CODIGO: number; D94_DT_IMAGEM: Date | null; bytes: number | null; D94_FIGURA_LINK: string | null };

const SQL_PRINCIPAIS = `
  SELECT f.D9_CODIGO, f.D94_CODIGO, f.D94_DT_IMAGEM, DATALENGTH(f.D94_FIGURA) AS bytes, f.D94_FIGURA_LINK
    FROM D94_PRODUTOS_FIGURAS f
   WHERE f.D94_CODIGO = (SELECT MIN(x.D94_CODIGO) FROM D94_PRODUTOS_FIGURAS x WHERE x.D9_CODIGO = f.D9_CODIGO)`;

const SQL_FIGURA = `
  SELECT TOP 1 D94_CODIGO, D94_FIGURA
    FROM D94_PRODUTOS_FIGURAS
   WHERE D9_CODIGO = @codigo
   ORDER BY D94_CODIGO`;

/** Maior imagem que o servidor repassa aos aparelhos (as do FAST têm poucos KB). */
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Endereço da figura principal de cada produto. A versão (código + data da imagem) vai no
 * endereço para os aparelhos buscarem de novo quando a figura for trocada no FAST.
 * Sem imagem no banco, mas com link (D94_FIGURA_LINK), usa o link.
 */
export function enderecosDasFiguras(linhas: FiguraPrincipal[]): Map<string, string> {
  const enderecos = new Map<string, string>();
  for (const l of linhas) {
    const codigo = l.D9_CODIGO?.trim();
    if (!codigo) continue;
    if (l.bytes && l.bytes > 0 && l.bytes <= MAX_BYTES) {
      const versao = `${l.D94_CODIGO}-${l.D94_DT_IMAGEM ? new Date(l.D94_DT_IMAGEM).getTime() : 0}`;
      enderecos.set(codigo, `/figura/${encodeURIComponent(codigo)}?v=${versao}`);
    } else if (/^https?:\/\//i.test(l.D94_FIGURA_LINK?.trim() ?? "")) {
      enderecos.set(codigo, l.D94_FIGURA_LINK!.trim());
    }
  }
  return enderecos;
}

export async function lerFigurasPrincipais(): Promise<Map<string, string>> {
  const pool = await obterPool();
  return enderecosDasFiguras((await pool.request().query<FiguraPrincipal>(SQL_PRINCIPAIS)).recordset);
}

/** Tipo da imagem pelos primeiros bytes (o FAST não guarda o formato). */
export function tipoDaImagem(b: Uint8Array): string | null {
  const comeca = (...sig: number[]) => sig.every((x, i) => b[i] === x);
  if (comeca(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (comeca(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (comeca(0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (comeca(0x42, 0x4d)) return "image/bmp";
  if (comeca(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

export type Figura = { tipo: string; dados: Buffer };

// Figuras já lidas, para não ir ao banco a cada aparelho que abre o cardápio.
const VALIDADE_MS = 10 * 60_000;
const MAX_GUARDADAS = 300;
const guardadas = new Map<string, { ate: number; figura: Figura | null }>();

/** Figura principal do produto (TOP 1 por D94_CODIGO), ou null se não houver uma imagem válida. */
export async function lerFigura(codigo: string, agora = Date.now()): Promise<Figura | null> {
  const guardada = guardadas.get(codigo);
  if (guardada && guardada.ate > agora) return guardada.figura;
  let figura: Figura | null = null;
  try {
    const pool = await obterPool();
    const linha = (await pool.request().input("codigo", sql.VarChar(16), codigo).query<{ D94_FIGURA: Buffer | null }>(SQL_FIGURA)).recordset[0];
    const dados = linha?.D94_FIGURA;
    const tipo = dados && dados.length <= MAX_BYTES ? tipoDaImagem(dados) : null;
    if (dados && tipo) figura = { tipo, dados };
  } catch (erro) {
    throw new Error(`Não foi possível ler a figura do produto ${codigo}. ${explicarErro(erro)}`);
  }
  if (guardadas.size >= MAX_GUARDADAS) guardadas.delete(guardadas.keys().next().value!);
  guardadas.set(codigo, { ate: agora + VALIDADE_MS, figura });
  return figura;
}

export function descartarFiguras() {
  guardadas.clear();
}

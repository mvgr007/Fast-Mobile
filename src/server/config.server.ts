import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { NOME_PADRAO, type NomeAtendimento } from "@/lib/termo";

/**
 * Configuração do servidor FastMobile, gravada em data/config.json.
 * Equivale à seção [SISTEMA] do CONFIG.INI do FAST: fica só no servidor e
 * nunca é enviada inteira ao navegador (contém a senha do banco).
 */

export type ModoDados = "demo" | "fast";

export type ConexaoFast = {
  /** IP ou nome do computador onde está o SQL Server do FAST. */
  servidor: string;
  /** Instância nomeada (ex.: SQLEXPRESS). Vazio = instância padrão, usa a porta. */
  instancia: string;
  porta: number;
  banco: string;
  usuario: string;
  senha: string;
  /** Força TLS na conexão. Servidores antigos do FAST normalmente não suportam. */
  criptografar: boolean;
};

export type ConfigServidor = {
  versao: 1;
  modo: ModoDados;
  conexao: ConexaoFast;
  adminSenhaHash: string;
  segredoSessao: string;
  /** "Mesa", "Comanda"...: como a loja chama o atendimento. */
  nomeAtendimento: NomeAtendimento;
  /**
   * Gravação dos pedidos no Orçamento do FAST (D46/D47). Desligada até a Insertsoft confirmar
   * os campos que faltam; `d66Codigo` (moeda do lançamento) é obrigatório para ligar.
   */
  orcamento: ConfigOrcamento;
};

export type ConfigOrcamento = { gravar: boolean; d66Codigo: number | null };

const ORCAMENTO_PADRAO: ConfigOrcamento = { gravar: false, d66Codigo: null };

export const SENHA_ADMIN_PADRAO = "0000";

const CONEXAO_PADRAO: ConexaoFast = {
  servidor: "",
  instancia: "",
  porta: 1433,
  banco: "",
  usuario: "",
  senha: "",
  criptografar: false,
};

export function pastaDados() {
  return process.env["FASTMOBILE_DATA_DIR"] ?? path.join(process.cwd(), "data");
}

function arquivoConfig() {
  return path.join(pastaDados(), "config.json");
}

export function gerarHashSenha(senha: string) {
  const sal = randomBytes(16);
  const hash = scryptSync(senha, sal, 32);
  return `scrypt$${sal.toString("hex")}$${hash.toString("hex")}`;
}

export function conferirSenha(senha: string, armazenado: string) {
  const [alg, salHex, hashHex] = armazenado.split("$");
  if (alg !== "scrypt" || !salHex || !hashHex) return false;
  const esperado = Buffer.from(hashHex, "hex");
  const calculado = scryptSync(senha, Buffer.from(salHex, "hex"), esperado.length);
  return timingSafeEqual(calculado, esperado);
}

function configInicial(): ConfigServidor {
  return {
    versao: 1,
    modo: "demo",
    conexao: { ...CONEXAO_PADRAO },
    adminSenhaHash: gerarHashSenha(SENHA_ADMIN_PADRAO),
    segredoSessao: randomBytes(32).toString("hex"),
    nomeAtendimento: { ...NOME_PADRAO },
    orcamento: { ...ORCAMENTO_PADRAO },
  };
}

let cache: ConfigServidor | undefined;

export async function lerConfig(): Promise<ConfigServidor> {
  if (cache) return cache;
  try {
    const bruto = JSON.parse(await readFile(arquivoConfig(), "utf8")) as Partial<ConfigServidor>;
    const base = configInicial();
    cache = {
      ...base,
      ...bruto,
      versao: 1,
      conexao: { ...CONEXAO_PADRAO, ...bruto.conexao },
      nomeAtendimento: { ...NOME_PADRAO, ...bruto.nomeAtendimento },
      orcamento: { ...ORCAMENTO_PADRAO, ...bruto.orcamento },
      // Campo apagado ou deixado vazio volta ao padrão (senha 0000 / novo segredo).
      adminSenhaHash: bruto.adminSenhaHash || base.adminSenhaHash,
      segredoSessao: bruto.segredoSessao || base.segredoSessao,
    };
    // Arquivo editado à mão sem hash ou segredo: completa e regrava.
    if (!bruto.adminSenhaHash || !bruto.segredoSessao) await gravarConfig(cache);
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code !== "ENOENT") throw erro;
    cache = configInicial();
    await gravarConfig(cache);
  }
  return cache;
}

export async function gravarConfig(config: ConfigServidor) {
  await mkdir(pastaDados(), { recursive: true });
  const destino = arquivoConfig();
  const temporario = `${destino}.tmp`;
  await writeFile(temporario, JSON.stringify(config, null, 2), { encoding: "utf8", mode: 0o600 });
  await rename(temporario, destino);
  cache = config;
}

export async function atualizarConfig(alterar: (atual: ConfigServidor) => ConfigServidor) {
  const novo = alterar(await lerConfig());
  await gravarConfig(novo);
  return novo;
}

/** Descrição do servidor sem dados sensíveis, para exibir na tela. */
export function descreverServidor(c: ConexaoFast) {
  if (!c.servidor) return "";
  return c.instancia ? `${c.servidor}\\${c.instancia}` : `${c.servidor}:${c.porta}`;
}

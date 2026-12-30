import sql from "mssql";

import { lerConfig, type ConexaoFast } from "./config.server";

/**
 * Acesso ao SQL Server do Insertsoft FAST. O FastMobile se conecta como mais
 * um cliente do FAST, usando os parâmetros gravados em data/config.json.
 */

export function montarConfigMssql(c: ConexaoFast): sql.config {
  return {
    server: c.servidor.trim(),
    // Instância nomeada usa o SQL Server Browser (UDP 1434) e ignora a porta.
    ...(c.instancia.trim() ? {} : { port: c.porta }),
    database: c.banco.trim(),
    user: c.usuario.trim(),
    password: c.senha,
    connectionTimeout: 8000,
    requestTimeout: 15000,
    pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
    options: {
      ...(c.instancia.trim() ? { instanceName: c.instancia.trim() } : {}),
      encrypt: c.criptografar,
      // Na rede local o SQL Server costuma usar certificado autoassinado.
      trustServerCertificate: true,
      // Instalações antigas do FAST (SQL Server 2005/2008/2012) só falam TLS 1.0/1.1. O OpenSSL 3 do
      // Node recusa esses protocolos mesmo com minVersion, a não ser com SECLEVEL=0; sem isso o
      // servidor fecha a conexão ("socket hang up") e o SSMS, que usa o TLS do Windows, conecta.
      // Vale só para a conexão com o banco do FAST.
      cryptoCredentialsDetails: { minVersion: "TLSv1", ciphers: "DEFAULT:@SECLEVEL=0" },
      enableArithAbort: true,
      // O FAST grava datas no horário local (datetime sem fuso); sem isto o driver as leria como UTC.
      useUTC: false,
    },
  };
}

export function validarConexao(c: ConexaoFast): string | null {
  if (!c.servidor.trim()) return "Informe o IP ou nome do servidor do banco.";
  if (!c.banco.trim()) return "Informe o nome do banco de dados do FAST.";
  if (!c.usuario.trim()) return "Informe o usuário do SQL Server.";
  if (!c.instancia.trim() && !(c.porta > 0 && c.porta < 65536)) return "Porta inválida.";
  return null;
}

export type ResultadoTeste =
  | { ok: true; versao: string; banco: string; tabelas: number; tempoMs: number }
  | { ok: false; erro: string };

export async function testarConexao(c: ConexaoFast): Promise<ResultadoTeste> {
  const invalido = validarConexao(c);
  if (invalido) return { ok: false, erro: invalido };
  const inicio = Date.now();
  const pool = new sql.ConnectionPool(montarConfigMssql(c));
  try {
    await pool.connect();
    const r = await pool.request().query<{ versao: string; banco: string; tabelas: number }>(
      `SELECT CAST(SERVERPROPERTY('ProductVersion') AS varchar(32)) + ' ' +
              CAST(SERVERPROPERTY('Edition') AS varchar(128)) AS versao,
              DB_NAME() AS banco,
              (SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE') AS tabelas`,
    );
    const linha = r.recordset[0];
    return {
      ok: true,
      versao: linha?.versao ?? "?",
      banco: linha?.banco ?? c.banco,
      tabelas: linha?.tabelas ?? 0,
      tempoMs: Date.now() - inicio,
    };
  } catch (erro) {
    return { ok: false, erro: explicarErro(erro) };
  } finally {
    await pool.close().catch(() => {});
  }
}

/** Traduz os erros mais comuns do driver para orientar quem está configurando. */
export function explicarErro(erro: unknown): string {
  const e = erro as { code?: string; message?: string; originalError?: { message?: string } };
  const msg = e.originalError?.message ?? e.message ?? String(erro);
  if (e.code === "ELOGIN") return `Usuário ou senha do SQL Server recusados. (${msg})`;
  if (e.code === "ETIMEOUT") return `O servidor não respondeu a tempo. Confira o IP, a porta/instância e o firewall. (${msg})`;
  if (e.code === "ESOCKET") return `Não foi possível abrir conexão com o servidor. Confira o IP, a porta e se o TCP/IP está habilitado no SQL Server. (${msg})`;
  if (e.code === "EINSTLOOKUP") return `Instância não encontrada. Confira o nome e se o serviço SQL Server Browser está ativo. (${msg})`;
  return msg;
}

let poolAtual: { chave: string; pool: Promise<sql.ConnectionPool> } | undefined;

/** Pool compartilhado para as consultas do app. Recriado quando a configuração muda. */
export async function obterPool(): Promise<sql.ConnectionPool> {
  const { conexao } = await lerConfig();
  const chave = JSON.stringify(conexao);
  if (poolAtual?.chave !== chave) {
    await fecharPool();
    const pool = new sql.ConnectionPool(montarConfigMssql(conexao));
    const conectando = pool.connect();
    poolAtual = { chave, pool: conectando };
    conectando.catch(() => {
      if (poolAtual?.pool === conectando) poolAtual = undefined;
    });
  }
  return poolAtual!.pool;
}

export async function fecharPool() {
  const anterior = poolAtual;
  poolAtual = undefined;
  if (anterior) await anterior.pool.then((p) => p.close()).catch(() => {});
}

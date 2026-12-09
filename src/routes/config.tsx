import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, CheckCircle2, Database, KeyRound, Loader2, Lock, LogOut, Tablet } from "lucide-react";
import { toast } from "sonner";

import { useStore } from "@/lib/store";
import { registrarErro } from "@/lib/logger";
import {
  alterarSenhaAdmin,
  entrarAdmin,
  obterConfigConexao,
  sairAdmin,
  salvarConfigConexao,
  testarConexaoFast,
} from "@/server/admin.functions";

export const Route = createFileRoute("/config")({
  head: () => ({
    meta: [
      { title: "FAST Mobile — Configurações" },
      { name: "description", content: "Conexão com o banco de dados do FAST e configuração deste aparelho." },
    ],
  }),
  component: ConfigPage,
});

type ConfigConexao = Awaited<ReturnType<typeof obterConfigConexao>>;
type Form = ConfigConexao["conexao"] & { modo: ConfigConexao["modo"] };

const input = "mt-1 w-full rounded-xl border border-border bg-background px-4 py-3 text-lg disabled:opacity-50";
const card = "rounded-2xl border border-border bg-card p-6";

function mensagem(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

function ConfigPage() {
  const [carregado, setCarregado] = useState<ConfigConexao | null>(null);
  const [verificando, setVerificando] = useState(true);

  const carregar = async () => {
    try {
      setCarregado(await obterConfigConexao());
    } catch {
      setCarregado(null);
    } finally {
      setVerificando(false);
    }
  };

  // Se ainda houver sessão de admin válida, entra direto.
  useEffect(() => { void carregar(); }, []);

  return (
    <div className="min-h-screen bg-background p-4 text-foreground">
      <div className="mx-auto max-w-lg">
        <Link to="/" className="mb-6 inline-flex items-center gap-2 text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Voltar</Link>
        <h1 className="font-display text-3xl font-bold">Configurações</h1>
        {verificando ? (
          <Loader2 className="mt-8 h-6 w-6 animate-spin text-muted-foreground" />
        ) : carregado ? (
          <Painel inicial={carregado} aoSair={() => setCarregado(null)} aoExpirar={() => setCarregado(null)} />
        ) : (
          <Login aoEntrar={carregar} />
        )}
      </div>
    </div>
  );
}

function Login({ aoEntrar }: { aoEntrar: () => Promise<void> }) {
  const [senha, setSenha] = useState("");
  const [enviando, setEnviando] = useState(false);

  const entrar = async (e: FormEvent) => {
    e.preventDefault();
    setEnviando(true);
    try {
      const r = await entrarAdmin({ data: { senha } });
      if (r.ok) { await aoEntrar(); return; }
      registrarErro("OP_SENHA_ADMIN", "Tela de configurações", { silencioso: true });
      toast.error(r.erro);
      setSenha("");
    } catch (e) {
      registrarErro("REDE_CONECTOR_OFFLINE", mensagem(e));
    } finally { setEnviando(false); }
  };

  return (
    <div className={`mt-6 ${card}`}>
      <Lock className="h-8 w-8 text-primary" />
      <p className="mt-3 text-muted-foreground">Área protegida. Digite a senha do administrador do FastMobile.</p>
      <form onSubmit={entrar} className="mt-4 flex gap-2">
        <input type="password" autoFocus value={senha} onChange={(e) => setSenha(e.target.value)} className={input + " mt-0"} placeholder="Senha" />
        <button disabled={!senha || enviando} className="rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-50">
          {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Entrar"}
        </button>
      </form>
    </div>
  );
}

function Painel({ inicial, aoSair, aoExpirar }: { inicial: ConfigConexao; aoSair: () => void; aoExpirar: () => void }) {
  const [form, setForm] = useState<Form>({ ...inicial.conexao, modo: inicial.modo });
  const [temSenhaBanco, setTemSenhaBanco] = useState(inicial.temSenhaBanco);
  const [testando, setTestando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);
  const kioskTable = useStore((s) => s.config.kioskTable);
  const setConfig = useStore((s) => s.setConfig);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setForm((f) => ({ ...f, [k]: v })); setResultado(null); };
  const usaFast = form.modo === "fast";
  const { modo, ...conexao } = form;

  const tratarFalha = (e: unknown) => {
    const msg = mensagem(e);
    if (msg.includes("Sessão de administrador expirada")) { toast.error(msg); aoExpirar(); return; }
    registrarErro("REDE_CONECTOR_OFFLINE", msg);
  };

  const testar = async () => {
    setTestando(true);
    setResultado(null);
    try {
      const r = await testarConexaoFast({ data: conexao });
      if (r.ok) {
        setResultado(`SQL Server ${r.versao} · banco ${r.banco} · ${r.tabelas} tabelas · ${r.tempoMs} ms`);
        toast.success("Conectado ao banco do FAST");
      } else {
        registrarErro("REDE_BANCO_FAST", r.erro, { silencioso: true });
        toast.error("Falha ao conectar no banco do FAST", { description: r.erro, duration: 10000 });
      }
    } catch (e) { tratarFalha(e); } finally { setTestando(false); }
  };

  const salvar = async () => {
    setSalvando(true);
    try {
      const r = await salvarConfigConexao({ data: { modo, conexao } });
      if (!r.ok) { toast.error(r.erro); return; }
      if (conexao.senha) { setTemSenhaBanco(true); set("senha", ""); }
      toast.success("Configurações do servidor salvas");
    } catch (e) { tratarFalha(e); } finally { setSalvando(false); }
  };

  const sair = async () => {
    await sairAdmin().catch(() => {});
    aoSair();
  };

  return (
    <div className="mt-6 space-y-6">
      <section className={card}>
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><Database className="h-5 w-5 text-primary" />Banco de dados do FAST</h2>
        <p className="mt-1 text-sm text-muted-foreground">Mesmos dados de conexão usados pelos computadores com o FAST instalado. Ficam gravados apenas no servidor.</p>

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-secondary p-1">
          {(["demo", "fast"] as const).map((m) => (
            <button key={m} type="button" onClick={() => set("modo", m)}
              className={`rounded-lg py-2 font-semibold ${form.modo === m ? "bg-background shadow" : "text-muted-foreground"}`}>
              {m === "demo" ? "Demonstração" : "Banco do FAST"}
            </button>
          ))}
        </div>

        <fieldset disabled={!usaFast} className={`mt-4 space-y-3 ${usaFast ? "" : "opacity-50"}`}>
          <label className="block text-sm text-muted-foreground">Servidor (IP ou nome do computador)
            <input value={form.servidor} onChange={(e) => set("servidor", e.target.value)} className={input} placeholder="Ex.: 192.168.0.10" autoComplete="off" />
          </label>
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <label className="text-sm text-muted-foreground">Instância (opcional)
              <input value={form.instancia} onChange={(e) => set("instancia", e.target.value)} className={input} placeholder="Ex.: SQLEXPRESS" autoComplete="off" />
            </label>
            <label className="text-sm text-muted-foreground">Porta
              <input type="number" disabled={!!form.instancia.trim()} value={form.porta} onChange={(e) => set("porta", Number(e.target.value) || 0)} className={input} />
            </label>
          </div>
          <label className="block text-sm text-muted-foreground">Banco de dados
            <input value={form.banco} onChange={(e) => set("banco", e.target.value)} className={input} placeholder="Nome do banco do FAST" autoComplete="off" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm text-muted-foreground">Usuário
              <input value={form.usuario} onChange={(e) => set("usuario", e.target.value)} className={input} autoComplete="off" />
            </label>
            <label className="text-sm text-muted-foreground">Senha
              <input type="password" value={form.senha} onChange={(e) => set("senha", e.target.value)} className={input}
                placeholder={temSenhaBanco ? "•••••• (mantida)" : ""} autoComplete="new-password" />
            </label>
          </div>
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" checked={form.criptografar} onChange={(e) => set("criptografar", e.target.checked)} className="h-5 w-5 accent-[var(--primary)]" />
            Criptografar conexão (TLS)
          </label>
          <button type="button" onClick={testar} disabled={testando} className="flex items-center gap-2 rounded-xl bg-secondary px-5 py-3 font-semibold">
            {testando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />} Testar conexão
          </button>
          {resultado && <p className="flex items-start gap-2 text-sm text-primary"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{resultado}</p>}
        </fieldset>

        <button onClick={salvar} disabled={salvando} className="mt-6 w-full rounded-xl bg-primary py-4 font-display text-lg font-bold text-primary-foreground disabled:opacity-50">
          {salvando ? "Salvando…" : "Salvar conexão"}
        </button>
      </section>

      <section className={card}>
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><Tablet className="h-5 w-5 text-primary" />Este aparelho</h2>
        <label className="mt-4 block text-sm text-muted-foreground">Mesa do tablet de autoatendimento
          <input type="number" min={1} value={kioskTable ?? ""} placeholder="Ex.: 12" className={input}
            onChange={(e) => setConfig({ kioskTable: e.target.value ? Number(e.target.value) : null })} />
        </label>
        <p className="mt-2 text-xs text-muted-foreground">Salvo automaticamente, só neste aparelho.</p>
      </section>

      <SenhaAdmin padrao={inicial.senhaAdminPadrao} aoFalhar={tratarFalha} />

      <Link to="/logs" className="block w-full rounded-xl border border-border py-3 text-center font-semibold">Ver arquivos de log</Link>
      <button onClick={sair} className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-muted-foreground hover:text-foreground"><LogOut className="h-4 w-4" />Sair da área de administrador</button>
    </div>
  );
}

function SenhaAdmin({ padrao, aoFalhar }: { padrao: boolean; aoFalhar: (e: unknown) => void }) {
  const [nova, setNova] = useState("");
  const [confirma, setConfirma] = useState("");
  const [ehPadrao, setEhPadrao] = useState(padrao);

  const alterar = async (e: FormEvent) => {
    e.preventDefault();
    if (nova.length < 4) { toast.error("A senha precisa ter ao menos 4 caracteres."); return; }
    if (nova !== confirma) { toast.error("As senhas não conferem."); return; }
    try {
      await alterarSenhaAdmin({ data: { nova } });
      setNova(""); setConfirma(""); setEhPadrao(false);
      toast.success("Senha do administrador alterada");
    } catch (e) { aoFalhar(e); }
  };

  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><KeyRound className="h-5 w-5 text-primary" />Senha do administrador</h2>
      {ehPadrao && <p className="mt-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">A senha ainda é a padrão de instalação. Altere antes de usar na loja.</p>}
      <p className="mt-2 text-sm text-muted-foreground">Usada para abrir esta tela e para sair do autoatendimento.</p>
      <form onSubmit={alterar} className="mt-4 space-y-3">
        <input type="password" value={nova} onChange={(e) => setNova(e.target.value)} className={input} placeholder="Nova senha" autoComplete="new-password" />
        <input type="password" value={confirma} onChange={(e) => setConfirma(e.target.value)} className={input} placeholder="Confirmar nova senha" autoComplete="new-password" />
        <button disabled={!nova || !confirma} className="w-full rounded-xl bg-secondary py-3 font-semibold disabled:opacity-50">Alterar senha</button>
      </form>
    </section>
  );
}

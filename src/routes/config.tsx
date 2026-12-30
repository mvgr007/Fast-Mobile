import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, CheckCircle2, Database, KeyRound, ListChecks, Loader2, Lock, LogOut, Tablet, Tag } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useStore } from "@/lib/store";
import { registrarErro } from "@/lib/logger";
import { NOME_PADRAO, SUGESTOES_NOME, termos, type NomeAtendimento } from "@/lib/termo";
import { CHAVE_NOME_ATENDIMENTO, useTermo } from "@/lib/use-termo";
import {
  alterarSenhaAdmin,
  conferirServicosFast,
  entrarAdmin,
  obterConfigConexao,
  obterNomeAtendimento,
  sairAdmin,
  salvarConfigConexao,
  salvarNomeAtendimento,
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
  const termo = useTermo();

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

      <ServicosDoFast aoFalhar={tratarFalha} />

      <NomeDoAtendimento aoFalhar={tratarFalha} />

      <section className={card}>
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><Tablet className="h-5 w-5 text-primary" />Este aparelho</h2>
        <label className="mt-4 block text-sm text-muted-foreground">{termo.Um} do tablet de autoatendimento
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

type ResultadoServicos = Awaited<ReturnType<typeof conferirServicosFast>>;

/** Mostra D38_SERVICOS_CONTAS como está no banco, para conferir antes de usar com os garçons. */
function ServicosDoFast({ aoFalhar }: { aoFalhar: (e: unknown) => void }) {
  const [resultado, setResultado] = useState<ResultadoServicos | null>(null);
  const [lendo, setLendo] = useState(false);
  const ler = async () => {
    setLendo(true);
    try { setResultado(await conferirServicosFast()); } catch (e) { aoFalhar(e); } finally { setLendo(false); }
  };
  const valor = (v: number | null) => (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><ListChecks className="h-5 w-5 text-primary" />Serviços do FAST</h2>
      <p className="mt-1 text-sm text-muted-foreground">Lê os serviços cadastrados no FAST (couvert, couvert artístico...) usando a conexão salva. Só leitura.</p>
      <button type="button" onClick={ler} disabled={lendo} className="mt-4 flex items-center gap-2 rounded-xl bg-secondary px-5 py-3 font-semibold">
        {lendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <ListChecks className="h-4 w-4" />} Conferir serviços
      </button>
      {resultado && !resultado.ok && <p className="mt-3 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{resultado.erro}</p>}
      {resultado?.ok && (
        resultado.linhas.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Nenhum serviço cadastrado no FAST.</p> : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary text-muted-foreground">
                <tr>{["Cód.", "Nome", "Valor", "Tipo", "Tipo valor", "Habilita", "Lanç. auto", "Qtde"].map((h) => <th key={h} className="whitespace-nowrap px-2 py-2 font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-border">
                {resultado.linhas.map((l) => (
                  <tr key={l.D38_CODIGO}>
                    <td className="px-2 py-2">{l.D38_CODIGO}</td>
                    <td className="px-2 py-2 font-medium">{l.D38_NOME}</td>
                    <td className="whitespace-nowrap px-2 py-2">{valor(l.D38_VALOR)}</td>
                    <td className="px-2 py-2">{l.D38_TIPO}</td>
                    <td className="px-2 py-2">{l.D38_TIPO_VALOR ?? "—"}</td>
                    <td className="px-2 py-2">{l.D38_HABILITA_SERVICO ?? "—"}</td>
                    <td className="px-2 py-2">{l.D38_LANCTO_AUTOMATICO}</td>
                    <td className="px-2 py-2">{l.D38_QTDE_PADRAO ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="bg-secondary px-2 py-2 text-xs text-muted-foreground">{resultado.linhas.length} serviço(s). No modo "Banco do FAST", é esta lista que o garçom vê.</p>
          </div>
        )
      )}
    </section>
  );
}

/**
 * "Mesa", "Comanda"...: vale para todos os aparelhos. No modo FAST vem das contas do FAST
 * (D15_NOME) e esta seção só mostra o nome; o daqui vale na demonstração.
 */
function NomeDoAtendimento({ aoFalhar }: { aoFalhar: (e: unknown) => void }) {
  const qc = useQueryClient();
  const [nome, setNome] = useState<NomeAtendimento | null>(null);
  const [doFast, setDoFast] = useState(false);
  const [salvando, setSalvando] = useState(false);

  // Carrega uma vez ao abrir; aoFalhar muda a cada render da tela e não deve recarregar o que está sendo digitado.
  const falha = useRef(aoFalhar);
  falha.current = aoFalhar;
  useEffect(() => {
    obterNomeAtendimento().then(
      ({ origem, ...n }) => { setNome(n); setDoFast(origem === "fast"); },
      (e) => { setNome(NOME_PADRAO); falha.current(e); },
    );
  }, []);

  if (!nome) return null;
  if (doFast) {
    return (
      <section className={card}>
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><Tag className="h-5 w-5 text-primary" />Nome do atendimento</h2>
        <p className="mt-2 text-sm text-muted-foreground">Vem do cadastro de contas do FAST: <span className="font-semibold text-foreground">{nome.singular}</span> ({nome.plural}). Para mudar, altere o nome das contas no FAST.</p>
      </section>
    );
  }
  const set = <K extends keyof NomeAtendimento>(k: K, v: NomeAtendimento[K]) => setNome({ ...nome, [k]: v });
  const exemplo = termos({ ...nome, singular: nome.singular.trim() || "Mesa", plural: nome.plural.trim() || "Mesas" });

  const salvar = async () => {
    setSalvando(true);
    try {
      await salvarNomeAtendimento({ data: nome });
      await qc.invalidateQueries({ queryKey: CHAVE_NOME_ATENDIMENTO });
      toast.success(`Nome alterado para "${nome.singular.trim()}" em todos os aparelhos`);
    } catch (e) {
      const msg = mensagem(e);
      // Erro de validação (nome vazio ou longo) só avisa; o resto segue o tratamento padrão.
      if (/singular|plural|20 letras/.test(msg)) toast.error("Preencha o singular e o plural, com até 20 letras.");
      else aoFalhar(e);
    } finally { setSalvando(false); }
  };

  return (
    <section className={card}>
      <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><Tag className="h-5 w-5 text-primary" />Nome do atendimento</h2>
      <p className="mt-1 text-sm text-muted-foreground">Use o mesmo nome do FAST: mesa no restaurante, comanda na padaria ou na balada. Vale para todos os aparelhos.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {SUGESTOES_NOME.map((s) => (
          <button key={s.singular} type="button" onClick={() => setNome(s)}
            className={`rounded-full px-4 py-2 text-sm font-medium ${nome.singular === s.singular ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}>{s.singular}</button>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="text-sm text-muted-foreground">Singular
          <input value={nome.singular} maxLength={20} onChange={(e) => set("singular", e.target.value)} className={input} placeholder="Ex.: Comanda" />
        </label>
        <label className="text-sm text-muted-foreground">Plural
          <input value={nome.plural} maxLength={20} onChange={(e) => set("plural", e.target.value)} className={input} placeholder="Ex.: Comandas" />
        </label>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-secondary p-1">
        {([true, false] as const).map((f) => (
          <button key={String(f)} type="button" onClick={() => set("feminino", f)}
            className={`rounded-lg py-2 text-sm font-semibold ${nome.feminino === f ? "bg-background shadow" : "text-muted-foreground"}`}>
            {f ? `"a" ${exemplo.um}` : `"o" ${exemplo.um}`}
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted-foreground">Exemplo: <span className="text-foreground">"{exemplo.Um} 12 pediu a conta" · "Pedido {exemplo.da} 12 enviado" · "{exemplo.ocupada}"</span></p>
      <button onClick={salvar} disabled={salvando} className="mt-4 w-full rounded-xl bg-secondary py-3 font-semibold disabled:opacity-50">
        {salvando ? "Salvando…" : "Salvar nome"}
      </button>
    </section>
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

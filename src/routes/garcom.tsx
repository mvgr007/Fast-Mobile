import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { waiters } from "@/lib/mock";
import { useStore } from "@/lib/store";
import { CHAVE_GARCOM } from "@/lib/garcom";
import { registrarErro } from "@/lib/logger";
import { entrarGarcom } from "@/server/garcom.functions";
import { obterStatusServidor } from "@/server/admin.functions";

export const Route = createFileRoute("/garcom")({
  head: () => ({
    meta: [
      { title: "FAST Mobile — Login do garçom" },
      { name: "description", content: "Entre com o seu usuário e senha do FAST para tirar pedidos na mesa." },
    ],
  }),
  component: Login,
});

const input = "mt-1 w-full rounded-xl border border-border bg-background px-4 py-3 text-lg";

function Login() {
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const login = useStore((s) => s.login);
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data: status } = useQuery({ queryKey: ["status-servidor"], queryFn: () => obterStatusServidor() });

  const entrar = async (e: FormEvent) => {
    e.preventDefault();
    setEnviando(true);
    setErro(null);
    try {
      const r = await entrarGarcom({ data: { usuario, senha } });
      if (!r.ok) {
        registrarErro("NEG_OPERADOR_INVALIDO", `Usuário ${usuario.trim() || "-"}`, { silencioso: true });
        setErro(r.erro);
        setSenha("");
        return;
      }
      login(r.nome);
      qc.setQueryData(CHAVE_GARCOM, { nome: r.nome });
      toast.success(`Bom trabalho, ${r.nome}!`);
      void nav({ to: "/mesas" });
    } catch (err) {
      registrarErro("REDE_CONECTOR_OFFLINE", err instanceof Error ? err.message : String(err));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-4 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-secondary">
          <ArrowLeft className="h-4 w-4" />Trocar modo
        </Link>
        <div className="mb-8 text-center">
          <span className="rounded-md bg-primary px-3 py-1 font-display text-sm font-bold tracking-widest text-primary-foreground">FAST</span>
          <h1 className="mt-4 font-display text-3xl font-bold">Mobile</h1>
          <p className="mt-1 text-muted-foreground">Entre com o seu usuário e senha do FAST.</p>
        </div>
        <form onSubmit={entrar} className="rounded-2xl border border-border bg-card p-5">
          <label className="block text-sm text-muted-foreground">Usuário
            <input value={usuario} onChange={(e) => setUsuario(e.target.value)} className={input} autoComplete="username" autoCapitalize="none" autoCorrect="off" autoFocus />
          </label>
          <label className="mt-4 block text-sm text-muted-foreground">Senha
            <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} className={input} autoComplete="current-password" />
          </label>
          {erro && <p className="mt-3 text-sm text-destructive" role="alert">{erro}</p>}
          <button disabled={!usuario.trim() || !senha || enviando} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-4 font-display text-lg font-bold text-primary-foreground disabled:opacity-50">
            {enviando && <Loader2 className="h-5 w-5 animate-spin" />} Entrar
          </button>
        </form>
        {status?.modo === "demo" && (
          <div className="mt-4 rounded-xl bg-secondary p-4 text-sm text-muted-foreground">
            <p className="font-semibold text-foreground">Modo demonstração</p>
            <p className="mt-1">Usuários de exemplo: {waiters.map((w) => `${w.usuario} / ${w.pin}`).join(" · ")}</p>
          </div>
        )}
      </div>
    </div>
  );
}

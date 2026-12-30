import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { UserRound, Tablet, Settings, Maximize, LogOut } from "lucide-react";
import { useStore } from "@/lib/store";
import { obterStatusServidor } from "@/server/admin.functions";
import { abertoComoApp, entrarTelaCheia, telaCheiaDisponivel, tentarFecharApp } from "@/lib/tela-cheia";
import { sairGarcom } from "@/server/garcom.functions";
import { CHAVE_GARCOM } from "@/lib/garcom";
import { useTermo } from "@/lib/use-termo";
import { BotaoTema } from "@/components/BotaoTema";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "FAST Mobile — Escolha o modo" },
      { name: "description", content: "Escolha entre pedidos pelo garçom ou autoatendimento com o Insertsoft FAST Mobile." },
      { property: "og:title", content: "FAST Mobile — Escolha o modo" },
      { property: "og:description", content: "Modo garçom ou autoatendimento em tablet fixo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ModeChoice,
});

function ModeChoice() {
  const config = useStore((s) => s.config);
  const termo = useTermo();
  // Só no navegador: no servidor não há document, e o ícone da tela inicial já abre sem barra.
  const [podeTelaCheia, setPodeTelaCheia] = useState(false);
  useEffect(() => setPodeTelaCheia(telaCheiaDisponivel()), []);
  const logout = useStore((s) => s.logout);
  const queryClient = useQueryClient();
  const [saiu, setSaiu] = useState(false);
  const [saindo, setSaindo] = useState(false);
  async function sair() {
    setSaindo(true);
    // Encerra a sessão do garçom neste aparelho antes de fechar.
    await sairGarcom().catch(() => {});
    logout();
    queryClient.removeQueries({ queryKey: CHAVE_GARCOM });
    if (await tentarFecharApp()) setSaiu(true);
    setSaindo(false);
  }
  const { data: status, isError } = useQuery({ queryKey: ["status-servidor"], queryFn: () => obterStatusServidor() });
  const rotulo = isError
    ? "Servidor FastMobile indisponível"
    : !status
      ? "Verificando servidor…"
      : status.modo === "demo"
        ? "Modo demonstração"
        : `FAST: ${status.banco} em ${status.servidor}`;
  if (saiu) return <Saiu onVoltar={() => setSaiu(false)} />;
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
      <button onClick={sair} disabled={saindo}
        className="absolute right-4 top-4 flex items-center gap-2 rounded-xl border border-border px-4 py-3 text-sm font-semibold hover:border-destructive hover:text-destructive disabled:opacity-50">
        <LogOut className="h-5 w-5" />{saindo ? "Saindo…" : "Sair"}
      </button>
      <div className="w-full max-w-3xl">
        <div className="mb-10 text-center">
          <span className="rounded-md bg-primary px-3 py-1 font-display text-sm font-bold tracking-widest text-primary-foreground">FAST</span>
          <h1 className="mt-4 font-display text-4xl font-bold">Mobile</h1>
          <p className="mt-2 text-muted-foreground">Como este aparelho será usado?</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Link to="/garcom" className="group rounded-2xl border border-border bg-card p-8 transition hover:border-primary hover:bg-primary/5">
            <UserRound className="h-12 w-12 text-primary" />
            <h2 className="mt-5 font-display text-2xl font-bold">Modo Garçom</h2>
            <p className="mt-2 text-muted-foreground">Login com usuário do FAST, mapa de {termo.varios}, lançamento de pedidos e fechamento de conta.</p>
          </Link>
          <Link to="/autoatendimento" className="group rounded-2xl border border-border bg-card p-8 transition hover:border-primary hover:bg-primary/5">
            <Tablet className="h-12 w-12 text-primary" />
            <h2 className="mt-5 font-display text-2xl font-bold">Autoatendimento</h2>
            <p className="mt-2 text-muted-foreground">Tablet fixo {termo.na}: o cliente pede, acompanha a conta e chama o garçom.</p>
            <p className="mt-3 text-sm font-medium text-primary">{config.kioskTable ? `Configurado: ${termo.Um} ${config.kioskTable}` : `${termo.Um} ainda não configurad${termo.fim}`}</p>
          </Link>
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <span className="flex w-full items-center justify-center gap-2 sm:w-auto">
            <span className={`h-2 w-2 rounded-full ${isError ? "bg-destructive" : status?.modo === "fast" ? "bg-primary" : "bg-accent"}`} />
            {rotulo}
          </span>
          <Link to="/config" className="flex items-center gap-1 rounded-lg px-3 py-2 hover:bg-secondary"><Settings className="h-4 w-4" />Configurações</Link>
          <BotaoTema comTexto />
          {podeTelaCheia && (
            <button onClick={entrarTelaCheia} className="flex items-center gap-1 rounded-lg px-3 py-2 hover:bg-secondary"><Maximize className="h-4 w-4" />Tela cheia</button>
          )}
        </div>
      </div>
    </div>
  );
}

type Aparelho = "iphone" | "android" | "navegador";

function detectarAparelho(): Aparelho {
  if (!abertoComoApp()) return "navegador";
  const ua = navigator.userAgent;
  // iPad recente se identifica como Mac, mas tem toque.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return ios ? "iphone" : "android";
}

const PASSOS: Record<Aparelho, string[]> = {
  iphone: [
    "Encoste o dedo na borda de baixo da tela e arraste devagar até o meio, sem soltar logo.",
    "Aparecem os apps abertos, lado a lado.",
    "Empurre o FAST Mobile para cima. Pronto, ele fecha.",
  ],
  android: [
    "Toque no botão de apps abertos (o quadradinho ou as três barras ao lado do botão de início). Se o aparelho não tiver botões, arraste o dedo da borda de baixo até o meio da tela e segure.",
    "Aparecem os apps abertos, lado a lado.",
    "Empurre o FAST Mobile para cima. Pronto, ele fecha.",
  ],
  navegador: ["Feche esta aba do navegador (no X da aba)."],
};

function Saiu({ onVoltar }: { onVoltar: () => void }) {
  const [aparelho] = useState(detectarAparelho);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <div className="max-w-sm">
        <div className="text-center">
          <span className="rounded-md bg-primary px-3 py-1 font-display text-sm font-bold tracking-widest text-primary-foreground">FAST</span>
          <h1 className="mt-4 font-display text-3xl font-bold">Até logo!</h1>
          <p className="mt-3 text-muted-foreground">Você já saiu: seu usuário foi desconectado deste aparelho. Só falta fechar o app:</p>
        </div>
        <ol className="mt-6 space-y-3">
          {PASSOS[aparelho].map((passo, i) => (
            <li key={i} className="flex gap-3 rounded-xl border border-border bg-card p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">{i + 1}</span>
              <span>{passo}</span>
            </li>
          ))}
        </ol>
        <div className="mt-8 text-center">
          <button onClick={onVoltar} className="rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground">Voltar ao início</button>
        </div>
      </div>
    </div>
  );
}

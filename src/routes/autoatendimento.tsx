import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Bell, ChevronLeft, ChevronRight, FolderOpen, Receipt, ShoppingCart, Minus, Plus, Settings, X, LogOut, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { brl, type Product } from "@/lib/mock";
import { useStore, contaItens, contaTotal, lineTotal } from "@/lib/store";
import { novoPedidoId, useAcoesSalao, useCardapio, useSalao } from "@/lib/salao";
import { useTermo } from "@/lib/use-termo";
import { nivelDoCardapio, nomeDoGrupo } from "@/lib/grupos";
import { entrarTelaCheia } from "@/lib/tela-cheia";
import { registrarErro } from "@/lib/logger";
import { conferirSenhaAdmin } from "@/server/admin.functions";

export const Route = createFileRoute("/autoatendimento")({
  head: () => ({
    meta: [
      { title: "FAST Mobile — Autoatendimento" },
      { name: "description", content: "Faça seu pedido pelo tablet, acompanhe a conta e chame o garçom." },
      { property: "og:title", content: "FAST Mobile — Autoatendimento" },
      { property: "og:description", content: "Cardápio digital no tablet." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Kiosk,
});

function Kiosk() {
  const table = useStore((s) => s.config.kioskTable);
  const carts = useStore((s) => s.carts);
  const { addToCart, changeQty, removeItem, clearCart } = useStore.getState();
  const { tickets, chamados, servicos } = useSalao();
  const termo = useTermo();
  const { enviarPedido, enviando, chamarGarcom, chamando } = useAcoesSalao();
  // Mesmo id em novas tentativas do mesmo carrinho: o servidor ignora o reenvio.
  const pedidoId = useRef(novoPedidoId());
  const { produtos, carregando: carregandoCardapio, erro: erroCardapio } = useCardapio();
  // Grupo de produtos do FAST, um nível por vez, como na tela do garçom: [] = nível mais alto.
  const [caminho, setCaminho] = useState<string[]>([]);
  const nivel = useMemo(() => nivelDoCardapio(produtos, caminho), [produtos, caminho]);
  const [panel, setPanel] = useState<null | "cart" | "bill">(null);
  const [exitOpen, setExitOpen] = useState(false);
  const [exitPin, setExitPin] = useState("");
  const [checkingPin, setCheckingPin] = useState(false);
  const [pick, setPick] = useState<Product | null>(null);
  const [pickQty, setPickQty] = useState(1);
  const [step, setStep] = useState<null | "confirm" | "more">(null);
  const nav = useNavigate();

  // Tablet de mesa: no primeiro toque do cliente, esconde a barra do navegador.
  useEffect(() => {
    window.addEventListener("pointerdown", entrarTelaCheia, { once: true });
    return () => window.removeEventListener("pointerdown", entrarTelaCheia);
  }, []);

  if (!table) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4 text-center text-foreground">
        <div className="max-w-sm">
          <Settings className="mx-auto h-12 w-12 text-primary" />
          <h1 className="mt-4 font-display text-2xl font-bold">Tablet não configurado</h1>
          <p className="mt-2 text-muted-foreground">Informe o número {termo.da} deste tablet nas configurações.</p>
          <Link to="/config" className="mt-6 inline-block rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground">Abrir configurações</Link>
        </div>
      </div>
    );
  }

  const cart = carts[table] ?? [];
  const cartTotal = cart.reduce((a, i) => a + lineTotal(i), 0);
  const sent = contaItens({ tickets, servicos }, table);
  const send = async () => {
    const itens = cart.map(({ uid: _uid, ...i }) => i);
    if (!(await enviarPedido({ pedidoId: pedidoId.current, tableId: table, origem: "autoatendimento", itens }))) return;
    pedidoId.current = novoPedidoId();
    clearCart(table);
    setPanel(null);
    setCaminho([]);
    toast.success("Pedido enviado! Em breve o garçom trará até você.");
  };

  const garcomACaminho = chamados.some((c) => c.tableId === table && c.motivo === "atendimento");
  const chamar = async () => {
    if (await chamarGarcom({ tableId: table, motivo: "atendimento" })) toast.success("Garçom chamado! Ele já está a caminho.");
  };

  const confirmExit = async (e: FormEvent) => {
    e.preventDefault();
    setCheckingPin(true);
    try {
      const r = await conferirSenhaAdmin({ data: { senha: exitPin } });
      if (!r.ok) {
        registrarErro("OP_SAIDA_KIOSK", `${termo.Um} ${table}`, { silencioso: true });
        toast.error(r.erro);
        setExitPin("");
        return;
      }
    } catch (err) {
      registrarErro("REDE_CONECTOR_OFFLINE", err instanceof Error ? err.message : String(err));
      return;
    } finally { setCheckingPin(false); }
    setExitPin("");
    setExitOpen(false);
    toast.success("Autoatendimento encerrado.");
    nav({ to: "/" });
  };

  return (
    <div className="min-h-screen bg-background pb-28 text-foreground">
      {exitOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4">
          <form onSubmit={confirmExit} className="w-full max-w-sm rounded-2xl border border-border bg-card p-6">
            <LogOut className="h-10 w-10 text-primary" />
            <h2 className="mt-3 font-display text-2xl font-bold">Encerrar autoatendimento</h2>
            <p className="mt-2 text-sm text-muted-foreground">Digite a senha do administrador do FastMobile.</p>
            <input type="password" inputMode="numeric" autoFocus value={exitPin} onChange={(e) => setExitPin(e.target.value)} placeholder="Senha" className="mt-4 w-full rounded-xl border border-border bg-background px-4 py-3 text-lg" />
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setExitOpen(false)} className="rounded-xl bg-secondary py-3 font-semibold">Cancelar</button>
              <button type="submit" disabled={!exitPin || checkingPin} className="rounded-xl bg-primary py-3 font-semibold text-primary-foreground disabled:opacity-50">Confirmar</button>
            </div>
          </form>
        </div>
      )}
      <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="rounded-md bg-primary px-2 py-1 font-display text-xs font-bold tracking-wider text-primary-foreground">FAST</span>
            <h1 className="font-display text-xl font-bold">{termo.Um} {table}</h1>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setPanel("cart")} className="relative flex items-center gap-2 rounded-xl bg-secondary px-4 py-3 font-semibold" aria-label="Carrinho"><ShoppingCart className="h-5 w-5" /><span className="hidden sm:inline">Carrinho</span>{cart.length > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-primary px-2 text-xs font-bold text-primary-foreground">{cart.reduce((a, i) => a + i.qty, 0)}</span>}</button>
            {garcomACaminho ? (
              <span className="flex items-center gap-2 rounded-xl bg-warning/20 px-4 py-3 font-semibold text-warning"><Bell className="h-5 w-5 animate-pulse" /><span className="hidden sm:inline">Garçom a caminho</span></span>
            ) : (
              <button onClick={chamar} disabled={chamando} className="flex items-center gap-2 rounded-xl bg-secondary px-4 py-3 font-semibold disabled:opacity-50"><Bell className="h-5 w-5" /><span className="hidden sm:inline">Chamar garçom</span></button>
            )}
            <button onClick={() => setPanel("bill")} className="flex items-center gap-2 rounded-xl bg-secondary px-4 py-3 font-semibold"><Receipt className="h-5 w-5" /><span className="hidden sm:inline">Minha conta</span></button>
            <button onClick={() => { setExitPin(""); setExitOpen(true); }} className="flex items-center gap-2 rounded-xl bg-secondary px-4 py-3 font-semibold text-muted-foreground" aria-label="Sair"><LogOut className="h-5 w-5" /><span className="hidden sm:inline">Sair</span></button>
          </div>
        </div>
        {nivel.caminho.length > 0 && (
          <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 pb-3" aria-label="Grupos do cardápio">
            <button onClick={() => setCaminho(nivel.caminho.slice(0, -1))} className="flex items-center gap-1 rounded-xl bg-secondary px-4 py-2 font-semibold">
              <ChevronLeft className="h-5 w-5" /> Voltar
            </button>
            <button onClick={() => setCaminho([])} className="rounded-lg px-2 py-2 font-medium text-primary">Cardápio</button>
            {nivel.caminho.map((g, i) => (
              <span key={`${i}-${g}`} className="flex items-center gap-1">
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
                {i === nivel.caminho.length - 1
                  ? <span className="px-2 py-2 font-semibold">{nomeDoGrupo(g)}</span>
                  : <button onClick={() => setCaminho(nivel.caminho.slice(0, i + 1))} className="rounded-lg px-2 py-2 font-medium text-primary">{nomeDoGrupo(g)}</button>}
              </span>
            ))}
          </nav>
        )}
      </header>

      <main className="mx-auto grid max-w-6xl gap-4 px-4 py-5 sm:grid-cols-2 lg:grid-cols-3">
        {carregandoCardapio && <p className="text-lg text-muted-foreground">Carregando cardápio…</p>}
        {erroCardapio && <p className="text-lg text-destructive sm:col-span-2 lg:col-span-3">Cardápio indisponível no momento. Chame o garçom.</p>}
        {nivel.subgrupos.map((g) => (
          <button key={g.nome} onClick={() => setCaminho([...nivel.caminho, g.nome])}
            className="overflow-hidden rounded-2xl border border-border bg-card text-left transition active:scale-[0.98]">
            {g.foto
              ? <img src={g.foto} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
              : <div className="flex aspect-[4/3] items-center justify-center bg-secondary"><FolderOpen className="h-14 w-14 text-primary" /></div>}
            <div className="flex items-center justify-between gap-2 p-4">
              <span>
                <span className="block font-display text-xl font-bold">{nomeDoGrupo(g.nome)}</span>
                <span className="text-sm text-muted-foreground">{g.qtd} {g.qtd === 1 ? "opção" : "opções"}</span>
              </span>
              <ChevronRight className="h-7 w-7 shrink-0 text-primary" />
            </div>
          </button>
        ))}
        {nivel.produtos.map((p) => (
          <button key={p.id} onClick={() => { setPick(p); setPickQty(1); setStep("confirm"); }} disabled={p.estoque !== undefined && p.estoque <= 0}
            className="overflow-hidden rounded-2xl border border-border bg-card text-left transition active:scale-[0.98] disabled:opacity-50">
            {p.imageUrl ? <img src={p.imageUrl} alt={p.name} loading="lazy" className="aspect-[4/3] w-full object-cover" /> : <div className="flex aspect-[4/3] items-center justify-center bg-secondary font-display text-2xl text-muted-foreground">{p.category}</div>}
            <div className="p-4">
              <div className="font-display text-lg font-semibold">{p.name}</div>
              {p.desc && <div className="text-sm text-muted-foreground">{p.desc}</div>}
              <div className="mt-2 flex items-center justify-between"><span className="font-display text-xl font-bold text-primary">{brl(p.price)}</span>{p.estoque !== undefined && p.estoque <= 0 ? <span className="text-sm font-semibold text-destructive">Esgotado</span> : <Plus className="h-6 w-6 rounded-full bg-primary p-1 text-primary-foreground" />}</div>
            </div>
          </button>
        ))}
      </main>

      {pick && step && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center">
            {step === "confirm" ? (
              <>
                <h2 className="font-display text-xl font-bold">Confirma o lançamento do produto {pick.name} na quantidade {pickQty}?</h2>
                <div className="mt-5 flex items-center justify-center gap-5">
                  <button onClick={() => setPickQty(Math.max(1, pickQty - 1))} className="rounded-xl bg-secondary p-3" aria-label="Diminuir"><Minus className="h-5 w-5" /></button>
                  <span className="w-10 font-display text-3xl font-bold">{pickQty}</span>
                  <button onClick={() => setPickQty(pick.estoque === undefined ? pickQty + 1 : Math.min(pickQty + 1, Math.max(1, pick.estoque)))} className="rounded-xl bg-secondary p-3" aria-label="Aumentar"><Plus className="h-5 w-5" /></button>
                </div>
                <p className="mt-3 font-display text-lg font-semibold text-primary">{brl(pick.price * pickQty)}</p>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <button onClick={() => { setPick(null); setStep(null); }} className="rounded-xl bg-secondary py-3 font-semibold">Não</button>
                  <button onClick={() => { addToCart(table, { productId: pick.id, name: pick.name, qty: pickQty, unit: pick.price, addons: [], notes: "" }); setStep("more"); }} className="rounded-xl bg-primary py-3 font-semibold text-primary-foreground">Sim, confirmar</button>
                </div>
              </>
            ) : (
              <>
                <ShoppingCart className="mx-auto h-10 w-10 text-primary" />
                <h2 className="mt-3 font-display text-xl font-bold">{pickQty}× {pick.name} foi para o carrinho.</h2>
                <p className="mt-2 text-muted-foreground">Deseja lançar mais itens?</p>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <button onClick={() => { setPick(null); setStep(null); setPanel("cart"); }} className="rounded-xl bg-secondary py-3 font-semibold">Não</button>
                  <button onClick={() => { setPick(null); setStep(null); }} className="rounded-xl bg-primary py-3 font-semibold text-primary-foreground">Sim</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {cart.length > 0 && (
        <button onClick={() => setPanel("cart")} className="fixed inset-x-4 bottom-4 z-30 mx-auto flex max-w-xl items-center justify-between rounded-2xl bg-primary px-6 py-4 font-display text-lg font-bold text-primary-foreground shadow-lg">
          <span className="flex items-center gap-2 text-left"><ShoppingCart className="h-5 w-5 shrink-0" />{cart.reduce((a, i) => a + i.qty, 0)} no carrinho — toque para enviar ao preparo</span>
          <span>{brl(cartTotal)}</span>
        </button>
      )}

      {panel && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-background/70 sm:items-center" onClick={() => setPanel(null)}>
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-border bg-card p-6 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold">{panel === "cart" ? "Carrinho" : "Minha conta"}</h2>
              <button onClick={() => setPanel(null)} aria-label="Fechar"><X className="h-6 w-6" /></button>
            </div>
            {panel === "cart" ? (
              <>
                {cart.length === 0 && <p className="text-muted-foreground">Seu carrinho está vazio.</p>}
                {cart.map((i) => (
                  <div key={i.uid} className="flex items-center justify-between gap-3 border-b border-border py-3">
                    <div className="min-w-0">
                      <div className="font-semibold">{i.name}</div>
                      <div className="text-sm text-muted-foreground">{i.qty}× {brl(i.unit)} = {brl(lineTotal(i))}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button onClick={() => changeQty(table, i.uid, -1)} className="rounded-lg bg-secondary p-2" aria-label={`Diminuir quantidade de ${i.name}`}><Minus className="h-4 w-4" /></button>
                      <span className="w-6 text-center font-bold">{i.qty}</span>
                      <button onClick={() => changeQty(table, i.uid, 1)} className="rounded-lg bg-secondary p-2" aria-label={`Aumentar quantidade de ${i.name}`}><Plus className="h-4 w-4" /></button>
                      <button onClick={() => removeItem(table, i.uid)} className="rounded-lg bg-destructive/10 p-2 text-destructive" aria-label={`Remover ${i.name} do carrinho`}><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                ))}
                <div className="mt-4 flex justify-between font-display text-xl font-bold"><span>Total</span><span>{brl(cartTotal)}</span></div>
                {cart.length === 0 ? (
                  <button onClick={() => setPanel(null)} className="mt-5 w-full rounded-xl bg-secondary py-4 font-display text-lg font-bold">Voltar ao cardápio</button>
                ) : (
                  <button onClick={send} disabled={enviando} className="mt-5 w-full rounded-xl bg-primary py-4 font-display text-lg font-bold text-primary-foreground disabled:opacity-50">Confirmar lançamento para preparo</button>
                )}
              </>
            ) : (
              <>
                {sent.length === 0 ? <p className="text-muted-foreground">Nenhum item pedido ainda.</p> : sent.map((i) => (
                  <div key={i.uid} className="flex justify-between border-b border-border py-2"><span>{i.qty}× {i.name}</span><span>{brl(lineTotal(i))}</span></div>
                ))}
                <div className="mt-4 flex justify-between font-display text-xl font-bold"><span>Total</span><span>{brl(contaTotal({ tickets, servicos }, table))}</span></div>
                <button onClick={async () => { if (!(await chamarGarcom({ tableId: table, motivo: "conta" }))) return; setPanel(null); toast.success("Fechamento solicitado! O garçom trará sua conta."); }} disabled={!sent.length}
                  className="mt-5 w-full rounded-xl bg-primary py-4 font-display text-lg font-bold text-primary-foreground disabled:opacity-50">Pedir fechamento da conta</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

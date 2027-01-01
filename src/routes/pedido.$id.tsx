import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, FolderOpen, Lock, Minus, Music, Plus, Search, Send, Receipt, X } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { useStore, lineTotal, contaItens } from "@/lib/store";
import type { Servico } from "@/lib/salao-tipos";
import type { Termos } from "@/lib/termo";
import { novoPedidoId, useAcoesSalao, useCardapio, useSalao, useServicos } from "@/lib/salao";
import { useTermo } from "@/lib/use-termo";
import { nivelDoCardapio, nomeDoGrupo } from "@/lib/grupos";
import { brl, type Product } from "@/lib/mock";

export const Route = createFileRoute("/pedido/$id")({
  head: ({ params }) => ({
    meta: [
      { title: `Pedido ${params.id} — FAST Mobile` },
      { name: "description", content: "Cardápio com adicionais e observações para lançar pedidos." },
      { property: "og:title", content: `Pedido ${params.id} — FAST Mobile` },
      { property: "og:description", content: "Lance pedidos direto do celular." },
    ],
  }),
  component: Pedido,
});

function Pedido() {
  const id = Number(Route.useParams().id);
  const nav = useNavigate();
  const cart = useStore((s) => s.carts[id]) ?? [];
  const { addToCart, changeQty, clearCart } = useStore();
  const { tables, tickets, servicos: lancados } = useSalao();
  // Modo FAST: Reservado, Bloqueado, Vinculado... não aceitam lançamentos (o servidor também recusa).
  const bloqueada = tables.find((t) => t.id === id && t.status === "bloqueada");
  const situacaoBloqueio = bloqueada ? (bloqueada.situacaoFast ?? "indisponível") : null;
  const termo = useTermo();
  const { enviarPedido, enviando, pedirConta, lancarServico, lancandoServico } = useAcoesSalao();
  // Mesmo id em novas tentativas do mesmo carrinho: o servidor ignora o reenvio.
  const pedidoId = useRef(novoPedidoId());
  const { produtos, carregando: carregandoCardapio, erro: erroCardapio } = useCardapio();
  // Grupo de produtos do FAST, um nível por vez: [] = nível mais alto. "Serviços" fica junto dos
  // grupos do primeiro nível, mas lista o cadastro de serviços.
  const [caminho, setCaminho] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const abaServicos = caminho[0] === ABA_SERVICOS && !q;
  const nivel = useMemo(() => nivelDoCardapio(produtos, abaServicos ? [] : caminho), [produtos, caminho, abaServicos]);
  const { servicos, carregando: carregandoServicos, erro: erroServicos } = useServicos(abaServicos);
  const [servico, setServico] = useState<Servico | null>(null);
  const [picking, setPicking] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);

  // Busca procura em todo o cardápio; sem busca, só os produtos do grupo aberto.
  const list = useMemo(
    () => (q ? produtos.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())) : nivel.produtos),
    [produtos, nivel, q],
  );
  const trilha = abaServicos ? [ABA_SERVICOS] : nivel.caminho;
  const consumed = contaItens({ tickets, servicos: lancados }, id);
  const cartTotal = cart.reduce((a, i) => a + lineTotal(i), 0);
  const cartQty = cart.reduce((a, i) => a + i.qty, 0);

  const send = async () => {
    const itens = cart.map(({ uid: _uid, ...i }) => i);
    if (!(await enviarPedido({ pedidoId: pedidoId.current, tableId: id, origem: "garcom", itens }))) return;
    pedidoId.current = novoPedidoId();
    clearCart(id);
    setCartOpen(false);
    toast.success(`Pedido ${termo.da} ${id} enviado para produção`);
  };

  const confirmarServico = async (s: Servico, qty: number, lancamentoId: string) => {
    if (!(await lancarServico({ lancamentoId, tableId: id, servicoId: s.id, qty }))) return;
    setServico(null);
    toast.success(`${qty}× ${s.name} lançado ${termo.na} ${id}`);
  };

  const cartPanel = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border p-4">
        <h2 className="font-display text-lg font-semibold">{termo.Um} {id} · novo pedido</h2>
        <button className="lg:hidden" onClick={() => setCartOpen(false)} aria-label="Fechar"><X className="h-5 w-5" /></button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {cart.length === 0 && <p className="text-sm text-muted-foreground">Nenhum item. Toque nos produtos para adicionar.</p>}
        {cart.map((i) => (
          <div key={i.uid} className="rounded-xl bg-secondary p-3">
            <div className="flex justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium">{i.name}</div>
                {i.addons.length > 0 && <div className="text-xs text-muted-foreground">+ {i.addons.join(", ")}</div>}
                {i.notes && <div className="text-xs italic text-warning">"{i.notes}"</div>}
              </div>
              <div className="shrink-0 font-semibold">{brl(lineTotal(i))}</div>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <button onClick={() => changeQty(id, i.uid, -1)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-background"><Minus className="h-4 w-4" /></button>
              <span className="w-6 text-center font-semibold">{i.qty}</span>
              <button onClick={() => changeQty(id, i.uid, 1)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-background"><Plus className="h-4 w-4" /></button>
            </div>
          </div>
        ))}
        {consumed.length > 0 && (
          <div className="pt-2">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Já lançado {termo.na}</h3>
            {consumed.map((i) => (
              <div key={i.uid} className="flex justify-between py-1 text-sm text-muted-foreground">
                <span>{i.qty}× {i.name}</span><span>{brl(lineTotal(i))}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="space-y-2 border-t border-border p-4">
        <button disabled={!cart.length || enviando || !!situacaoBloqueio} onClick={send}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary font-display text-lg font-semibold text-primary-foreground disabled:opacity-40">
          <Send className="h-5 w-5" /> Enviar {cart.length > 0 && `· ${brl(cartTotal)}`}
        </button>
        {consumed.length > 0 && (
          <button onClick={async () => { if (await pedirConta(id)) nav({ to: "/conta/$id", params: { id: String(id) } }); }}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-border font-medium">
            <Receipt className="h-4 w-4" /> Fechar conta
          </button>
        )}
      </div>
    </div>
  );

  return (
    <AppShell title={`${termo.Um} ${id}`} back={<Link to="/mesas" className="shrink-0 rounded-lg p-1 hover:bg-secondary" aria-label="Voltar"><ArrowLeft className="h-5 w-5" /></Link>}>
      {situacaoBloqueio && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-warning/50 bg-warning/10 p-4 text-sm">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <span>{termo.Um} {id} está "{situacaoBloqueio}" no FAST. Pelo FAST Mobile, só é possível lançar quando está "Disponível" ou "Em Uso".</span>
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          <div className="relative mb-4">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar produto..."
              className="h-12 w-full rounded-xl border border-border bg-card pl-10 pr-3 outline-none focus:border-primary" />
          </div>
          {!q && trilha.length > 0 && (
            <nav className="mb-4 flex flex-wrap items-center gap-1 text-sm" aria-label="Grupos do cardápio">
              <button onClick={() => setCaminho([])} className="rounded-lg px-2 py-1 font-medium text-primary hover:bg-secondary">Cardápio</button>
              {trilha.map((g, i) => (
                <span key={`${i}-${g}`} className="flex items-center gap-1">
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  {i === trilha.length - 1
                    ? <span className="px-2 py-1 font-semibold">{g === ABA_SERVICOS ? g : nomeDoGrupo(g)}</span>
                    : <button onClick={() => setCaminho(trilha.slice(0, i + 1))} className="rounded-lg px-2 py-1 font-medium text-primary hover:bg-secondary">{nomeDoGrupo(g)}</button>}
                </span>
              ))}
            </nav>
          )}
          {!q && !abaServicos && (nivel.subgrupos.length > 0 || nivel.caminho.length === 0) && (
            <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {nivel.subgrupos.map((g) => (
                <button key={g.nome} onClick={() => setCaminho([...nivel.caminho, g.nome])}
                  className="flex min-h-24 flex-col justify-between rounded-2xl border border-border bg-card p-4 text-left transition hover:border-primary active:scale-[0.98]">
                  <FolderOpen className="h-6 w-6 text-primary" />
                  <span>
                    <span className="block font-display text-base font-semibold leading-tight">{nomeDoGrupo(g.nome)}</span>
                    <span className="text-xs text-muted-foreground">{g.qtd} {g.qtd === 1 ? "produto" : "produtos"}</span>
                  </span>
                </button>
              ))}
              {nivel.caminho.length === 0 && (
                <button onClick={() => setCaminho([ABA_SERVICOS])}
                  className="flex min-h-24 flex-col justify-between rounded-2xl border border-border bg-card p-4 text-left transition hover:border-primary active:scale-[0.98]">
                  <Music className="h-6 w-6 text-primary" />
                  <span className="block font-display text-base font-semibold leading-tight">{ABA_SERVICOS}</span>
                </button>
              )}
            </div>
          )}
          {abaServicos ? (
            <ListaServicos servicos={servicos} carregando={carregandoServicos} erro={erroServicos} onEscolher={(s) => situacaoBloqueio ? toast.error(`${termo.Um} ${id} não aceita lançamentos agora.`) : setServico(s)} />
          ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {carregandoCardapio && <p className="text-sm text-muted-foreground">Carregando cardápio…</p>}
            {erroCardapio && <p className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive sm:col-span-2 xl:col-span-3">{erroCardapio}</p>}
            {list.map((p) => (
              <button key={p.id} onClick={() => setPicking(p)} disabled={semEstoque(p)} className="overflow-hidden rounded-2xl border border-border bg-card text-left transition hover:border-primary active:scale-[0.98] disabled:opacity-50 disabled:hover:border-border">
                <ProductImage p={p} className="aspect-[3/2] w-full" />
                <div className="p-4">
                <div className="font-display text-base font-semibold">{p.name}</div>
                {p.desc && <div className="mt-0.5 text-xs text-muted-foreground">{p.desc}</div>}
                <div className="mt-3 flex items-center justify-between">
                  <span className="font-semibold text-primary">{brl(p.price)}</span>
                  {semEstoque(p) && <span className="rounded-md bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-destructive">Sem estoque</span>}
                  <span className="rounded-md bg-secondary px-2 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">{p.sector}</span>
                </div>
                </div>
              </button>
            ))}
          </div>
          )}
        </div>
        <aside className="hidden h-[calc(100vh-110px)] rounded-2xl border border-border bg-card lg:sticky lg:top-20 lg:block">{cartPanel}</aside>
      </div>

      {cartQty > 0 && !cartOpen && (
        <button onClick={() => setCartOpen(true)}
          className="fixed inset-x-4 bottom-4 z-30 flex h-14 items-center justify-between rounded-xl bg-primary px-5 font-semibold text-primary-foreground shadow-lg lg:hidden">
          <span>{cartQty} {cartQty === 1 ? "item" : "itens"}</span><span>Ver pedido · {brl(cartTotal)}</span>
        </button>
      )}
      {cartOpen && (
        <div className="fixed inset-0 z-40 bg-background/70 lg:hidden" onClick={() => setCartOpen(false)}>
          <div className="absolute inset-x-0 bottom-0 h-[85vh] rounded-t-2xl border-t border-border bg-card" onClick={(e) => e.stopPropagation()}>{cartPanel}</div>
        </div>
      )}
      {servico && <ServicoSheet s={servico} termo={termo} enviando={lancandoServico} onClose={() => setServico(null)} onConfirmar={confirmarServico} />}
      {picking && <ProductSheet p={picking} onClose={() => setPicking(null)} onAdd={(item) => { addToCart(id, item); setPicking(null); toast(`${item.qty}× ${item.name} adicionado`); }} />}
    </AppShell>
  );
}

const ABA_SERVICOS = "Serviços";

/** Só produtos com controle de estoque no FAST; o servidor confere de novo no envio. */
const semEstoque = (p: Product) => p.estoque !== undefined && p.estoque <= 0;

function ListaServicos({ servicos, carregando, erro, onEscolher }: { servicos: Servico[]; carregando: boolean; erro: string | null; onEscolher: (s: Servico) => void }) {
  if (carregando) return <p className="text-sm text-muted-foreground">Carregando serviços...</p>;
  if (erro) return <p className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">{erro}</p>;
  if (servicos.length === 0) return <p className="text-sm text-muted-foreground">Nenhum serviço cadastrado no FAST.</p>;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {servicos.map((s) => (
        <button key={s.id} onClick={() => onEscolher(s)} className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4 text-left transition hover:border-primary active:scale-[0.98]">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-secondary"><Music className="h-5 w-5 text-primary" /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-display text-base font-semibold">{s.name}</span>
            {s.desc && <span className="mt-0.5 block text-xs text-muted-foreground">{s.desc}</span>}
            <span className="mt-2 block font-semibold text-primary">{brl(s.price)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** Serviço vai direto para a conta, sem carrinho e sem passar pela cozinha. */
function ServicoSheet({ s, termo, enviando, onClose, onConfirmar }: { s: Servico; termo: Termos; enviando: boolean; onClose: () => void; onConfirmar: (s: Servico, qty: number, lancamentoId: string) => void }) {
  const [qty, setQty] = useState(s.qtdPadrao ?? 1);
  // Mesmo id se o garçom tocar de novo depois de uma falha de rede: o servidor não lança duas vezes.
  const lancamentoId = useRef(novoPedidoId());
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-background/70 sm:items-center" onClick={onClose}>
      <div className="w-full max-w-md rounded-t-2xl border border-border bg-card p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div><h3 className="font-display text-xl font-bold">{s.name}</h3>{s.desc && <p className="text-sm text-muted-foreground">{s.desc}</p>}</div>
          <button onClick={onClose} aria-label="Fechar"><X className="h-5 w-5" /></button>
        </div>
        <h4 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Quantidade</h4>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <button onClick={() => setQty(Math.max(1, qty - 1))} className="flex h-12 w-12 items-center justify-center rounded-xl bg-secondary" aria-label="Diminuir"><Minus className="h-4 w-4" /></button>
            <span className="w-8 text-center font-display text-lg font-semibold">{qty}</span>
            <button onClick={() => setQty(qty + 1)} className="flex h-12 w-12 items-center justify-center rounded-xl bg-secondary" aria-label="Aumentar"><Plus className="h-4 w-4" /></button>
          </div>
          <button disabled={enviando} onClick={() => onConfirmar(s, qty, lancamentoId.current)}
            className="h-12 flex-1 rounded-xl bg-primary font-semibold text-primary-foreground disabled:opacity-40">Lançar · {brl(s.price * qty)}</button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Entra direto na conta {termo.da}. Não vai para a cozinha.</p>
      </div>
    </div>
  );
}

function ProductSheet({ p, onClose, onAdd }: { p: Product; onClose: () => void; onAdd: (i: { productId: string; name: string; qty: number; unit: number; addons: string[]; notes: string }) => void }) {
  const [qty, setQty] = useState(1);
  const [addons, setAddons] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const unit = p.price + (p.addons ?? []).filter((a) => addons.includes(a.name)).reduce((s, a) => s + a.price, 0);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-background/70 sm:items-center" onClick={onClose}>
      <div className="w-full max-w-md rounded-t-2xl border border-border bg-card p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <ProductImage p={p} className="-mx-5 -mt-5 mb-4 aspect-[2/1] w-[calc(100%+2.5rem)] rounded-t-2xl" />
        <div className="flex items-start justify-between">
          <div><h3 className="font-display text-xl font-bold">{p.name}</h3>{p.desc && <p className="text-sm text-muted-foreground">{p.desc}</p>}</div>
          <button onClick={onClose} aria-label="Fechar"><X className="h-5 w-5" /></button>
        </div>
        {p.addons && (
          <div className="mt-4">
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Adicionais</h4>
            <div className="space-y-2">
              {p.addons.map((a) => {
                const on = addons.includes(a.name);
                return (
                  <button key={a.name} onClick={() => setAddons(on ? addons.filter((x) => x !== a.name) : [...addons, a.name])}
                    className={`flex w-full justify-between rounded-xl border p-3 text-sm ${on ? "border-primary bg-primary/10" : "border-border"}`}>
                    <span>{a.name}</span><span>+ {brl(a.price)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="mt-4">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Observação</h4>
          <div className="mb-2 flex flex-wrap gap-2">
            {["Sem cebola", "Bem passado", "Sem gelo", "Pouco sal"].map((s) => (
              <button key={s} onClick={() => setNotes(notes ? `${notes}, ${s.toLowerCase()}` : s)} className="rounded-full bg-secondary px-3 py-1 text-xs">{s}</button>
            ))}
          </div>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex: sem tomate" className="h-11 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary" />
        </div>
        <div className="mt-5 flex items-center gap-3">
          <div className="flex items-center gap-2">
            <button onClick={() => setQty(Math.max(1, qty - 1))} className="flex h-12 w-12 items-center justify-center rounded-xl bg-secondary"><Minus className="h-4 w-4" /></button>
            <span className="w-6 text-center font-display text-lg font-semibold">{qty}</span>
            <button onClick={() => setQty(p.estoque === undefined ? qty + 1 : Math.min(qty + 1, Math.max(1, p.estoque)))} className="flex h-12 w-12 items-center justify-center rounded-xl bg-secondary"><Plus className="h-4 w-4" /></button>
          </div>
          <button onClick={() => onAdd({ productId: p.id, name: p.name, qty, unit, addons, notes })}
            className="h-12 flex-1 rounded-xl bg-primary font-semibold text-primary-foreground">Adicionar · {brl(unit * qty)}</button>
        </div>
      </div>
    </div>
  );
}

const catIcon: Record<string, string> = { Lanches: "🍔", Pizzas: "🍕", Pratos: "🍽️", Bebidas: "🥤", Sobremesas: "🍰" };

function ProductImage({ p, className = "" }: { p: Product; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (p.imageUrl && !failed)
    return <img src={p.imageUrl} alt={p.name} loading="lazy" width={768} height={512} onError={() => setFailed(true)} className={`object-cover ${className}`} />;
  return <div className={`flex items-center justify-center bg-secondary text-4xl ${className}`} aria-hidden>{catIcon[p.category] ?? "🍴"}</div>;
}

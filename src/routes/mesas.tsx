import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { BellRing, Clock, Lock, Plus, Receipt, RotateCcw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { contaTotal, type TableStatus } from "@/lib/store";
import { useAcoesSalao, useSalao } from "@/lib/salao";
import { useQuery } from "@tanstack/react-query";
import { obterStatusServidor } from "@/server/admin.functions";
import { brl, minutesSince } from "@/lib/mock";
import { useTermo } from "@/lib/use-termo";

export const Route = createFileRoute("/mesas")({
  head: () => ({
    meta: [
      { title: "Atendimentos — FAST Mobile" },
      { name: "description", content: "Veja o que está livre, ocupado e aguardando conta em tempo real." },
      { property: "og:title", content: "Atendimentos — FAST Mobile" },
      { property: "og:description", content: "Situação de todos os atendimentos da loja." },
    ],
  }),
  component: Mesas,
});

const style: Record<TableStatus, string> = {
  livre: "border-border bg-card",
  ocupada: "border-primary/60 bg-primary/10",
  conta: "border-warning/70 bg-warning/15",
  bloqueada: "border-dashed border-border bg-muted/40",
};
const dot: Record<TableStatus, string> = { livre: "bg-success", ocupada: "bg-primary", conta: "bg-warning", bloqueada: "bg-muted-foreground" };

function Mesas() {
  const { tables, tickets, chamados, servicos, carregando } = useSalao();
  const { reiniciarDemo } = useAcoesSalao();
  const termo = useTermo();
  const label: Record<TableStatus, string> = { livre: "Livre", ocupada: termo.ocupada, conta: "Pediu conta", bloqueada: "Indisponível" };
  const { data: status } = useQuery({ queryKey: ["status-servidor"], queryFn: () => obterStatusServidor() });
  const [filter, setFilter] = useState<TableStatus | "todas">("todas");
  const list = tables.filter((t) => filter === "todas" || t.status === filter);
  const count = (s: TableStatus) => tables.filter((t) => t.status === s).length;

  return (
    <AppShell title={termo.Varios}>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {(["todas", "livre", "ocupada", "conta", ...(count("bloqueada") ? (["bloqueada"] as const) : [])] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={`rounded-full px-4 py-2 text-sm ${filter === f ? "bg-foreground text-background" : "bg-secondary text-muted-foreground"}`}>
            {f === "todas" ? `Todas (${tables.length})` : `${label[f]} (${count(f)})`}
          </button>
        ))}
        {status?.modo === "demo" && (
          <button onClick={() => confirm("Restaurar dados de demonstração em todos os aparelhos?") && reiniciarDemo()} className="ml-auto flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <RotateCcw className="h-3 w-3" /> Reiniciar demo
          </button>
        )}
      </div>
      {carregando && <p className="text-sm text-muted-foreground">Carregando {termo.varios}…</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {list.map((t) => {
          const total = contaTotal({ tickets, servicos }, t.id);
          const chamando = chamados.some((c) => c.tableId === t.id);
          const head = (
            <div className="flex items-start justify-between">
              <span className="flex items-center gap-2 font-display text-3xl font-bold">
                {String(t.id).padStart(2, "0")}
                {chamando && <BellRing className="h-5 w-5 animate-pulse text-warning" aria-label={`${termo.Um} chamando`} />}
              </span>
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className={`h-2 w-2 rounded-full ${dot[t.status]}`} />{t.situacaoFast ?? label[t.status]}
              </span>
            </div>
          );
          if (t.status === "bloqueada") {
            // Reservado, Bloqueado, Vinculado, Aguardando Fechamento, Inativo: o FAST não deixa lançar.
            return (
              <div key={t.id} className={`flex flex-col justify-between gap-3 rounded-2xl border-2 p-4 text-muted-foreground ${style[t.status]}`}>
                {head}
                <div className="flex items-center gap-1 text-xs"><Lock className="h-3 w-3" /> Não aceita lançamentos</div>
                {total > 0 && (
                  <Link to="/conta/$id" params={{ id: String(t.id) }}
                    className="flex h-10 items-center justify-center gap-1 rounded-lg bg-secondary text-xs font-semibold text-foreground active:scale-95">
                    <Receipt className="h-4 w-4" /> Ver conta · {brl(total)}
                  </Link>
                )}
              </div>
            );
          }
          if (t.status === "livre") {
            return (
              <Link key={t.id} to="/pedido/$id" params={{ id: String(t.id) }}
                className={`flex aspect-[4/3] flex-col justify-between rounded-2xl border-2 p-4 transition active:scale-[0.98] ${style[t.status]}`}>
                {head}
                <div className="text-xs text-muted-foreground">Toque para abrir</div>
              </Link>
            );
          }
          return (
            <div key={t.id} className={`flex flex-col gap-3 rounded-2xl border-2 p-4 ${style[t.status]}`}>
              {head}
              <div className="text-sm">
                <div className="font-semibold">{brl(total)}</div>
                <div className="flex items-center gap-1 text-xs text-muted-foreground"><Clock className="h-3 w-3" />
                  {/* Aberta no caixa do FAST: o FastMobile não sabe a hora nem o garçom. */}
                  {t.openedAt ? `${minutesSince(t.openedAt)} min · ${t.waiter ?? ""}` : "Em uso no FAST"}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Link to="/pedido/$id" params={{ id: String(t.id) }}
                  className="flex h-10 items-center justify-center gap-1 rounded-lg bg-secondary text-xs font-semibold active:scale-95">
                  <Plus className="h-4 w-4" /> Pedido
                </Link>
                <Link to="/conta/$id" params={{ id: String(t.id) }}
                  className="flex h-10 items-center justify-center gap-1 rounded-lg bg-primary text-xs font-semibold text-primary-foreground active:scale-95">
                  <Receipt className="h-4 w-4" /> Ver conta
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </AppShell>
  );
}

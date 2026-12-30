import { useEffect } from "react";
import { CheckCheck, UtensilsCrossed, Wine } from "lucide-react";
import { toast } from "sonner";

import { tocarAlerta } from "@/lib/alerta";
import { minutesSince } from "@/lib/mock";
import { useAcoesSalao, useSalao } from "@/lib/salao";
import type { Ticket } from "@/lib/salao-tipos";
import { useTermo } from "@/lib/use-termo";

/** Pedidos prontos já avisados neste aparelho; sobrevive à troca de tela para não bipar de novo. */
const avisados = new Set<string>();

const resumo = (t: Ticket) => t.items.map((i) => `${i.qty}× ${i.name}`).join(", ");

/**
 * Faixa das telas do garçom com os pedidos que a cozinha ou o bar marcaram como prontos.
 * O garçom toca "Entregue" ao levar à mesa: o pedido sai do monitor da cozinha e continua na conta.
 */
export function ProntosParaEntregar() {
  const { tickets } = useSalao();
  const { marcarEntregue } = useAcoesSalao();
  const termo = useTermo();
  const prontos = tickets.filter((t) => t.status === "pronto").sort((a, b) => a.createdAt - b.createdAt);

  useEffect(() => {
    const novos = prontos.filter((t) => !avisados.has(t.id));
    if (novos.length === 0) return;
    novos.forEach((t) => avisados.add(t.id));
    tocarAlerta();
    for (const t of novos) toast.success(`${termo.Um} ${t.tableId}: pronto para entregar`, { description: resumo(t), duration: 8000 });
  }, [prontos]);

  if (prontos.length === 0) return null;

  return (
    <div className="border-b border-success/40 bg-success/15">
      <ul className="mx-auto flex max-h-56 max-w-6xl flex-col gap-2 overflow-y-auto px-4 py-2" aria-label="Pedidos prontos para entregar">
        {prontos.map((t) => (
          <li key={t.id} className="flex items-center gap-3">
            {t.sector === "bar" ? <Wine className="h-5 w-5 shrink-0 text-success" /> : <UtensilsCrossed className="h-5 w-5 shrink-0 text-success" />}
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{termo.Um} {t.tableId} · pronto {t.sector === "bar" ? "no bar" : "na cozinha"}</div>
              <div className="truncate text-xs text-muted-foreground">{resumo(t)} · {t.waiter} · {minutesSince(t.createdAt)} min</div>
            </div>
            <button onClick={() => marcarEntregue(t.id)} className="flex h-9 shrink-0 items-center gap-1 rounded-lg bg-foreground px-3 text-sm font-semibold text-background active:scale-95">
              <CheckCheck className="h-4 w-4" /> Entregue
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

import { useEffect } from "react";
import { BellRing, Check, Receipt } from "lucide-react";
import { toast } from "sonner";

import { destravarSom, tocarAlerta } from "@/lib/alerta";
import { minutesSince } from "@/lib/mock";
import { useAcoesSalao, useSalao } from "@/lib/salao";
import type { Chamado } from "@/lib/salao-tipos";
import type { Termos } from "@/lib/termo";
import { useTermo } from "@/lib/use-termo";

/** Chamados já avisados neste aparelho; sobrevive à troca de tela para não bipar de novo. */
const avisados = new Set<string>();

export const textoChamado = (c: Chamado, t: Termos) =>
  c.motivo === "conta" ? `${t.Um} ${c.tableId} pediu a conta` : `${t.Um} ${c.tableId} chamou o garçom`;

/** Faixa de chamados das mesas, mostrada nas telas do garçom. Bipa e vibra quando chega um novo. */
export function Chamados() {
  const { chamados } = useSalao();
  const { atenderChamado } = useAcoesSalao();
  const t = useTermo();

  useEffect(() => {
    window.addEventListener("pointerdown", destravarSom);
    return () => window.removeEventListener("pointerdown", destravarSom);
  }, []);

  useEffect(() => {
    const novos = chamados.filter((c) => !avisados.has(c.id));
    if (novos.length === 0) return;
    novos.forEach((c) => avisados.add(c.id));
    tocarAlerta();
    for (const c of novos) toast.warning(textoChamado(c, t), { duration: 8000 });
  }, [chamados, t]);

  if (chamados.length === 0) return null;
  const ordenados = [...chamados].sort((a, b) => a.createdAt - b.createdAt);

  return (
    <div role="alert" className="border-b border-warning/40 bg-warning/15">
      <ul className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-2">
        {ordenados.map((c) => (
          <li key={c.id} className="flex items-center gap-3">
            {c.motivo === "conta" ? <Receipt className="h-5 w-5 shrink-0 text-warning" /> : <BellRing className="h-5 w-5 shrink-0 animate-pulse text-warning" />}
            <span className="min-w-0 flex-1 truncate font-semibold">{textoChamado(c, t)}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{minutesSince(c.createdAt)} min</span>
            <button onClick={() => atenderChamado(c.id)} className="flex h-9 shrink-0 items-center gap-1 rounded-lg bg-foreground px-3 text-sm font-semibold text-background active:scale-95">
              <Check className="h-4 w-4" /> Atender
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

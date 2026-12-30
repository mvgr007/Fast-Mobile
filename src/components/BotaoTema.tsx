import { Moon, Sun } from "lucide-react";

import { mudarTema, useTema } from "@/lib/tema";

/** Alterna entre o modo claro (parecido com o FAST) e o escuro, só neste aparelho. */
export function BotaoTema({ comTexto = false, className = "" }: { comTexto?: boolean; className?: string }) {
  const tema = useTema();
  const proximo = tema === "claro" ? "escuro" : "claro";
  const rotulo = proximo === "escuro" ? "Modo escuro" : "Modo claro";
  const Icone = proximo === "escuro" ? Moon : Sun;
  return (
    <button type="button" onClick={() => mudarTema(proximo)} aria-label={rotulo} title={rotulo}
      className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground ${className}`}>
      <Icone className="h-4 w-4" />{comTexto && <span>{rotulo}</span>}
    </button>
  );
}

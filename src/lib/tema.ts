import { useSyncExternalStore } from "react";

/**
 * Tema da tela, escolhido em cada aparelho: "claro" (padrão, parecido com o FAST) ou "escuro".
 * Fica no localStorage do aparelho e é aplicado por um script no <head>, antes de a página
 * aparecer, para a tela não piscar com o tema errado.
 */

export type Tema = "claro" | "escuro";

export const CHAVE_TEMA = "fast-mobile-tema";

/** Cor da barra do sistema (Android) em cada tema: o fundo da tela. */
export const COR_BARRA: Record<Tema, string> = { claro: "#eef0f3", escuro: "#1a1614" };

/** Roda no <head>, antes do React: põe a classe `dark` no <html> se o aparelho escolheu o escuro. */
export const SCRIPT_TEMA = `(function(){try{var e=localStorage.getItem(${JSON.stringify(CHAVE_TEMA)})==="escuro";var h=document.documentElement;h.classList.toggle("dark",e);h.style.colorScheme=e?"dark":"light";var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",e?${JSON.stringify(COR_BARRA.escuro)}:${JSON.stringify(COR_BARRA.claro)});}catch(_){}})();`;

const ouvintes = new Set<() => void>();

function lerTema(): Tema {
  try {
    return localStorage.getItem(CHAVE_TEMA) === "escuro" ? "escuro" : "claro";
  } catch {
    return "claro";
  }
}

function aplicar(tema: Tema) {
  const html = document.documentElement;
  html.classList.toggle("dark", tema === "escuro");
  html.style.colorScheme = tema === "escuro" ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", COR_BARRA[tema]);
}

export function mudarTema(tema: Tema) {
  try {
    localStorage.setItem(CHAVE_TEMA, tema);
  } catch {
    // Navegador sem armazenamento (aba anônima antiga): vale só até recarregar.
  }
  aplicar(tema);
  for (const o of ouvintes) o();
}

function assinar(o: () => void) {
  ouvintes.add(o);
  // Outra aba do mesmo aparelho trocou o tema.
  const deOutraAba = (e: StorageEvent) => {
    if (e.key !== CHAVE_TEMA) return;
    aplicar(lerTema());
    o();
  };
  window.addEventListener("storage", deOutraAba);
  return () => {
    ouvintes.delete(o);
    window.removeEventListener("storage", deOutraAba);
  };
}

/** No servidor a página sai no tema claro; no aparelho vale o que foi escolhido. */
export function useTema(): Tema {
  return useSyncExternalStore(assinar, lerTema, () => "claro");
}

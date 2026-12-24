/**
 * Tela cheia no navegador. Aberto pelo ícone da tela inicial o app já fica sem
 * barra de endereço; aberto numa aba comum (ex.: Android por http://), dá para
 * pedir tela cheia ao navegador, sempre a partir de um toque.
 * O Safari do iPhone não permite tela cheia em páginas: lá só pelo ícone.
 */

export function abertoComoApp() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: fullscreen)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function telaCheiaDisponivel() {
  return typeof document !== "undefined" && !!document.documentElement.requestFullscreen && !abertoComoApp();
}

export function entrarTelaCheia() {
  if (!telaCheiaDisponivel() || document.fullscreenElement) return;
  void document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
}

/**
 * Tenta fechar o app. O navegador só deixa uma página se fechar em alguns casos
 * (ex.: aberta pelo ícone no Android com pouco histórico); no iPhone e numa aba
 * comum ele ignora. Resolve `true` se a página continuou aberta.
 */
export async function tentarFecharApp(): Promise<boolean> {
  if (typeof window === "undefined") return true;
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  window.close();
  await new Promise((r) => setTimeout(r, 400));
  return !window.closed;
}

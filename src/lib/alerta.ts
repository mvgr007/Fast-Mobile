/**
 * Aviso sonoro e vibração para chamados das mesas.
 * Navegadores só liberam áudio depois de um toque na tela, por isso o
 * contexto de áudio é destravado no primeiro toque (ver destravarSom).
 */

let contexto: AudioContext | undefined;

function obterContexto() {
  if (typeof window === "undefined") return undefined;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return undefined;
  contexto ??= new Ctor();
  return contexto;
}

/** Chamar em um evento de toque/clique para o iOS permitir tocar sons depois. */
export function destravarSom() {
  const ctx = obterContexto();
  if (ctx?.state === "suspended") void ctx.resume().catch(() => {});
}

/** Dois bipes curtos e vibração (Android; o iPhone não permite vibrar pela web). */
export function tocarAlerta() {
  try {
    navigator.vibrate?.([200, 100, 200]);
  } catch { /* sem suporte */ }
  const ctx = obterContexto();
  if (!ctx || ctx.state !== "running") return;
  for (const atraso of [0, 0.25]) {
    const osc = ctx.createOscillator();
    const ganho = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    const inicio = ctx.currentTime + atraso;
    ganho.gain.setValueAtTime(0.0001, inicio);
    ganho.gain.exponentialRampToValueAtTime(0.4, inicio + 0.02);
    ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.18);
    osc.connect(ganho).connect(ctx.destination);
    osc.start(inicio);
    osc.stop(inicio + 0.2);
  }
}

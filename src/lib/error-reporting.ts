import { registrarErroInesperado } from "./logger";

/**
 * Registra no log diário (E901) um erro capturado pelo error boundary do React.
 * Em produção o React não repassa esses erros ao window.onerror, por isso o
 * boundary precisa chamar esta função explicitamente.
 */
export function reportarErroDeTela(error: unknown) {
  if (typeof window === "undefined") return;
  registrarErroInesperado(error, { origem: "Falha ao carregar ou renderizar a tela" });
}

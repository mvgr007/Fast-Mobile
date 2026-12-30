import { createFileRoute } from "@tanstack/react-router";

import { lerConfig } from "@/server/config.server";
import { lerFigura } from "@/server/figuras.server";

/**
 * Figura principal do produto, lida de D94_PRODUTOS_FIGURAS no banco do FAST.
 * Pública, como o cardápio: o tablet de autoatendimento também mostra as fotos.
 */
export const Route = createFileRoute("/figura/$codigo")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const codigo = params.codigo.trim();
        if (!codigo || codigo.length > 16) return new Response(null, { status: 404 });
        if ((await lerConfig()).modo !== "fast") return new Response(null, { status: 404 });
        try {
          const figura = await lerFigura(codigo);
          if (!figura) return new Response(null, { status: 404 });
          // Com versão no endereço, a figura não muda: o aparelho guarda por um dia.
          const versionada = new URL(request.url).searchParams.has("v");
          return new Response(new Uint8Array(figura.dados), {
            headers: {
              "Content-Type": figura.tipo,
              "Cache-Control": versionada ? "public, max-age=86400" : "no-cache",
              "X-Content-Type-Options": "nosniff",
            },
          });
        } catch (erro) {
          console.error("[figura]", erro);
          return new Response(null, { status: 503 });
        }
      },
    },
  },
});

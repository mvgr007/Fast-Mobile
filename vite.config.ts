import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

export default defineConfig(({ command }) => ({
  server: {
    port: 3000,
    // Escuta na rede local para testar no celular/tablet durante o desenvolvimento.
    host: true,
    // Não vigiar o build nem os dados do servidor: no Windows, `npm run build`
    // com o dev rodando travava o watcher (EBUSY) e derrubava o servidor.
    watch: { ignored: ["**/.output/**", "**/data/**"] },
  },
  resolve: {
    dedupe: ["react", "react-dom", "@tanstack/react-router", "@tanstack/react-start"],
  },
  plugins: [
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tailwindcss(),
    tanstackStart({
      // src/server.ts envolve o entry do TanStack Start com a página de erro (E901).
      server: { entry: "server" },
    }),
    // Build para Node: gera .output/server/index.mjs, executado com `npm start` na loja.
    ...(command === "build" ? [nitro({ preset: "node-server" })] : []),
    viteReact(),
  ],
}));

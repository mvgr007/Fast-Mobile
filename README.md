# FastMobile

Versão web para celulares e tablets (Android e iOS) do **Insertsoft FAST**, voltada para restaurantes: pedidos do garçom na mesa, autoatendimento em tablet fixo, cozinha e fechamento de conta.

O FastMobile funciona como **mais um cliente do FAST**. Um pequeno servidor Node roda na rede da loja, conecta no SQL Server do FAST com os mesmos parâmetros de um posto do FAST (servidor, instância ou porta, banco, usuário e senha) e entrega o app para os aparelhos pelo navegador.

```
 Celulares e tablets ──Wi-Fi──► Servidor FastMobile (Node, porta 3000) ──► SQL Server do FAST
       (navegador)                 data/config.json com a conexão
```

O FAST continua sendo a fonte da verdade: produtos, categorias, mesas e preços vêm do banco dele.

## Requisitos

- Node.js 22 ou mais recente
- Acesso de rede ao SQL Server do FAST (TCP 1433 ou a porta da instância; UDP 1434 quando usar instância nomeada)

## Desenvolvimento

```sh
npm install
npm run dev        # http://localhost:3000
npm test
npm run typecheck
```

## Produção na loja

```sh
npm ci
npm run build
npm start          # sobe .output/server/index.mjs na porta 3000
```

- Para mudar a porta, use a variável `PORT` (ex.: `PORT=8080`).
- Nos aparelhos, abra `http://IP-DO-SERVIDOR:3000` no navegador e use "Adicionar à tela inicial".
- Libere a porta no firewall do Windows do servidor.

## Configurar a conexão com o FAST

1. Abra **Configurações** no app. A senha inicial de administrador é `0000` e deve ser trocada logo na primeira vez.
2. Escolha **Banco do FAST** e informe servidor, instância (ou porta), banco, usuário e senha do SQL Server.
3. Clique em **Testar conexão** e depois em **Salvar conexão**.

A configuração fica em `data/config.json`, ao lado da aplicação, ou na pasta definida em `FASTMOBILE_DATA_DIR`. Esse arquivo contém a senha do banco: ele não vai para o Git e só deve ser acessível ao usuário do Windows que roda o serviço. Use um usuário do SQL Server exclusivo do FastMobile, com o mínimo de permissões.

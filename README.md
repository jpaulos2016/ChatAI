# Mosaico Chat

Interface web moderna, leve e open-source de chat multi-IA via API (**BYOK — Bring Your Own Key**), sem paywalls, sem anúncios, sem telemetria comercial e sem dependências nativas pesadas de ML.

Projetada especificamente para rodar estável em servidores antigos com pouca RAM (ex.: **Debian Trixie 13**, **Intel Pentium Dual E2180**, **4 GB RAM**, sem SSE4.1/4.2/AVX/AVX2).

## Destaques técnicos

- **Zero risco de `SIGILL` / exit 132:** não usa PyTorch, ONNX, Chroma, pgvector nem addons nativos C++ (`node-gyp`). A persistência **SQLite** usa `sql.js/dist/sql-asm-memory-growth.js` (JavaScript puro em arquivo `.sqlite` único).
- **Multi-provedor com streaming SSE padronizado:**
  - Google Gemini (`@google/genai` via Interactions API)
  - OpenAI (ChatGPT API)
  - Anthropic (Claude Messages API)
  - xAI (Grok API)
  - OpenAI-Compatível (OpenRouter, Groq, vLLM ou Ollama externo)
- **Modo Único e Modo Comparar:** compare 2 ou 3 modelos lado a lado no mesmo prompt com streaming paralelo e botões independentes de parar/tentar novamente.
- **Interface leve (tema escuro padrão + claro):** Markdown seguro (sem `dangerouslySetInnerHTML`), syntax highlight leve, botão copiar código, gerenciamento completo de conversas (criar, buscar, renomear, apagar, exportar `.md`/`.json`).
- **Segurança para LAN / Tailscale:**
  - Chaves de API ficam exclusivamente no backend (chaves salvas pelo painel são criptografadas com **AES-256-GCM** no SQLite).
  - Acesso protegido por senha (`scrypt` + comparação em tempo constante) e sessão `Bearer` temporária mantida apenas em memória no navegador.
  - Rate limiting por IP, timeouts com `AbortController`, cancelamento ao desconectar o cliente e bloqueio de IPs privados/metadados por padrão (`ALLOW_PRIVATE_ENDPOINTS=false`).

## Estrutura de pastas

```text
.
├── server.ts                    # Backend Express, APIs, auth e servidor estático/Vite
├── server/
│   ├── config.ts                # Catálogo de provedores e variáveis de ambiente
│   ├── db.ts                    # SQLite puro JS (sql-asm) + cofre AES-256-GCM
│   ├── auth.ts                  # Hash scrypt, sessões Bearer e rate limiter
│   └── providers/
│       ├── types.ts             # Contrato SSE e classificação de erros em português
│       ├── gemini.ts            # Adaptador Google Gemini (@google/genai)
│       ├── openaiCompat.ts      # Adaptador OpenAI, xAI Grok e Custom OpenAI-compatible
│       ├── anthropic.ts         # Adaptador Anthropic Messages SSE
│       └── index.ts             # Roteador de provedores
├── src/
│   ├── App.tsx                  # Shell principal, estado de streaming e comparação
│   ├── types.ts                 # Tipos compartilhados no frontend
│   ├── index.css                # Tailwind v4 com @custom-variant dark e tipografia
│   ├── lib/api.ts               # Cliente HTTP e parser de stream SSE
│   └── components/
│       ├── AuthScreen.tsx       # Setup de senha inicial e login local
│       ├── Sidebar.tsx          # Lista, busca, renomear, apagar, tema e sair
│       ├── Composer.tsx         # Seletor de provedor/modelo, modo comparar e prompt
│       ├── MessageItem.tsx      # Mensagens, metadados limpos, copiar e retry
│       ├── MarkdownRenderer.tsx # Markdown seguro + highlight leve + copiar código
│       └── SettingsModal.tsx    # Painel protegido de chaves BYOK e senha local
├── deploy/
│   └── mosaico-chat.service     # Unit systemd pronta para Debian Trixie
├── Dockerfile                   # Build multi-stage enxuto (node:22-slim)
├── docker-compose.yml           # Execução opcional em container na porta 3080
└── .env.example                 # Modelo de configuração
```

## Instalação passo a passo no Debian Trixie (13)

### 1. Instalar Node.js 22 (sem ferramentas de build pesadas)

```bash
sudo apt update
sudo apt install -y ca-certificates curl git openssl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v   # esperado: v22.x
```

> Não é necessário instalar `build-essential`, Python, PyTorch nem drivers GPU.

### 2. Clonar e compilar o projeto

```bash
sudo mkdir -p /opt/mosaico-chat
sudo chown "$USER":"$USER" /opt/mosaico-chat
git clone <URL_DO_REPOSITORIO> /opt/mosaico-chat
cd /opt/mosaico-chat

npm ci --no-audit --no-fund || npm install --no-audit --no-fund
npm run build
```

> O `npm run build` gera `dist/` (frontend estático otimizado) e `dist/server.js` (backend compilado). Em produção, o servidor **não** roda Vite nem `tsx`.

### 3. Configurar o arquivo `.env`

```bash
cp .env.example .env
chmod 600 .env
```

Gere uma chave mestra para o cofre AES-256-GCM:

```bash
openssl rand -hex 32
```

Edite `.env`:

```env
PORT=3080
HOST=0.0.0.0
DB_PATH=./data/mosaico.sqlite
ADMIN_PASSWORD=sua-senha-forte-aqui
APP_MASTER_KEY=<cole-a-chave-hex-gerada>

GEMINI_API_KEY=sua-chave-gemini
# OPENAI_API_KEY=
# ANTHROPIC_API_KEY=
# XAI_API_KEY=

# Opcional: liberar Ollama em outro computador da LAN (ex.: http://192.168.1.50:11434/v1)
ALLOW_PRIVATE_ENDPOINTS=false
```

### 4. Executar manualmente para teste inicial

```bash
NODE_ENV=production NODE_OPTIONS="--max-old-space-size=192" node dist/server.js
```

Acesse `http://<IP_DO_SERVIDOR>:3080` ou via Tailscale `http://homelfcs:3080`.

### 5. Instalar como serviço `systemd`

```bash
sudo useradd --system --home /opt/mosaico-chat --shell /usr/sbin/nologin mosaico
sudo mkdir -p /opt/mosaico-chat/data
sudo chown -R mosaico:mosaico /opt/mosaico-chat
sudo chmod 600 /opt/mosaico-chat/.env

sudo cp /opt/mosaico-chat/deploy/mosaico-chat.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mosaico-chat
sudo systemctl status mosaico-chat
```

### 6. Execução alternativa com Docker

```bash
cp .env.example .env
# Edite ADMIN_PASSWORD, APP_MASTER_KEY e chaves no .env
docker compose up -d --build
```

## Verificação no Debian 13 (porta 3080, `curl` e consumo de RAM)

### Checar serviço e saúde HTTP

```bash
curl -sS http://127.0.0.1:3080/api/health
# Saída esperada: {"ok":true,"uptimeSec":...}
```

### Verificar porta escutando

```bash
ss -tlnp | grep 3080
```

### Testar login e stream SSE via `curl`

```bash
# 1. Autenticar e capturar token temporário
TOKEN=$(curl -sS -X POST http://127.0.0.1:3080/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"password":"sua-senha-forte-aqui"}' | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(d.token||'');")

# 2. Listar provedores configurados (chaves nunca são exibidas)
curl -sS http://127.0.0.1:3080/api/providers \
  -H "Authorization: Bearer $TOKEN"

# 3. Criar conversa e testar streaming SSE
CONV_ID=$(curl -sS -X POST http://127.0.0.1:3080/api/conversations \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"provider":"gemini","model":"gemini-helium"}' | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(d.conversation.id);")

GROUP_ID=$(curl -sS -X POST "http://127.0.0.1:3080/api/conversations/${CONV_ID}/user-message" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"content":"Responda apenas: OK"}' | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(d.groupId);")

curl -N -sS -X POST http://127.0.0.1:3080/api/chat/stream \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"conversationId\":\"${CONV_ID}\",\"provider\":\"gemini\",\"model\":\"gemini-helium\",\"groupId\":\"${GROUP_ID}\"}"
```

### Medir consumo real de memória

```bash
ps -o pid,rss,vsz,comm -C node
free -h
systemctl show mosaico-chat -p MemoryCurrent
```

O processo Node em produção costuma ficar na faixa de **55–95 MB RSS** em repouso.

### Confirmar compatibilidade da CPU (E2180)

```bash
lscpu | grep -E "Model name|Flags"
# Ausência de sse4_1/sse4_2/avx não afeta o Mosaico Chat (sem binários nativos).
```

## Proxy reverso (Caddy ou Nginx)

O backend já envia `X-Accel-Buffering: no`, `Cache-Control: no-cache, no-transform` e `trust proxy = 1` para streaming SSE sem travamentos:

**Caddy:**
```caddyfile
chat.homelfcs.ts.net {
  reverse_proxy 127.0.0.1:3080 {
    flush_interval -1
  }
}
```

**Nginx:**
```nginx
location / {
  proxy_pass http://127.0.0.1:3080;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_buffering off;
  proxy_read_timeout 180s;
}
```

## Licença

MIT — livre para uso pessoal, modificação e hospedagem própria.

# Deploy

## Recommended: VPS + Docker Compose

This repository includes a production Docker setup:

- `Dockerfile` builds the Next.js app image in GitHub Actions.
- `docker-compose.prod.yml` runs the published app image and PostgreSQL.
- `docker/entrypoint.sh` runs `prisma migrate deploy` before starting the app.
- `docker-compose.caddy.yml` optionally adds HTTPS via Caddy.

### 1. Prepare VPS

Install Docker and the Compose plugin:

```bash
sudo apt update
sudo apt install -y ca-certificates curl gnupg
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER"
```

Log out and back in after adding the user to the `docker` group.

### 2. Prepare App Directory

GitHub Actions uploads only deployment files to the VPS:

- `docker-compose.prod.yml`
- `docker-compose.caddy.yml`
- `docker/Caddyfile`
- `scripts/deploy-vps.sh`
- `.env.production`

The application source is not built on the VPS.

### 3. Create Production Env

On the VPS:

```bash
cd /opt/word_learning
cp .env.production.example .env.production
openssl rand -base64 32
```

Edit `.env.production`:

```env
APP_IMAGE=ghcr.io/your-owner/your-repo:latest
APP_BIND=0.0.0.0
APP_PORT=3000
RUN_MIGRATIONS=true

POSTGRES_DB=word_learning
POSTGRES_USER=word_learning
POSTGRES_PASSWORD=use-a-long-random-password

AUTH_SECRET=output-from-openssl-rand-base64-32
ADMIN_EMAILS=your-admin-email@example.com

AI_PROVIDER=gemini
GEMINI_API_KEY=your-new-gemini-api-key
GEMINI_MODEL=gemini-flash-latest
GEMINI_BASE_URL=https://generativelanguage.googleapis.com/v1beta
GEMINI_TIMEOUT_MS=30000

GROQ_API_KEY=
GROQ_MODEL=qwen/qwen3.8-27b
GROQ_SENTENCE_MODEL=qwen/qwen3.8-27b
GROQ_BASE_URL=https://api.groq.com/openai/v1
GROQ_TIMEOUT_MS=20000
GROQ_MAX_CONCURRENCY=1
GROQ_QUEUE_MAX_SIZE=20
GROQ_QUEUE_TIMEOUT_MS=15000
GROQ_GLOBAL_RPM=25
GROQ_GLOBAL_RPD=900

GENERATION_RATE_LIMIT_RPM=5
GENERATION_RATE_LIMIT_RPD=200
```

Use a new Gemini key. Do not reuse a key that was pasted into chat or logs.

### 4. Start

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml pull
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```

Check logs:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f app
```

The app will be available at:

```text
http://your-vps-ip:3000
```

### 5. HTTPS With Domain

Point your domain A-record to the VPS IP.

Set in `.env.production`:

```env
DOMAIN=your-domain.com
APP_BIND=127.0.0.1
```

Run:

```bash
docker compose --env-file .env.production \
  -f docker-compose.prod.yml \
  -f docker-compose.caddy.yml \
  pull

docker compose --env-file .env.production \
  -f docker-compose.prod.yml \
  -f docker-compose.caddy.yml \
  up -d
```

The app will be available at:

```text
https://your-domain.com
```

### 6. Update Deploy

Set `APP_IMAGE` to the new image tag, then:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml pull app
docker compose --env-file .env.production -f docker-compose.prod.yml up -d app
```

### 7. Optional Seed

Run only if you want the demo account:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml exec app npm run db:seed
```

Demo account:

```text
demo@example.com
demo12345
```

For public production, avoid keeping the demo user with this password.

## CI/CD With GitHub Actions

- `.github/workflows/ci.yml` runs pull request checks.
- Pushes to `main` or `master` run **Test** and **Build and Push Image** in `.github/workflows/deploy-vps.yml`. Images are tagged with the commit SHA.
- **Deploy to VPS** runs after a successful build when the repository variable `AUTO_DEPLOY` is `true`. With `false` or an empty value, the run ends after publishing the image.

### GitHub Actions settings

In **Settings → Secrets and variables → Actions**, set the repository secret `VPS_CI_SSH_KEY` to the private key for the restricted deployment account. Add repository variables `VPS_HOST`, `VPS_USER`, and `VPS_SSH_KNOWN_HOSTS`. Use the verified SSH host key in OpenSSH known-hosts format. Set `VPS_PORT` when SSH runs on a port other than `22`.

Set `AUTO_DEPLOY` to `true` for automatic deployment or `false` for manual releases. Keep database passwords, authentication secrets and provider configuration in the existing `.env.production` on the VPS. Image deployments update only `APP_IMAGE` after the health check.

### Groq Rate Limits

The app applies two local protection layers before calling Groq:

- per-user generation throttling: `GENERATION_RATE_LIMIT_RPM` and `GENERATION_RATE_LIMIT_RPD`;
- global provider throttling: `GROQ_GLOBAL_RPM`, `GROQ_GLOBAL_RPD`, `GROQ_MAX_CONCURRENCY`, `GROQ_QUEUE_MAX_SIZE`, `GROQ_QUEUE_TIMEOUT_MS`.

Default production-safe values:

```env
GROQ_MAX_CONCURRENCY=1
GROQ_QUEUE_MAX_SIZE=20
GROQ_QUEUE_TIMEOUT_MS=15000
GROQ_GLOBAL_RPM=25
GROQ_GLOBAL_RPD=900
GENERATION_RATE_LIMIT_RPM=5
GENERATION_RATE_LIMIT_RPD=200
```

The current limiter is in-memory and works only inside one Node.js process. For multiple replicas, move these counters and the queue to Redis or another shared external store.

### Attach CI to the existing VPS stack

Run the initial Docker Compose setup before enabling CI. Install `scripts/deploy-vps-image.sh` as `/usr/local/sbin/dublind-ci-deploy` and give the dedicated CI public key a forced command in the deployment user's `authorized_keys`. The command arguments identify the existing application directory, Compose project, GHCR repository and public login URL.

```text
restrict,command="/usr/local/sbin/dublind-ci-deploy /opt/dublind/release-20261222 dublind ghcr.io/allaberenov/wordlearning https://dublind.ru/login" ssh-ed25519 <CI public key>
```

The `preflight` SSH command checks the running stack, database migration history and login URL. The deployment command checks the image against the database's applied migrations, replaces only the app container and checks the public login page. If the check fails, it restarts the previous app.

### Run a manual release

Open **Actions → Deploy VPS → Run workflow** and select `main` or `master`. Leave `image_sha` empty to deploy that branch's current commit, or pass the full SHA of a previously built commit on the branch. Run the deployment after its image is available in GHCR. A manual release runs the deploy job alone.

## Alternative: Vercel + Managed PostgreSQL

This app is a full-stack Next.js application. It cannot be deployed as a static site because it uses:

- Next.js API routes;
- server-side sessions;
- Prisma;
- PostgreSQL;
- Gemini/OpenAI/Ollama backend generation providers.

For production, use a hosted PostgreSQL database such as Vercel Postgres, Neon, Supabase, Railway Postgres, or any PostgreSQL server reachable from Vercel.

## Required Production Environment Variables

Set these in the hosting provider dashboard:

```env
DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require"
AUTH_SECRET="generate-a-long-random-secret"
ADMIN_EMAILS="your-admin-email@example.com"

AI_PROVIDER="gemini"
GEMINI_API_KEY="your-production-gemini-key"
GEMINI_MODEL="gemini-flash-latest"
GEMINI_BASE_URL="https://generativelanguage.googleapis.com/v1beta"
GEMINI_TIMEOUT_MS="30000"

GROQ_API_KEY=""
GROQ_MODEL="qwen/qwen3.8-27b"
GROQ_SENTENCE_MODEL="qwen/qwen3.8-27b"
GROQ_BASE_URL="https://api.groq.com/openai/v1"
GROQ_TIMEOUT_MS="20000"
GROQ_MAX_CONCURRENCY="1"
GROQ_QUEUE_MAX_SIZE="20"
GROQ_QUEUE_TIMEOUT_MS="15000"
GROQ_GLOBAL_RPM="25"
GROQ_GLOBAL_RPD="900"

GENERATION_RATE_LIMIT_RPM="5"
GENERATION_RATE_LIMIT_RPD="200"

OPENAI_API_KEY=""
OPENAI_MODEL="gpt-4o-mini"
```

Generate `AUTH_SECRET`:

```bash
openssl rand -base64 32
```

Do not use `localhost` in `DATABASE_URL` for production.

## First Deploy Flow

1. Install dependencies:

```bash
npm install
```

2. Create or attach a production PostgreSQL database.

3. Set environment variables in Vercel.

4. Apply database migrations against the production database:

```bash
DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require" npm run db:deploy
```

5. Deploy:

```bash
npx vercel --prod
```

## Optional Seed

Run seed only if you want the demo account in production:

```bash
DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require" npm run db:seed
```

Demo account:

```text
demo@example.com
demo12345
```

For a real public deployment, avoid seeding the demo user or change its password immediately.

## Gemini Key Safety

If an API key was pasted into chat, terminal output, screenshots, or logs, revoke it and create a new key before production deploy.

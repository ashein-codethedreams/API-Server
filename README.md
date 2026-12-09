## Setup

1. Install dependencies with `npm install`.
2. Create `.env` from `.env.example`, set the PostgreSQL credentials, and replace
   `JWT_SECRET=change-me` with a private, randomly generated secret of at least
   32 characters. On macOS, generate one with `openssl rand -base64 32`.
   `CORS_ORIGINS` is a comma-separated allowlist for browser frontends; the
   example allows the common Vite development origins.
3. Start the local PostgreSQL database with `docker compose up -d db`.
4. Run `npm run db:migrate`. This also handles databases set up with the
   original manual todo and authentication SQL. It checks existing schema
   objects and applies missing ownership changes before recording the migration.
5. Run the API tests with `npm test`, then start the API with `npm run dev` and
   open http://localhost:3000.

## Register and sign in

1. On the home page, enter your email and password. New accounts require a
   password between 12 and 128 characters; signing in accepts existing
   passwords between 1 and 128 characters.
2. Select **Create account** to register. You will be signed in automatically.
3. To return later, enter the same credentials and select **Sign in**.
4. Add and remove todos in **Your workspace**. Todos are private to the account.

The browser keeps the access token in memory only. Reloading the page signs you
out; sign in again to continue.

## Use the API from a frontend

The REST API works with any frontend that can send HTTP requests. For example,
create an account and list todos with `fetch`:

```js
const authResponse = await fetch("http://localhost:3000/auth/register", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    email: "you@example.com",
    password: "a-long-test-password",
  }),
});
if (!authResponse.ok) throw new Error("Registration failed");
const { accessToken } = await authResponse.json();

const todosResponse = await fetch("http://localhost:3000/todos?page=1&limit=20", {
  headers: { Authorization: `Bearer ${accessToken}` },
});
const todos = await todosResponse.json();
```

For TypeScript frontends, `src/client.ts` exports a Hono RPC client inferred from
the route handlers. Pass a token getter so requests use the latest access token:

```ts
import { createApiClient } from "./src/client";

let accessToken: string | undefined;
const api = createApiClient("http://localhost:3000", () => accessToken);

const registration = await api.auth.register.$post({
  json: { email: "you@example.com", password: "a-long-test-password" },
});
if (registration.status !== 201) throw new Error("Registration failed");
accessToken = (await registration.json()).accessToken;

const todos = await api.todos.$get({ query: { page: "1", limit: "20" } });
const result = await todos.json();
```

The client uses Hono RPC for typed requests and responses; the HTTP endpoints
remain available to JavaScript, mobile, and other non-TypeScript clients. When
your frontend runs on a different origin, add it to `CORS_ORIGINS` and restart
the API.

## Authentication

Register with `POST /auth/register` using an email and a 12–128 character
password. Sign in with `POST /auth/login`; existing passwords from 1–128
characters are accepted. Both endpoints return a one-hour HS256 bearer access
token. Send it as
`Authorization: Bearer <accessToken>` when calling `/todos`.

Todo records belong to the authenticated user. Existing todos are left with a
null owner by the migration and are not returned by the authenticated API.
The home page provides a sign-in/registration form and a private todo manager;
its access token stays in memory and is cleared when signing out or reloading.

## API middleware and pagination

- Registration and login share an in-memory limit of 10 requests per client per
  15 minutes. It is intended for this single-process Node server; use a shared
  store before running multiple instances.
- API validation errors return a JSON `error` and field-level `details`.
  Unexpected failures return a generic JSON error and request ID; server logs
  record the request ID, method, path, and error type without logging request
  bodies or database error messages.
- Security headers are added to responses. HSTS is enabled when
  `NODE_ENV=production`.
- Cross-origin browser requests are allowed only from `CORS_ORIGINS`. Same-origin
  requests need no CORS configuration.
- `GET /todos` returns `{ data, pagination }`. `page` defaults to `1`; `limit`
  defaults to `20` and must be between `1` and `100`. Pages are ordered by
  descending todo ID, and page numbers above `1,000,000` are rejected. The home
  page includes previous/next controls when there is more than one page.

The test suite uses the configured PostgreSQL database and removes its
temporary accounts and todos when complete. Run it only against a development
or test database, not a production database.

## Deploying to Vercel

Use the Hono framework preset and Node.js 24. In the Vercel project's
Environment Variables settings, configure `DB_HOST`, `DB_PORT`, `DB_USER`,
`DB_PASSWORD`, `DB_NAME`, and a private `JWT_SECRET` of at least 32 characters
for each environment you deploy. Use a PostgreSQL host reachable from Vercel.
Local Docker credentials only apply to local development. Apply migrations to
the intended database before using account and todo endpoints.

Redeploy after changing environment variables. The Vercel build invokes the
application handler for `/` and `/health` and reports invalid configuration
keys in the build log. After deployment, `GET /health` should return `200 OK`
with body `OK`. This endpoint checks application startup. The GitHub push and
pull-request checks also run the database-backed tests on disposable PostgreSQL.

When GitHub receives a successful Production deployment status with a public
deployment URL, the Production health workflow checks that deployment's
`/health` response. Protected deployment URLs require authenticated access.

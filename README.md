## Setup

1. Install dependencies with `npm install`.
2. Create `.env` from `.env.example`, set the PostgreSQL credentials, and replace
   `JWT_SECRET=change-me` with a private, randomly generated secret of at least
   32 characters. On macOS, generate one with `openssl rand -base64 32`.
   `CORS_ORIGINS` is a comma-separated allowlist for browser frontends; the
   example allows the common Vite development origins.
3. Start the local PostgreSQL database with `docker compose up -d db`.
4. Apply the existing schema and auth migrations in order. If the original todo
   table has not been created yet, apply its migration first:

   ```sh
   docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < src/db/migrations/20260926160710_equal_mongoose/migration.sql
   ```

   Then apply the authentication migration:

   ```sh
   docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < src/db/migrations/20261010230200_jwt_auth/migration.sql
   ```

   Do not reapply a migration to a database where its tables/columns already
   exist.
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

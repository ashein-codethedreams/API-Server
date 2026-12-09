import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, test } from "node:test"
import { Hono } from "hono"
import { requestId } from "hono/request-id"
import { eq } from "drizzle-orm"
import { app } from "../src/app.ts"
import { createApiClient } from "../src/client.ts"
import { db } from "../src/db/db.ts"
import { UserTable } from "../src/db/schema/users.ts"
import { loginCredentialsSchema, registerCredentialsSchema } from "../src/routes/auth-schemas.ts"
import { createAccessToken, type AppEnv } from "../src/middleware/auth.ts"
import { handleAppError } from "../src/middleware/error-handler.ts"

after(async () => {
  await db.$client.end()
})

test("OpenAPI documents the paginated todo response and bearer authentication", async () => {
  const response = await app.request("/doc")
  const document = await response.json()

  assert.equal(response.status, 200)
  assert.deepEqual(document.paths["/todos"].get.responses["200"].content["application/json"].schema, {
    $ref: "#/components/schemas/TodoPage",
  })
  assert.deepEqual(document.components.schemas.TodoPage.required, ["data", "pagination"])
  assert.equal(document.components.securitySchemes.BearerAuth.scheme, "bearer")
  assert.deepEqual(document.components.schemas.UpdateTodo.required, ["title"])
  assert.equal(document.components.schemas.CreateTodo.properties.title.maxLength, 200)
  assert.equal(document.paths["/auth/login"].post.requestBody.content["application/json"].schema.$ref,
    "#/components/schemas/LoginCredentials")
})

test("todo requests reject invalid titles, empty updates, and malformed IDs", async () => {
  const accessToken = await createAccessToken({ id: 1, email: "test@example.com" })
  const headers = {
    "content-type": "application/json",
    authorization: `Bearer ${accessToken}`,
  }

  for (const title of ["", "   ", "x".repeat(201)]) {
    const response = await app.request("/todos", {
      method: "POST",
      headers,
      body: JSON.stringify({ title }),
    })
    assert.equal(response.status, 400)
  }

  const emptyUpdate = await app.request("/todos/1", {
    method: "PUT",
    headers,
    body: "{}",
  })
  assert.equal(emptyUpdate.status, 400)

  const invalidId = await app.request("/todos/not-an-id", { headers })
  assert.equal(invalidId.status, 400)
})

test("sign-in accepts existing passwords shorter than the registration minimum", () => {
  const credentials = { email: "person@example.com", password: "legacy" }

  assert.equal(loginCredentialsSchema.safeParse(credentials).success, true)
  assert.equal(registerCredentialsSchema.safeParse(credentials).success, false)
})

test("the typed Hono client can call the API", async () => {
  let accessToken: string | undefined
  const client = createApiClient("http://localhost", () => accessToken)
  const registrationArgs: Parameters<typeof client.auth.register.$post>[0] = {
    json: { email: "test@example.com", password: "a-long-test-password" },
  }
  const todoQuery: Parameters<typeof client.todos.$get>[0] = {
    query: { page: "1", limit: "20" },
  }
  accessToken = "current-token"
  let authorization: string | null = null
  const response = await client.health.$get(undefined, {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      authorization = new Headers(init?.headers).get("authorization")
      return app.request(input instanceof Request ? input : input.toString(), init)
    },
  })

  assert.equal(authorization, "Bearer current-token")
  assert.equal(response.status, 200)
  assert.equal(await response.text(), "OK")
  assert.equal(registrationArgs.json.email, "test@example.com")
  assert.equal(todoQuery.query.page, "1")
})

test("health responses include security headers and allow configured frontend origins", async () => {
  const response = await app.request("/health", {
    headers: { origin: "http://localhost:5173" },
  })

  assert.equal(response.status, 200)
  assert.equal(response.headers.get("x-content-type-options"), "nosniff")
  assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:5173")
  assert.equal(response.headers.get("vary"), "Origin")

  const preflight = await app.request("/auth/login", {
    method: "OPTIONS",
    headers: {
      origin: "http://localhost:5173",
      "access-control-request-method": "POST",
      "access-control-request-headers": "authorization,content-type",
    },
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get("access-control-allow-origin"), "http://localhost:5173")
  assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /Authorization/i)

  const deniedOrigin = await app.request("/health", {
    headers: { origin: "https://untrusted.example" },
  })
  assert.equal(deniedOrigin.headers.get("access-control-allow-origin"), null)
})

test("unexpected failures return sanitized JSON tied to the request ID", async () => {
  const testApp = new Hono<AppEnv>()
  testApp.use(requestId())
  testApp.onError(handleAppError)
  testApp.get("/failure", () => {
    throw new Error("sensitive database details")
  })

  const response = await testApp.request("/failure")
  const requestIdHeader = response.headers.get("x-request-id")

  assert.equal(response.status, 500)
  assert.ok(requestIdHeader)
  assert.deepEqual(await response.json(), {
    error: "Internal Server Error",
    requestId: requestIdHeader,
  })
})

test("accounts receive private, paginated todo access after signing in", async () => {
  const uniqueId = randomUUID()
  const email = `auth-test-${uniqueId}@example.invalid`
  const otherEmail = `auth-test-other-${uniqueId}@example.invalid`
  const password = "test-only-password-123"

  try {
    const unauthenticated = await app.request("/todos")
    assert.equal(unauthenticated.status, 401)

    const registration = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    })
    assert.equal(registration.status, 201)
    const registered = await registration.json()
    assert.equal(typeof registered.accessToken, "string")
    assert.equal(registered.user.email, email)
    assert.equal("passwordHash" in registered.user, false)

    const invalidRegistration = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "invalid", password: "short" }),
    })
    assert.equal(invalidRegistration.status, 400)
    assert.equal((await invalidRegistration.json()).error, "Invalid request body")

    const duplicate = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    })
    assert.equal(duplicate.status, 409)

    const invalidSignIn = await app.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: "wrong-password-123" }),
    })
    assert.equal(invalidSignIn.status, 401)

    const signIn = await app.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    })
    assert.equal(signIn.status, 200)
    const { accessToken } = await signIn.json()

    let firstTodoId: number | undefined
    for (const title of ["first", "second", "third"]) {
      const created = await app.request("/todos", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ title }),
      })
      assert.equal(created.status, 201)
      if (!firstTodoId) firstTodoId = (await created.json()).id
    }

    const otherRegistration = await app.request("/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: otherEmail, password }),
    })
    assert.equal(otherRegistration.status, 201)
    const otherToken = (await otherRegistration.json()).accessToken
    const privateTodo = await app.request(`/todos/${firstTodoId}`, {
      headers: { authorization: `Bearer ${otherToken}` },
    })
    assert.equal(privateTodo.status, 404)

    const firstPage = await app.request("/todos?page=1&limit=2", {
      headers: { authorization: `Bearer ${accessToken}` },
    })
    assert.equal(firstPage.status, 200)
    const page = await firstPage.json()
    assert.equal(page.data.length, 2)
    assert.deepEqual(page.pagination, {
      page: 1,
      limit: 2,
      totalItems: 3,
      totalPages: 2,
    })

    const invalidPage = await app.request("/todos?page=0&limit=101", {
      headers: { authorization: `Bearer ${accessToken}` },
    })
    assert.equal(invalidPage.status, 400)
    assert.equal((await invalidPage.json()).error, "Invalid query parameters")

    const todoUrl = `/todos/${firstTodoId}`
    const headers = { authorization: `Bearer ${accessToken}`, "content-type": "application/json" }
    const update = { method: "PUT", headers, body: JSON.stringify({ title: "updated" }) }
    const otherHeaders = { ...headers, authorization: `Bearer ${otherToken}` }

    assert.equal((await app.request(todoUrl, { ...update, headers: otherHeaders })).status, 404)
    assert.equal((await app.request(todoUrl, { method: "DELETE", headers: otherHeaders })).status, 404)
    assert.equal((await app.request(todoUrl, update)).status, 200)
    const updated = await app.request(todoUrl, { headers })
    assert.equal((await updated.json()).title, "updated")
    assert.equal((await app.request(todoUrl, { method: "DELETE", headers })).status, 200)
    assert.equal((await app.request(todoUrl, { headers })).status, 404)
  } finally {
    await db.delete(UserTable).where(eq(UserTable.email, email))
    await db.delete(UserTable).where(eq(UserTable.email, otherEmail))
  }
})

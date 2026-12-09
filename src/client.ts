import { hc } from "hono/client"
import type { AppType } from "./app.ts"

export function createApiClient(
  baseUrl: string,
  getAccessToken?: () => string | undefined,
) {
  return hc<AppType>(baseUrl, {
    headers: (): Record<string, string> => {
      const accessToken = getAccessToken?.()
      return accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
    },
  })
}

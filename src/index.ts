import { serve } from '@hono/node-server'
import { app } from './app.ts'
import { env } from './data/env.ts'

if (!process.env.VERCEL) {
  serve({
    fetch: app.fetch,
    port: env.PORT,
    hostname: process.env.HOST || '0.0.0.0'
  }, (info) => {
    console.log(`Server is running on http://localhost:${info.port}`)
  })
}

export default app

import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  DB_PASSWORD: z.string().min(1),
  DB_USER: z.string().min(1),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().min(1).max(65535),
  DB_NAME: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  CORS_ORIGINS: z.string().optional().transform((origins) =>
    origins?.split(",").map((origin) => origin.trim()).filter(Boolean) ?? [
      "http://localhost:5173",
      "http://127.0.0.1:5173",
    ]),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  const keys = parsedEnv.error.issues.map((issue) => issue.path.join("."));
  throw new Error("Invalid environment variables: " + keys.join(", "));
}

export const env = parsedEnv.data;

import { z } from "zod"

const emailSchema = z.string().trim().email().max(254).transform((email) => email.toLowerCase())

export const registerCredentialsSchema = z.object({
  email: emailSchema,
  password: z.string().min(12).max(128),
})

export const loginCredentialsSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
})

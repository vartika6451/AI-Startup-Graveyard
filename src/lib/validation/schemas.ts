import { z } from "./index.ts";

export const PERSONAS = ["Founder", "VC Investor", "Operator", "Academic"] as const;
export type Persona = (typeof PERSONAS)[number];

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

const email = () => z.string().trim().toLowerCase().max(254).email();
const password = () => z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);

export const loginSchema = z.object({
  email: email(),
  password: z.string().min(1).max(PASSWORD_MAX),
});

export const signupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: email(),
  password: password(),
  role: z.enum(PERSONAS).optional(),
});

export const analyzeSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(5000),
});

export const idParamSchema = z.object({
  id: z.string().uuid(),
});

export const startupsQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.string().trim().max(50).optional(),
  industry: z.string().trim().max(100).optional(),
});

export const resetRequestSchema = z.object({
  email: email(),
});

export const resetConfirmSchema = z.object({
  token: z.string().min(20).max(200),
  password: password(),
});

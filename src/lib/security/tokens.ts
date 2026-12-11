// Sessões assinadas (admin e cliente). Roda no middleware (Edge) e nas rotas (Node).
// Admin e cliente usam audiências diferentes: um token de cliente nunca vale como admin.
import { jwtVerify, SignJWT } from "jose";

export const ADMIN_COOKIE = "admin-token";
export const CUSTOMER_COOKIE = "customer-token";
const ADMIN_AUD = "onix-admin";
const CUSTOMER_AUD = "onix-cliente";
const DEV_SECRET = "somente-desenvolvimento-troque-JWT_SECRET-em-producao";

export type AdminRole = "owner" | "manager" | "staff" | "motoboy";
export const ADMIN_ROLES: AdminRole[] = ["owner", "manager", "staff", "motoboy"];

export type AdminSession = {
  id: string;
  email: string;
  role: AdminRole;
  permissions?: string[];
};

/** Em produção exige JWT_SECRET forte; sem ele ninguém entra (em vez de usar uma senha pública). */
export function jwtSecret(): Uint8Array | null {
  const s = process.env.JWT_SECRET ?? "";
  if (s.length >= 32) return new TextEncoder().encode(s);
  if (process.env.NODE_ENV !== "production") return new TextEncoder().encode(s || DEV_SECRET);
  return null;
}

export async function signAdminSession(session: AdminSession): Promise<string> {
  const secret = jwtSecret();
  if (!secret) throw new Error("JWT_SECRET ausente ou curto (mínimo 32 caracteres).");
  return new SignJWT({ email: session.email, role: session.role, ...(session.permissions ? { permissions: session.permissions } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(session.id)
    .setAudience(ADMIN_AUD)
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(secret);
}

export async function verifyAdminSession(token: string | undefined | null): Promise<AdminSession | null> {
  const secret = jwtSecret();
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, secret, { audience: ADMIN_AUD, algorithms: ["HS256"] });
    const role = payload.role as AdminRole;
    if (!payload.sub || !ADMIN_ROLES.includes(role)) return null;
    const permissions = Array.isArray(payload.permissions) ? payload.permissions.map(String) : undefined;
    return { id: payload.sub, email: String(payload.email ?? ""), role, permissions };
  } catch {
    return null;
  }
}

export async function signCustomerSession(customer: { id: string; phone: string }): Promise<string> {
  const secret = jwtSecret();
  if (!secret) throw new Error("JWT_SECRET ausente ou curto (mínimo 32 caracteres).");
  return new SignJWT({ phone: customer.phone, type: "customer" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(customer.id)
    .setAudience(CUSTOMER_AUD)
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(secret);
}

export async function verifyCustomerSession(token: string | undefined | null): Promise<string | null> {
  const secret = jwtSecret();
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, secret, { audience: CUSTOMER_AUD, algorithms: ["HS256"] });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

/** Comparação em tempo constante para segredos de webhook (sem depender do módulo crypto do Node). */
export function sameSecret(received: string | null | undefined, expected: string | null | undefined): boolean {
  if (!received || !expected) return false;
  const a = new TextEncoder().encode(received);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

// Identidade do painel nas rotas da API. O middleware confere o login e grava estes cabeçalhos
// (apagando os que vierem do navegador), então aqui eles são confiáveis.
import type { NextRequest } from "next/server";
import { ADMIN_ROLES, type AdminRole } from "@/lib/security/tokens";

export function currentAdmin(request: NextRequest): { id: string; role: AdminRole; email: string } | null {
  const id = request.headers.get("x-admin-id");
  const role = request.headers.get("x-admin-role") as AdminRole | null;
  if (!id || !role || !ADMIN_ROLES.includes(role)) return null;
  return { id, role, email: request.headers.get("x-admin-email") ?? "" };
}

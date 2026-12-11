import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { supabaseAdmin } from "@/lib/supabase";
import { ADMIN_COOKIE, jwtSecret, signAdminSession, ADMIN_ROLES, type AdminRole } from "@/lib/security/tokens";
import { clear, clientIp, hit, tooMany } from "@/lib/security/rate-limit";

const INVALID = "Credenciais inválidas.";
// Hash fixo para comparar mesmo quando o e-mail não existe (tempo de resposta igual, sem revelar contas).
const DUMMY_HASH = "$2b$12$BP6uanpGpB5J1Gtb2Jsi1.DFwi/qUJQVJhEmzAAXsnseYmUVf0V7i";

async function passwordMatches(password: string, hash: string | null | undefined) {
  // Somente bcrypt: o antigo "hash simples" de 32 bits era quebrável em segundos.
  if (!hash || !hash.startsWith("$2")) {
    await bcrypt.compare(password, DUMMY_HASH);
    return false;
  }
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}

function withSession(token: string) {
  const response = NextResponse.json({ success: true });
  response.cookies.set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 60 * 60 * 12,
    path: "/"
  });
  return response;
}

export async function POST(request: NextRequest) {
  try {
    if (!jwtSecret()) {
      console.error("[login] JWT_SECRET ausente ou com menos de 32 caracteres: login do painel desativado.");
      return NextResponse.json({ error: "Login indisponível: configure JWT_SECRET no servidor." }, { status: 503 });
    }
    const body = (await request.json().catch(() => ({}))) as { email?: unknown; password?: unknown };
    const email = typeof body.email === "string" ? body.email.toLowerCase().trim().slice(0, 254) : "";
    const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
    if (!email || !password) {
      return NextResponse.json({ error: "Email e senha são obrigatórios." }, { status: 400 });
    }

    const ip = clientIp(request.headers);
    if (!(await hit(`admin-login-ip:${ip}`, 30, 15 * 60))) return tooMany();
    if (!(await hit(`admin-login-email:${email}`, 8, 15 * 60))) {
      return tooMany("Muitas tentativas para este e-mail. Aguarde 15 minutos.");
    }

    // 1. admin_users (dono, legado)
    const { data: adminUser } = await supabaseAdmin
      .from("admin_users")
      .select("id, email, password_hash")
      .eq("email", email)
      .maybeSingle();

    if (adminUser) {
      if (!(await passwordMatches(password, adminUser.password_hash))) {
        return NextResponse.json({ error: INVALID }, { status: 401 });
      }
      await clear(`admin-login-email:${email}`);
      return withSession(await signAdminSession({ id: String(adminUser.id), email: adminUser.email, role: "owner" }));
    }

    // 2. employees (cargo + permissões por aba)
    const { data: employee } = await supabaseAdmin
      .from("employees")
      .select("*")
      .eq("email", email)
      .maybeSingle();

    if (!(await passwordMatches(password, employee?.password_hash)) || !employee) {
      return NextResponse.json({ error: INVALID }, { status: 401 });
    }
    if (!employee.active) {
      return NextResponse.json({ error: "Conta inativa. Contate o administrador." }, { status: 403 });
    }
    const role = (ADMIN_ROLES as string[]).includes(employee.role) ? (employee.role as AdminRole) : "staff";
    const permissions = Array.isArray(employee.permissions) ? employee.permissions.map(String) : undefined;

    await clear(`admin-login-email:${email}`);
    return withSession(await signAdminSession({ id: String(employee.id), email: employee.email, role, permissions }));
  } catch (err) {
    console.error("[login] Unexpected error:", err);
    return NextResponse.json({ error: "Erro interno no servidor." }, { status: 500 });
  }
}

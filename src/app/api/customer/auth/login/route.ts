import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import bcrypt from "bcryptjs";
import { withCustomerSession } from "@/lib/customer-session";
import { clear, clientIp, hit, tooMany } from "@/lib/security/rate-limit";

const INVALID = "Telefone/e-mail ou senha incorretos";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { identifier?: unknown; password?: unknown };
  const identifier = typeof body.identifier === "string" ? body.identifier.trim().slice(0, 254) : "";
  const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
  if (!identifier || !password) {
    return NextResponse.json({ error: "Identificador e senha são obrigatórios" }, { status: 400 });
  }

  const isEmail = identifier.includes("@");
  const key = isEmail ? identifier.toLowerCase() : identifier.replace(/\D/g, "");
  if (!(await hit(`cliente-login-ip:${clientIp(request.headers)}`, 30, 15 * 60))) return tooMany();
  if (!(await hit(`cliente-login:${key}`, 8, 15 * 60))) return tooMany("Muitas tentativas. Aguarde 15 minutos ou recupere a senha.");

  const { data: customer } = await supabaseAdmin
    .from("customer_accounts")
    .select("id, name, email, phone, password_hash")
    .eq(isEmail ? "email" : "phone", key)
    .maybeSingle();

  if (!customer?.password_hash || !(await bcrypt.compare(password, customer.password_hash).catch(() => false))) {
    return NextResponse.json({ error: INVALID }, { status: 401 });
  }

  await clear(`cliente-login:${key}`);
  const response = NextResponse.json({
    customer: { id: customer.id, name: customer.name, email: customer.email, phone: customer.phone },
    success: true
  });
  return withCustomerSession(response, customer);
}

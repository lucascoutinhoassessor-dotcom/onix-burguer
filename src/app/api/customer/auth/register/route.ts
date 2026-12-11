import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import bcrypt from "bcryptjs";
import { withCustomerSession } from "@/lib/customer-session";
import { clientIp, hit, tooMany } from "@/lib/security/rate-limit";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  const phone = typeof body.phone === "string" ? body.phone : "";
  const password = typeof body.password === "string" ? body.password : "";
  const email = typeof body.email === "string" ? body.email : "";

  if (!name || !phone || !password) {
    return NextResponse.json({ error: "Nome, telefone e senha são obrigatórios" }, { status: 400 });
  }
  if (password.length < 8 || password.length > 200) {
    return NextResponse.json({ error: "A senha precisa ter de 8 a 200 caracteres" }, { status: 400 });
  }
  const cleanPhone = phone.replace(/\D/g, "");
  if (cleanPhone.length < 10 || cleanPhone.length > 13) {
    return NextResponse.json({ error: "Telefone inválido" }, { status: 400 });
  }
  if (!(await hit(`cliente-cadastro-ip:${clientIp(request.headers)}`, 10, 60 * 60))) return tooMany();

  const { data: byPhone } = await supabaseAdmin.from("customer_accounts").select("id").eq("phone", cleanPhone).maybeSingle();
  if (byPhone) return NextResponse.json({ error: "Telefone já cadastrado" }, { status: 409 });

  const cleanEmail = email.trim().toLowerCase() || null;
  if (cleanEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254) {
      return NextResponse.json({ error: "E-mail inválido" }, { status: 400 });
    }
    const { data: byEmail } = await supabaseAdmin.from("customer_accounts").select("id").eq("email", cleanEmail).maybeSingle();
    if (byEmail) return NextResponse.json({ error: "E-mail já cadastrado" }, { status: 409 });
  }

  const password_hash = await bcrypt.hash(password, 12);
  const { data: customer, error } = await supabaseAdmin
    .from("customer_accounts")
    .insert({ name, email: cleanEmail, phone: cleanPhone, password_hash })
    .select("id, name, email, phone")
    .single();
  if (error || !customer) {
    console.error("[cadastro cliente]", error?.message);
    return NextResponse.json({ error: "Não foi possível criar a conta" }, { status: 500 });
  }

  return withCustomerSession(NextResponse.json({ customer, success: true }, { status: 201 }), customer);
}

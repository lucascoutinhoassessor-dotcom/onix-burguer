import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import bcrypt from "bcryptjs";
import { clientIp, hit, tooMany } from "@/lib/security/rate-limit";

const INVALID = "Código inválido ou expirado";
const MAX_TENTATIVAS_POR_CODIGO = 5;

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const identifier = typeof body.identifier === "string" ? body.identifier.trim().slice(0, 254) : "";
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";

  if (!identifier || !code || !newPassword) {
    return NextResponse.json({ error: "Identificador, código e nova senha são obrigatórios" }, { status: 400 });
  }
  if (newPassword.length < 8 || newPassword.length > 200) {
    return NextResponse.json({ error: "A senha precisa ter de 8 a 200 caracteres" }, { status: 400 });
  }
  if (!/^\d{6}$/.test(code)) return NextResponse.json({ error: INVALID }, { status: 400 });

  const isEmail = identifier.includes("@");
  const key = isEmail ? identifier.toLowerCase() : identifier.replace(/\D/g, "");
  if (!(await hit(`cliente-reset-ip:${clientIp(request.headers)}`, 20, 60 * 60))) return tooMany();
  if (!(await hit(`cliente-reset:${key}`, 10, 60 * 60))) return tooMany();

  const { data: customer } = await supabaseAdmin
    .from("customer_accounts")
    .select("id")
    .eq(isEmail ? "email" : "phone", key)
    .maybeSingle();
  if (!customer) return NextResponse.json({ error: INVALID }, { status: 400 });

  // Código mais recente ainda válido; cada erro conta e, após 5, o código é descartado.
  const { data: reset } = await supabaseAdmin
    .from("password_resets")
    .select("*")
    .eq("customer_id", customer.id)
    .eq("used", false)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!reset) return NextResponse.json({ error: INVALID }, { status: 400 });

  if (reset.code !== code) {
    const tentativas = Number(reset.attempts ?? 0) + 1;
    await supabaseAdmin
      .from("password_resets")
      .update(tentativas >= MAX_TENTATIVAS_POR_CODIGO ? { used: true, attempts: tentativas } : { attempts: tentativas })
      .eq("id", reset.id)
      .then(({ error }) => {
        // Sem a coluna attempts (migration pendente): descarta o código no primeiro erro.
        if (error) return supabaseAdmin.from("password_resets").update({ used: true }).eq("id", reset.id);
      });
    return NextResponse.json({ error: INVALID }, { status: 400 });
  }

  // Marca como usado antes de trocar a senha (uso único, mesmo com duas requisições ao mesmo tempo).
  const { data: consumido } = await supabaseAdmin
    .from("password_resets")
    .update({ used: true })
    .eq("id", reset.id)
    .eq("used", false)
    .select("id");
  if (!consumido?.length) return NextResponse.json({ error: INVALID }, { status: 400 });

  const password_hash = await bcrypt.hash(newPassword, 12);
  const { error } = await supabaseAdmin
    .from("customer_accounts")
    .update({ password_hash, updated_at: new Date().toISOString() })
    .eq("id", customer.id);
  if (error) return NextResponse.json({ error: "Erro ao atualizar senha" }, { status: 500 });

  return NextResponse.json({ success: true, message: "Senha atualizada com sucesso!" });
}

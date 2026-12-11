import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "crypto";
import { supabaseAdmin } from "@/lib/supabase";
import { sendWhatsAppMessage } from "@/lib/whatsapp";
import { sendMail } from "@/lib/mailer";
import { clientIp, hit, tooMany } from "@/lib/security/rate-limit";

// Resposta igual exista ou não a conta: não revela quem é cliente. O código NUNCA volta na resposta.
const GENERIC = "Se houver uma conta com esses dados, enviamos um código de 6 dígitos por WhatsApp ou e-mail.";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { identifier?: unknown };
  const identifier = typeof body.identifier === "string" ? body.identifier.trim().slice(0, 254) : "";
  if (!identifier) return NextResponse.json({ error: "Informe seu e-mail ou telefone" }, { status: 400 });

  const isEmail = identifier.includes("@");
  const key = isEmail ? identifier.toLowerCase() : identifier.replace(/\D/g, "");
  if (!(await hit(`cliente-codigo-ip:${clientIp(request.headers)}`, 10, 60 * 60))) return tooMany();
  const ok = NextResponse.json({ success: true, message: GENERIC });
  // Por conta: no máximo 3 códigos por hora (sem avisar, para não revelar a conta).
  if (!(await hit(`cliente-codigo:${key}`, 3, 60 * 60))) return ok;

  const { data: customer } = await supabaseAdmin
    .from("customer_accounts")
    .select("id, name, phone, email")
    .eq(isEmail ? "email" : "phone", key)
    .maybeSingle();
  if (!customer) return ok;

  const code = randomInt(100000, 1000000).toString();
  await supabaseAdmin.from("password_resets").update({ used: true }).eq("customer_id", customer.id).eq("used", false);
  const { error } = await supabaseAdmin.from("password_resets").insert({
    customer_id: customer.id,
    code,
    expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    used: false
  });
  if (error) {
    console.error("[recuperar senha] erro ao gravar código:", error.message);
    return NextResponse.json({ error: "Não foi possível gerar o código agora." }, { status: 500 });
  }

  const nome = String(customer.name ?? "").split(" ")[0];
  const texto = [`Olá, ${nome}!`, "", `Seu código para redefinir a senha é: ${code}`, "", "Válido por 15 minutos. Se não foi você, ignore esta mensagem."].join("\n");
  let enviado = false;
  if (customer.phone) enviado = (await sendWhatsAppMessage(customer.phone, texto)).success || enviado;
  if (customer.email) enviado = (await sendMail(customer.email, "Código para redefinir sua senha", texto)) || enviado;
  if (!enviado) console.error("[recuperar senha] nenhum canal de envio configurado (WhatsApp/SMTP)");

  return ok;
}

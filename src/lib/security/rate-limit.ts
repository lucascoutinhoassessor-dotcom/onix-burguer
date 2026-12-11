// Limite de tentativas (login, código de recuperação, cupom, pagamento, formulários).
// Usa a função hit_rate_limit do banco (vale entre todas as instâncias da Vercel). Se a migration
// ainda não foi aplicada, cai para um contador em memória, que já freia o grosso das tentativas.
import { supabaseAdmin } from "@/lib/supabase";
import { NextResponse } from "next/server";

const memoria = new Map<string, { n: number; ate: number }>();

function emMemoria(chave: string, limite: number, janelaSeg: number): boolean {
  const agora = Date.now();
  const atual = memoria.get(chave);
  if (!atual || atual.ate < agora) {
    memoria.set(chave, { n: 1, ate: agora + janelaSeg * 1000 });
    if (memoria.size > 10_000) memoria.forEach((v, k) => { if (v.ate < agora) memoria.delete(k); });
    return true;
  }
  atual.n += 1;
  return atual.n <= limite;
}

/** true = dentro do limite; false = bloquear. */
export async function hit(chave: string, limite: number, janelaSeg: number): Promise<boolean> {
  const k = chave.slice(0, 200);
  try {
    const { data, error } = await supabaseAdmin.rpc("hit_rate_limit", { p_key: k, p_limit: limite, p_window_seconds: janelaSeg });
    if (!error && typeof data === "boolean") return data;
  } catch {
    /* banco indisponível: segue para a memória */
  }
  return emMemoria(k, limite, janelaSeg);
}

export async function clear(chave: string): Promise<void> {
  memoria.delete(chave);
  try {
    await supabaseAdmin.from("rate_limits").delete().eq("key", chave.slice(0, 200));
  } catch {
    /* sem tabela ainda */
  }
}

/** IP do cliente (na Vercel, x-real-ip / x-forwarded-for são definidos pela própria plataforma). */
export function clientIp(headers: Headers): string {
  return (headers.get("x-real-ip") || headers.get("x-forwarded-for")?.split(",")[0] || "sem-ip").trim().slice(0, 64);
}

export function tooMany(mensagem = "Muitas tentativas. Aguarde alguns minutos e tente novamente.") {
  return NextResponse.json({ success: false, error: mensagem }, { status: 429, headers: { "Retry-After": "900" } });
}

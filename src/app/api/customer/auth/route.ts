import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { CUSTOMER_COOKIE, verifyCustomerSession } from "@/lib/security/tokens";
import { POST as login } from "./login/route";
import { POST as register } from "./register/route";

// Compatibilidade com o formato antigo { action: "login" | "register", phone, name, password }.
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const init = { method: "POST", headers: request.headers };
  if (body.action === "register") {
    return register(new NextRequest(request.url, { ...init, body: JSON.stringify({ name: body.name, phone: body.phone, email: body.email, password: body.password }) }));
  }
  return login(new NextRequest(request.url, { ...init, body: JSON.stringify({ identifier: body.phone ?? body.identifier, password: body.password }) }));
}

export async function GET(request: NextRequest) {
  const customerId = await verifyCustomerSession(request.cookies.get(CUSTOMER_COOKIE)?.value);
  if (!customerId) return NextResponse.json({ customer: null });

  const { data: customer, error } = await supabaseAdmin
    .from("customer_accounts")
    .select("id, phone, name, email")
    .eq("id", customerId)
    .single();
  if (error || !customer) return NextResponse.json({ customer: null });

  const { data: orders } = await supabaseAdmin
    .from("orders")
    .select("order_id, total, status, items, created_at, fulfillment_mode")
    .eq("customer_phone", customer.phone)
    .order("created_at", { ascending: false })
    .limit(20);

  return NextResponse.json({ customer, orders: orders ?? [] });
}

export async function DELETE() {
  const response = NextResponse.json({ success: true });
  response.cookies.delete(CUSTOMER_COOKIE);
  return response;
}

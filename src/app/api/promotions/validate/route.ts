import { NextRequest, NextResponse } from "next/server";
import { checkCoupon } from "@/lib/pricing";
import { clientIp, hit, tooMany } from "@/lib/security/rate-limit";

// Prévia do cupom no checkout. O desconto de verdade é recalculado no pagamento, sobre o preço do cardápio.
export async function POST(request: NextRequest) {
  if (!(await hit(`cupom-ip:${clientIp(request.headers)}`, 20, 15 * 60))) {
    return tooMany("Muitas tentativas de cupom. Aguarde 15 minutos.");
  }
  const body = (await request.json().catch(() => ({}))) as { code?: unknown; total?: unknown };
  const total = typeof body.total === "number" && Number.isFinite(body.total) && body.total > 0 ? body.total : 0;
  const r = await checkCoupon(body.code, total);
  if ("error" in r) return NextResponse.json({ valid: false, error: r.error });
  return NextResponse.json({
    valid: true,
    discount: r.discount,
    promotion: { id: r.promo.id, name: r.promo.name, type: r.promo.type, value: r.promo.value }
  });
}

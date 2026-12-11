import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE, verifyAdminSession, type AdminRole, type AdminSession } from "@/lib/security/tokens";

// Permissão por aba (funcionário com permissões personalizadas).
const PAGE_PERMISSION_MAP: { prefix: string; key: string }[] = [
  { prefix: "/admin/pedidos", key: "pedidos" },
  { prefix: "/admin/cardapio", key: "cardapio" },
  { prefix: "/admin/categorias", key: "cardapio" },
  { prefix: "/admin/promocoes", key: "promocoes" },
  { prefix: "/admin/estoque", key: "estoque" },
  { prefix: "/admin/financeiro", key: "financeiro" },
  { prefix: "/admin/colaboradores", key: "colaboradores" },
  { prefix: "/admin/integracoes", key: "integracoes" },
  { prefix: "/admin/bot", key: "integracoes" },
  { prefix: "/admin/clientes", key: "clientes" },
  { prefix: "/admin/suporte", key: "suporte" },
  { prefix: "/admin/sugestoes", key: "sugestoes" },
  { prefix: "/admin/dados-empresa", key: "dados-empresa" }
];

// As mesmas permissões valem para as APIs que cada aba usa.
const API_PERMISSION_MAP: { prefix: string; key: string }[] = [
  { prefix: "/api/orders", key: "pedidos" },
  { prefix: "/api/admin/test-order", key: "pedidos" },
  { prefix: "/api/whatsapp/send-message", key: "pedidos" },
  { prefix: "/api/menu", key: "cardapio" },
  { prefix: "/api/categories", key: "cardapio" },
  { prefix: "/api/admin/upload", key: "cardapio" },
  { prefix: "/api/admin/promotions", key: "promocoes" },
  { prefix: "/api/admin/inventory", key: "estoque" },
  { prefix: "/api/admin/suppliers", key: "estoque" },
  { prefix: "/api/admin/financial", key: "financeiro" },
  { prefix: "/api/admin/employees", key: "colaboradores" },
  { prefix: "/api/admin/integrations", key: "integracoes" },
  { prefix: "/api/admin/whatsapp-config", key: "integracoes" },
  { prefix: "/api/admin/bot", key: "integracoes" },
  { prefix: "/api/admin/customers", key: "clientes" },
  { prefix: "/api/admin/marketing", key: "clientes" },
  { prefix: "/api/company", key: "dados-empresa" },
  { prefix: "/api/upload", key: "dados-empresa" }
];

// Sem permissões personalizadas, vale o cargo. Estas áreas exigem o cargo mesmo com permissão marcada.
const OWNER_ONLY = ["/admin/integracoes", "/admin/bot", "/api/admin/integrations", "/api/admin/whatsapp-config", "/api/admin/bot"];
const MANAGER_UP = [
  "/admin/promocoes", "/admin/financeiro", "/admin/colaboradores",
  "/api/admin/promotions", "/api/admin/financial", "/api/admin/employees", "/api/admin/marketing"
];

// APIs abertas ao público (loja, conta do cliente, webhooks com segredo próprio). Todo o resto exige login do painel.
function isPublicApi(pathname: string, method: string): boolean {
  if (pathname.startsWith("/api/customer/auth")) return true;
  if (pathname === "/api/auth/login" || pathname === "/api/auth/logout") return method === "POST";
  if (pathname === "/api/payment") return method === "POST" || method === "GET";
  if (pathname === "/api/promotions/validate") return method === "POST";
  if (pathname === "/api/bot/webhook") return method === "POST";
  if (pathname === "/api/integrations/ifood/webhook") return method === "POST" || method === "GET";
  if (["/api/menu", "/api/categories", "/api/company"].includes(pathname)) return method === "GET";
  return false;
}

function allowed(pathname: string, session: AdminSession): boolean {
  if (session.permissions) {
    const map = pathname.startsWith("/api") ? API_PERMISSION_MAP : PAGE_PERMISSION_MAP;
    const match = map.find((r) => pathname.startsWith(r.prefix));
    if (match && !session.permissions.includes(match.key)) return false;
  }
  const role: AdminRole = session.role;
  if (OWNER_ONLY.some((r) => pathname.startsWith(r)) && role !== "owner") return false;
  if (MANAGER_UP.some((r) => pathname.startsWith(r)) && role !== "owner" && role !== "manager") return false;
  return true;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const method = request.method.toUpperCase();

  // Nunca confiar em cabeçalhos de identidade vindos do navegador.
  const headers = new Headers(request.headers);
  for (const h of ["x-admin-id", "x-admin-role", "x-admin-email", "x-admin-permissions"]) headers.delete(h);

  const isApi = pathname.startsWith("/api");
  if (isApi && (method === "OPTIONS" || isPublicApi(pathname, method))) {
    return NextResponse.next({ request: { headers } });
  }
  if (!isApi && (pathname === "/admin/login" || !pathname.startsWith("/admin"))) {
    return NextResponse.next({ request: { headers } });
  }

  const session = await verifyAdminSession(request.cookies.get(ADMIN_COOKIE)?.value);
  if (!session) {
    if (isApi) return NextResponse.json({ success: false, error: "Entre no painel para continuar." }, { status: 401 });
    const response = NextResponse.redirect(new URL("/admin/login", request.url));
    response.cookies.delete(ADMIN_COOKIE);
    return response;
  }

  if (!allowed(pathname, session)) {
    if (isApi) return NextResponse.json({ success: false, error: "Sem permissão para esta área." }, { status: 403 });
    return NextResponse.redirect(new URL("/admin", request.url));
  }

  // Identidade conferida, repassada às rotas da API pelo próprio servidor.
  headers.set("x-admin-id", session.id);
  headers.set("x-admin-role", session.role);
  headers.set("x-admin-email", session.email);
  if (session.permissions) headers.set("x-admin-permissions", session.permissions.join(","));
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/admin/:path*", "/api/:path*"]
};

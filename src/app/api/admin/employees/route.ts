import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import bcrypt from "bcryptjs";
import type { EmployeeRole } from "@/lib/supabase";
import { currentAdmin } from "@/lib/security/admin";
import { ADMIN_ROLES } from "@/lib/security/tokens";

const PERMISSOES = ["dashboard", "pedidos", "cardapio", "promocoes", "estoque", "financeiro", "colaboradores", "integracoes", "clientes", "suporte", "sugestoes", "dados-empresa"];
// Campos que o painel pode alterar (nunca password_hash, id ou created_at direto).
const EDITAVEIS = ["name", "email", "role", "active", "cpf", "cnh", "phone", "document_photo_url", "permissions"];

function permissoesValidas(v: unknown) {
  return v === null || (Array.isArray(v) && v.every((p) => typeof p === "string" && PERMISSOES.includes(p)));
}

export async function GET() {
  const { data, error } = await supabaseAdmin
    .from("employees")
    .select("id, email, name, role, active, cpf, cnh, document_photo_url, created_at")
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ employees: data });
}

export async function POST(request: NextRequest) {
  const body = await request.json() as Record<string, unknown>;
  const {
    email,
    name,
    password,
    role = "staff",
    active = true,
    cpf = null,
    cnh = null,
    document_photo_url = null
  } = body as {
    email: string;
    name: string;
    password: string;
    role?: EmployeeRole;
    active?: boolean;
    cpf?: string | null;
    cnh?: string | null;
    document_photo_url?: string | null;
  };

  if (!email || !name || !password) {
    return NextResponse.json({ error: "email, name e password são obrigatórios" }, { status: 400 });
  }
  const eu = currentAdmin(request);
  if (!eu) return NextResponse.json({ error: "Entre no painel" }, { status: 401 });
  if (!ADMIN_ROLES.includes(role)) return NextResponse.json({ error: "Cargo inválido" }, { status: 400 });
  if (role === "owner" && eu.role !== "owner") {
    return NextResponse.json({ error: "Só o dono cria outro dono" }, { status: 403 });
  }
  if (String(password).length < 8) {
    return NextResponse.json({ error: "A senha precisa ter pelo menos 8 caracteres" }, { status: 400 });
  }

  const password_hash = await bcrypt.hash(String(password), 12);

  const { data, error } = await supabaseAdmin
    .from("employees")
    .insert({ email: String(email).toLowerCase().trim(), name, password_hash, role, active: active !== false, cpf, cnh, document_photo_url })
    .select("id, email, name, role, active, cpf, cnh, document_photo_url, created_at")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ employee: data }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const body = await request.json() as Record<string, unknown>;
  const { id, password, ...rest } = body as { id: string; password?: string; [key: string]: unknown };

  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const eu = currentAdmin(request);
  if (!eu) return NextResponse.json({ error: "Entre no painel" }, { status: 401 });
  const { data: alvo } = await supabaseAdmin.from("employees").select("id, role").eq("id", id).maybeSingle();
  if (!alvo) return NextResponse.json({ error: "Colaborador não encontrado" }, { status: 404 });
  if (eu.role !== "owner" && (alvo.role === "owner" || rest.role === "owner")) {
    return NextResponse.json({ error: "Só o dono altera um dono ou promove alguém a dono" }, { status: 403 });
  }
  if (rest.role !== undefined && !ADMIN_ROLES.includes(rest.role as EmployeeRole)) {
    return NextResponse.json({ error: "Cargo inválido" }, { status: 400 });
  }
  if (rest.permissions !== undefined && !permissoesValidas(rest.permissions)) {
    return NextResponse.json({ error: "Permissões inválidas" }, { status: 400 });
  }
  const updates: Record<string, unknown> = {};
  for (const campo of EDITAVEIS) if (rest[campo] !== undefined) updates[campo] = rest[campo];
  if (typeof updates.email === "string") updates.email = updates.email.toLowerCase().trim();
  if (password) {
    if (String(password).length < 8) return NextResponse.json({ error: "A senha precisa ter pelo menos 8 caracteres" }, { status: 400 });
    updates.password_hash = await bcrypt.hash(String(password), 12);
  }

  const { data, error } = await supabaseAdmin
    .from("employees")
    .update(updates)
    .eq("id", id)
    .select("id, email, name, role, active, cpf, cnh, document_photo_url, created_at")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ employee: data });
}

export async function DELETE(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const eu = currentAdmin(request);
  if (!eu) return NextResponse.json({ error: "Entre no painel" }, { status: 401 });
  if (id === eu.id) return NextResponse.json({ error: "Você não pode excluir a própria conta" }, { status: 400 });
  const { data: alvo } = await supabaseAdmin.from("employees").select("role").eq("id", id).maybeSingle();
  if (alvo?.role === "owner" && eu.role !== "owner") {
    return NextResponse.json({ error: "Só o dono exclui um dono" }, { status: 403 });
  }

  const { error } = await supabaseAdmin.from("employees").delete().eq("id", id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

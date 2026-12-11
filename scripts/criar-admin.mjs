// Cria ou troca a senha de um dono do painel, rodando no SEU computador (nunca pela internet).
// Uso (PowerShell):
//   $env:NEXT_PUBLIC_SUPABASE_URL="https://xxxx.supabase.co"; $env:SUPABASE_SERVICE_ROLE_KEY="..."
//   node scripts/criar-admin.mjs voce@seudominio.com.br "Seu Nome"
// A senha é pedida no terminal (não fica no histórico). Mínimo de 12 caracteres.
import { createClient } from "@supabase/supabase-js";
import bcrypt from "bcryptjs";
import { createInterface } from "node:readline/promises";

const [email, nome = "Dono"] = process.argv.slice(2);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { console.error("Informe o e-mail: node scripts/criar-admin.mjs email \"Nome\""); process.exit(1); }
if (!url || !chave) { console.error("Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY."); process.exit(1); }

const rl = createInterface({ input: process.stdin, output: process.stdout });
const senha = await rl.question("Nova senha (mínimo 12 caracteres): ");
rl.close();
if (senha.length < 12) { console.error("Senha curta demais."); process.exit(1); }

const db = createClient(url, chave, { auth: { persistSession: false } });
const password_hash = await bcrypt.hash(senha, 12);
const { error } = await db.from("employees")
  .upsert({ email: email.toLowerCase().trim(), name: nome, password_hash, role: "owner", active: true }, { onConflict: "email" });
if (error) { console.error("Erro:", error.message); process.exit(1); }
// Conta antiga com o mesmo e-mail na tabela legada também recebe a senha nova.
await db.from("admin_users").update({ password_hash }).eq("email", email.toLowerCase().trim());
console.log("Pronto. Entre em /admin/login com", email);

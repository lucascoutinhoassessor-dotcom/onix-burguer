-- Onix Burger · Blindagem do banco.
-- Rode no Supabase → SQL Editor (uma vez). Pode rodar de novo sem problema.
--
-- 1. Fecha a API pública do Supabase: a chave "anon" vai no navegador e, sem RLS, dava leitura e escrita
--    em todas as tabelas (funcionários com hash de senha, clientes, códigos de recuperação, chaves de integração,
--    financeiro). O site usa só a chave de serviço no servidor, que continua funcionando.
-- 2. Tabela + função de limite de tentativas usada pelo servidor (login, código de recuperação, cupom, pagamento).
-- 3. Contador de tentativas por código de recuperação de senha.

-- ============ 1. RLS em todas as tabelas e nada para anon/authenticated
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

drop policy if exists "allow all" on public.company_settings;
drop policy if exists "Allow all" on public.company_settings;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon';
    execute 'revoke all on all sequences in schema public from anon';
    execute 'revoke execute on all functions in schema public from anon';
    execute 'alter default privileges in schema public revoke all on tables from anon';
    execute 'alter default privileges in schema public revoke all on sequences from anon';
    execute 'alter default privileges in schema public revoke execute on functions from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables in schema public from authenticated';
    execute 'revoke all on all sequences in schema public from authenticated';
    execute 'revoke execute on all functions in schema public from authenticated';
    execute 'alter default privileges in schema public revoke all on tables from authenticated';
    execute 'alter default privileges in schema public revoke all on sequences from authenticated';
    execute 'alter default privileges in schema public revoke execute on functions from authenticated';
  end if;
end $$;

-- Arquivos públicos: só leitura das imagens; envio só pelo servidor (chave de serviço).
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    execute 'drop policy if exists "Public upload" on storage.objects';
    execute 'drop policy if exists "Allow uploads" on storage.objects';
  end if;
end $$;

-- ============ 2. Limite de tentativas
create table if not exists public.rate_limits (
  key text primary key,
  count integer not null default 0,
  reset_at timestamptz not null
);
create index if not exists rate_limits_reset_at on public.rate_limits (reset_at);
alter table public.rate_limits enable row level security;

create or replace function public.hit_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  delete from public.rate_limits where reset_at < now() - interval '1 day';
  insert into public.rate_limits as r (key, count, reset_at)
  values (p_key, 1, now() + make_interval(secs => p_window_seconds))
  on conflict (key) do update
    set count = case when r.reset_at < now() then 1 else r.count + 1 end,
        reset_at = case when r.reset_at < now() then now() + make_interval(secs => p_window_seconds) else r.reset_at end
  returning count into v_count;
  return v_count <= p_limit;
end $$;

revoke all on function public.hit_rate_limit(text, integer, integer) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.hit_rate_limit(text, integer, integer) from anon, authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function public.hit_rate_limit(text, integer, integer) to service_role'; end if;
end $$;

-- ============ 3. Código de recuperação: no máximo 5 tentativas por código
do $$ begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'password_resets') then
    execute 'alter table public.password_resets add column if not exists attempts integer not null default 0';
  end if;
end $$;

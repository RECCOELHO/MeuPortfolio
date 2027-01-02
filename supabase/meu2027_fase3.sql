-- ============================================================
-- MEU 2027 — parte 3 do banco: registro de acesso, novo aceite da privacidade e quantas estimativas restam
-- Rodar DEPOIS de supabase/meu2027.sql e supabase/meu2027_fase2.sql, no mesmo projeto:
-- Supabase > SQL Editor > colar este arquivo > Run. Pode rodar de novo sem problema (não duplica nem apaga nada).
-- Só mexe no que é do Meu 2027 (tabelas e funções m27_*). Não toca em nenhuma tabela da Fazendinha,
-- do RabbitFin ou do Apoio SGH. Funciona com o app que já está no ar: a versão antiga só não usa o que é novo.
--
-- O que muda:
-- • m27_acessos: cada vez que a pessoa abre o Meu 2027 com a conta, fica guardado quando, de qual navegador e
--   sistema e de onde (o IP cortado: 189.45.x.x). Só a própria pessoa vê. Some sozinho depois de 90 dias e no
--   "Apagar tudo". Quem grava é o próprio banco, pelo que chega no pedido: o app não consegue escrever nem mudar.
-- • m27_perfil ganha a versão da privacidade que a pessoa aceitou e quando (o aceite dos dados de saúde).
-- • m27_ia_hoje(): quantas estimativas por foto a pessoa já usou hoje e o limite, para o app mostrar quantas restam.
-- • m27_apagar_tudo passa a apagar também os acessos.
-- Para desfazer (apaga o que é novo): supabase/meu2027_fase3_desfazer.sql.
-- ============================================================

do $$
begin
  if to_regclass('public.m27_perfil') is null or to_regclass('public.m27_intestino') is null then
    raise exception 'Rode antes o supabase/meu2027.sql e o supabase/meu2027_fase2.sql. Nada foi mudado.';
  end if;
end $$;

-- ---------- o aceite da privacidade (versão do texto e quando) ----------
alter table public.m27_perfil add column if not exists privacidade_versao smallint;
alter table public.m27_perfil add column if not exists privacidade_em timestamptz;

-- ---------- registro de acesso ----------
create table if not exists public.m27_acessos (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  em         timestamptz not null default now(),
  aparelho   text check (char_length(aparelho) <= 60),   -- "Chrome no Android"
  ip_parcial text check (char_length(ip_parcial) <= 40)  -- "189.45.x.x" (nunca o IP inteiro)
);
create index if not exists m27_acessos_dono on public.m27_acessos (user_id, em desc);
create index if not exists m27_acessos_em on public.m27_acessos (em);

-- a pessoa só vê e só apaga os próprios acessos; ninguém grava direto na tabela (só a função abaixo)
alter table public.m27_acessos enable row level security;
alter table public.m27_acessos force row level security;
drop policy if exists m27_acessos_ver on public.m27_acessos;
drop policy if exists m27_acessos_apagar on public.m27_acessos;
create policy m27_acessos_ver on public.m27_acessos for select to authenticated using (user_id = (select auth.uid()));
create policy m27_acessos_apagar on public.m27_acessos for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.m27_acessos from public, anon, authenticated;
grant select, delete on public.m27_acessos to authenticated;

-- grava o acesso de quem está logado, com o que chegou no pedido (navegador e IP), cortado antes de guardar.
-- O mesmo navegador e o mesmo IP em 30 minutos contam como o mesmo acesso. Apaga o que passou de 90 dias.
create or replace function public.m27_registrar_acesso()
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_eu  uuid := auth.uid();
  h     json;
  v_ip  text;
  v_ua  text;
  v_cortado text;
  v_aparelho text;
begin
  if v_eu is null then raise exception 'sem_login' using errcode = '28000'; end if;
  begin
    h := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  exception when others then h := '{}'::json;
  end;
  v_ip := btrim(coalesce(nullif(h->>'cf-connecting-ip', ''), nullif(h->>'x-real-ip', ''), split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1)));
  v_cortado := case
    when v_ip ~ '^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$' then split_part(v_ip, '.', 1) || '.' || split_part(v_ip, '.', 2) || '.x.x'
    when v_ip ~* '^[0-9a-f]{1,4}:' then (regexp_match(v_ip, '^([0-9a-f]{1,4}(:[0-9a-f]{1,4}){0,2})', 'i'))[1] || ':…'
    else null end;
  v_ua := left(coalesce(h->>'user-agent', ''), 400);
  v_aparelho := (case
      when v_ua ~* 'SamsungBrowser' then 'Samsung Internet'
      when v_ua ~* 'Edg(e|A|iOS)?/' then 'Edge'
      when v_ua ~* 'OPR/|Opera' then 'Opera'
      when v_ua ~* 'Firefox|FxiOS' then 'Firefox'
      when v_ua ~* 'CriOS|Chrome' then 'Chrome'
      when v_ua ~* 'Safari' then 'Safari'
      else 'Navegador' end)
    || ' no ' ||
    (case
      when v_ua ~* 'Android' then 'Android'
      when v_ua ~* 'iPhone|iPod' then 'iPhone'
      when v_ua ~* 'iPad' then 'iPad'
      when v_ua ~* 'Windows' then 'Windows'
      when v_ua ~* 'CrOS' then 'Chromebook'
      when v_ua ~* 'Macintosh|Mac OS X' then 'Mac'
      when v_ua ~* 'Linux' then 'Linux'
      else 'outro sistema' end);
  delete from m27_acessos where em < now() - interval '90 days';
  if exists (select 1 from m27_acessos
              where user_id = v_eu and em > now() - interval '30 minutes'
                and aparelho is not distinct from v_aparelho and ip_parcial is not distinct from v_cortado) then
    return jsonb_build_object('ok', true, 'novo', false);
  end if;
  insert into m27_acessos (user_id, aparelho, ip_parcial) values (v_eu, v_aparelho, v_cortado);
  return jsonb_build_object('ok', true, 'novo', true);
end;
$$;

-- ---------- quantas estimativas por foto a pessoa já usou hoje ----------
-- (o limite é o mesmo de m27_ia_pedir, no supabase/meu2027.sql; só lê, não conta uso)
create or replace function public.m27_ia_hoje()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'usos', coalesce((select u.usos from m27_ia_uso u
                       where u.user_id = auth.uid() and u.dia = (now() at time zone 'America/Sao_Paulo')::date), 0),
    'limite', 5)
  where auth.uid() is not null
$$;

-- ---------- apagar tudo, agora com os acessos ----------
create or replace function public.m27_apagar_tudo()
returns jsonb
language plpgsql security invoker
set search_path = public
as $$
declare
  v_eu uuid := auth.uid();
  v_r  jsonb := '{}'::jsonb;
  v_n  integer;
begin
  if v_eu is null then raise exception 'sem_login'; end if;
  delete from m27_extras where user_id = v_eu;      get diagnostics v_n = row_count; v_r := v_r || jsonb_build_object('extras', v_n);
  delete from m27_fotos where user_id = v_eu;       get diagnostics v_n = row_count; v_r := v_r || jsonb_build_object('fotos', v_n);
  delete from m27_avaliacoes where user_id = v_eu;  get diagnostics v_n = row_count; v_r := v_r || jsonb_build_object('avaliacoes', v_n);
  delete from m27_intestino where user_id = v_eu;   get diagnostics v_n = row_count; v_r := v_r || jsonb_build_object('intestino', v_n);
  delete from m27_dias where user_id = v_eu;        get diagnostics v_n = row_count; v_r := v_r || jsonb_build_object('dias', v_n);
  delete from m27_metas where user_id = v_eu;       get diagnostics v_n = row_count; v_r := v_r || jsonb_build_object('metas', v_n);
  delete from m27_acessos where user_id = v_eu;     get diagnostics v_n = row_count; v_r := v_r || jsonb_build_object('acessos', v_n);
  delete from m27_perfil where user_id = v_eu;      get diagnostics v_n = row_count; v_r := v_r || jsonb_build_object('perfil', v_n);
  return v_r;
end;
$$;

revoke all on function public.m27_registrar_acesso() from public, anon;
revoke all on function public.m27_ia_hoje() from public, anon;
revoke all on function public.m27_apagar_tudo() from public, anon;
grant execute on function public.m27_registrar_acesso() to authenticated;
grant execute on function public.m27_ia_hoje() to authenticated;
grant execute on function public.m27_apagar_tudo() to authenticated;

-- ---------- conferência ----------
select 'meu2027 parte 3 ok' as resultado,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'm27_perfil'
          and column_name in ('privacidade_versao', 'privacidade_em')) as colunas_do_aceite,
       (select rowsecurity and relforcerowsecurity from pg_tables t join pg_class c on c.relname = t.tablename and c.relnamespace = 'public'::regnamespace
         where t.schemaname = 'public' and t.tablename = 'm27_acessos') as acessos_com_rls,
       (select string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants
         where table_schema = 'public' and table_name = 'm27_acessos' and grantee = 'authenticated') as quem_entrou_pode,
       (select count(*) from information_schema.role_table_grants
         where table_schema = 'public' and table_name = 'm27_acessos' and grantee = 'anon') as permissoes_de_quem_nao_entrou;

-- ============================================================
-- MEU 2027 — desfaz a parte 3 do banco (supabase/meu2027_fase3.sql)
-- Apaga só o que a parte 3 criou: a tabela de acessos (com o que estiver nela), as duas funções novas e as
-- colunas do aceite da privacidade em m27_perfil; e volta o "apagar tudo" para a versão da parte 2.
-- Não mexe em mais nada. Supabase > SQL Editor > colar este arquivo > Run.
-- ============================================================

-- apaga TUDO do Meu 2027 desta pessoa, agora com o Cocô bonito (as fotos do Storage o app apaga antes).
-- Não apaga a conta do Google/Supabase: ela é a mesma do RabbitFin e da Fazendinha, se a pessoa usar.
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
  delete from m27_perfil where user_id = v_eu;      get diagnostics v_n = row_count; v_r := v_r || jsonb_build_object('perfil', v_n);
  return v_r;
end;
$$;

revoke all on function public.m27_apagar_tudo() from public, anon;
grant execute on function public.m27_apagar_tudo() to authenticated;

drop function if exists public.m27_registrar_acesso();
drop function if exists public.m27_ia_hoje();
drop table if exists public.m27_acessos;
alter table public.m27_perfil drop column if exists privacidade_versao;
alter table public.m27_perfil drop column if exists privacidade_em;

select 'meu2027 parte 3 desfeita' as resultado,
       to_regclass('public.m27_acessos') is null as sem_acessos,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'm27_perfil'
          and column_name in ('privacidade_versao', 'privacidade_em')) as colunas_do_aceite;

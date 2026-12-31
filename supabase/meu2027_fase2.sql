-- ============================================================
-- MEU 2027 — parte 2 do banco: comida com calorias por refeição, salada/fruta/legumes, água e "Cocô bonito"
-- Rodar DEPOIS de supabase/meu2027.sql, no mesmo projeto: Supabase > SQL Editor > colar este arquivo > Run.
-- Pode rodar de novo sem problema (não duplica nada e não apaga nada).
-- Só mexe no que é do Meu 2027 (tabelas e funções m27_*). Não toca em nenhuma tabela da Fazendinha,
-- do RabbitFin ou do Apoio SGH. Funciona com o app que já está no ar: dá para rodar antes de publicar
-- a versão nova do site (a versão antiga só não mostra o que é novo).
--
-- O que muda:
-- • m27_dias ganha salada, fruta e legumes (sim/não por dia) e a água do dia em três períodos (ml).
-- • m27_extras passa a guardar qualquer comida com calorias: com "refeicao" (1ª, 2ª…) é comida daquela
--   refeição; sem "refeicao" é um extra fora da dieta, como sempre foi. Guarda também a faixa da estimativa
--   (kcal_min–kcal_max) quando ela veio da IA.
-- • Tabela nova m27_intestino ("Cocô bonito"): data, hora e a cor que a pessoa escolheu. Só a própria pessoa
--   vê (RLS), como todas as m27_*.
-- • m27_perfil ganha a legenda das cores, que a pessoa escreve se quiser.
-- • As funções m27_carregar, m27_salvar_dias e m27_apagar_tudo passam a cuidar do que é novo.
-- Para desfazer (apaga o que é novo): supabase/meu2027_fase2_desfazer.sql.
-- ============================================================

do $$
begin
  if to_regclass('public.m27_dias') is null or to_regclass('public.m27_extras') is null or to_regclass('public.m27_perfil') is null then
    raise exception 'Rode antes o supabase/meu2027.sql (faltam as tabelas do Meu 2027). Nada foi mudado.';
  end if;
end $$;

-- ---------- colunas novas ----------

-- o dia: salada, fruta e legumes (marcou ou não) e a água de manhã, à tarde e à noite, em ml
alter table public.m27_dias add column if not exists salada boolean not null default false;
alter table public.m27_dias add column if not exists fruta boolean not null default false;
alter table public.m27_dias add column if not exists legumes boolean not null default false;
alter table public.m27_dias add column if not exists agua_manha_ml smallint not null default 0;
alter table public.m27_dias add column if not exists agua_tarde_ml smallint not null default 0;
alter table public.m27_dias add column if not exists agua_noite_ml smallint not null default 0;

-- a comida: de qual refeição do dia (vazio = extra fora da dieta) e a faixa da estimativa
alter table public.m27_extras add column if not exists refeicao smallint;
alter table public.m27_extras add column if not exists kcal_min smallint;
alter table public.m27_extras add column if not exists kcal_max smallint;

-- a legenda das cores do Cocô bonito (opcional; sem legenda o app mostra só as cores)
alter table public.m27_perfil add column if not exists legenda_verde text;
alter table public.m27_perfil add column if not exists legenda_amarelo text;
alter table public.m27_perfil add column if not exists legenda_vermelho text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.m27_dias'::regclass and conname = 'm27_dias_agua_ok') then
    -- cada período de 0 a 10 litros
    alter table public.m27_dias add constraint m27_dias_agua_ok
      check (agua_manha_ml between 0 and 10000 and agua_tarde_ml between 0 and 10000 and agua_noite_ml between 0 and 10000);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.m27_extras'::regclass and conname = 'm27_extras_refeicao_ok') then
    alter table public.m27_extras add constraint m27_extras_refeicao_ok check (refeicao between 1 and 8);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.m27_extras'::regclass and conname = 'm27_extras_faixa_ok') then
    -- a faixa vem inteira (as duas pontas) ou não vem, e a ponta de baixo não passa da de cima
    alter table public.m27_extras add constraint m27_extras_faixa_ok
      check ((kcal_min is null) = (kcal_max is null) and (kcal_min is null or (kcal_min between 0 and 10000 and kcal_max between 0 and 10000 and kcal_min <= kcal_max)));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.m27_perfil'::regclass and conname = 'm27_perfil_legenda_ok') then
    alter table public.m27_perfil add constraint m27_perfil_legenda_ok
      check (coalesce(char_length(legenda_verde), 0) <= 60 and coalesce(char_length(legenda_amarelo), 0) <= 60 and coalesce(char_length(legenda_vermelho), 0) <= 60);
  end if;
end $$;

-- ---------- Cocô bonito ----------
-- cada vez que a pessoa foi ao banheiro: o dia e a hora (de quando ela marcou, ou que ela corrigiu) e a cor
-- que ela escolheu. O app não dá significado nenhum às cores: quem escreve a legenda, se quiser, é a pessoa.
create table if not exists public.m27_intestino (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data          date not null check (data between date '2020-01-01' and date '2100-12-31'),
  hora          time not null,
  cor           text not null check (cor in ('verde', 'amarelo', 'vermelho')),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists m27_intestino_dono on public.m27_intestino (user_id, data, hora);

-- só as linhas do próprio auth.uid(), para ler e para gravar (a mesma regra das outras m27_*)
alter table public.m27_intestino enable row level security;
alter table public.m27_intestino force row level security;
drop policy if exists m27_so_o_dono on public.m27_intestino;
create policy m27_so_o_dono on public.m27_intestino for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.m27_intestino from public, anon;
grant select, insert, update, delete on public.m27_intestino to authenticated;

-- ---------- funções ----------

-- tudo o que a tela precisa de uma vez, num intervalo de datas. Os dias continuam compactos, com os campos
-- novos no fim de cada dia (a versão antiga do app lê só os cinco primeiros e ignora o resto):
-- [data, treino, cardio_min, refeicoes, nota, salada, fruta, legumes, agua_manha_ml, agua_tarde_ml, agua_noite_ml]
create or replace function public.m27_carregar(p_de date, p_ate date)
returns jsonb
language sql stable security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'perfil', (select to_jsonb(p) - 'user_id' from m27_perfil p where p.user_id = auth.uid()),
    'metas', coalesce((select jsonb_agg(to_jsonb(m) - 'user_id' - 'atualizado_em' order by m.ano)
                         from m27_metas m
                        where m.user_id = auth.uid()
                          and m.ano between extract(year from p_de) and extract(year from p_ate)), '[]'::jsonb),
    'dias', coalesce((select jsonb_agg(jsonb_build_array(d.data, d.treino, d.cardio_min, d.refeicoes, d.nota,
                                                         d.salada, d.fruta, d.legumes, d.agua_manha_ml, d.agua_tarde_ml, d.agua_noite_ml) order by d.data)
                        from m27_dias d
                       where d.user_id = auth.uid() and d.data between p_de and p_ate), '[]'::jsonb),
    'extras', coalesce((select jsonb_agg(to_jsonb(e) - 'user_id' - 'atualizado_em' order by e.data, e.criado_em)
                          from m27_extras e
                         where e.user_id = auth.uid() and e.data between p_de and p_ate), '[]'::jsonb),
    'avaliacoes', coalesce((select jsonb_agg(to_jsonb(a) - 'user_id' order by a.data, a.criado_em)
                              from m27_avaliacoes a where a.user_id = auth.uid()), '[]'::jsonb),
    'fotos', coalesce((select jsonb_agg(to_jsonb(f) - 'user_id' order by f.data, f.criado_em)
                         from m27_fotos f where f.user_id = auth.uid()), '[]'::jsonb),
    'intestino', coalesce((select jsonb_agg(to_jsonb(i) - 'user_id' - 'criado_em' - 'atualizado_em' order by i.data, i.hora)
                             from m27_intestino i
                            where i.user_id = auth.uid() and i.data between p_de and p_ate), '[]'::jsonb)
  )
  where auth.uid() is not null
$$;

-- grava vários dias de uma vez (o app junta os toques e manda em lote). Cada item, por exemplo:
-- {"data": "2027-01-04", "treino": true, "cardio_min": 30, "refeicoes": "pp-l", "nota": null,
--  "salada": true, "fruta": false, "legumes": false, "agua_manha_ml": 1500, "agua_tarde_ml": 500, "agua_noite_ml": 0}
-- Um campo que não vem no item fica como estava (assim a versão antiga do app, que não conhece salada nem água,
-- não apaga o que a versão nova marcou). Um dia que fica vazio (nada marcado, sem água e sem nota) é apagado.
create or replace function public.m27_salvar_dias(p_dias jsonb)
returns integer
language plpgsql security invoker
set search_path = public
as $$
declare
  v_eu  uuid := auth.uid();
  v_n   integer := 0;
  d     jsonb;
  v_dia date;
  a     m27_dias%rowtype;
  v     m27_dias%rowtype;
begin
  if v_eu is null then raise exception 'sem_login'; end if;
  if jsonb_typeof(p_dias) <> 'array' or jsonb_array_length(p_dias) > 400 then raise exception 'lote_invalido'; end if;
  for d in select * from jsonb_array_elements(p_dias) loop
    v_dia := (d->>'data')::date;
    select * into a from m27_dias where user_id = v_eu and data = v_dia;
    if not found then
      a := null;
      a.treino := false; a.cardio_min := 0; a.refeicoes := ''; a.nota := null;
      a.salada := false; a.fruta := false; a.legumes := false; a.agua_manha_ml := 0; a.agua_tarde_ml := 0; a.agua_noite_ml := 0;
    end if;
    v.treino        := case when d ? 'treino'        then coalesce((d->>'treino')::boolean, false)  else a.treino end;
    v.cardio_min    := case when d ? 'cardio_min'    then coalesce((d->>'cardio_min')::int, 0)      else a.cardio_min end;
    v.refeicoes     := case when d ? 'refeicoes'     then coalesce(d->>'refeicoes', '')             else a.refeicoes end;
    v.nota          := case when d ? 'nota'          then nullif(btrim(coalesce(d->>'nota', '')), '') else a.nota end;
    v.salada        := case when d ? 'salada'        then coalesce((d->>'salada')::boolean, false)  else a.salada end;
    v.fruta         := case when d ? 'fruta'         then coalesce((d->>'fruta')::boolean, false)   else a.fruta end;
    v.legumes       := case when d ? 'legumes'       then coalesce((d->>'legumes')::boolean, false) else a.legumes end;
    v.agua_manha_ml := case when d ? 'agua_manha_ml' then coalesce((d->>'agua_manha_ml')::int, 0)   else a.agua_manha_ml end;
    v.agua_tarde_ml := case when d ? 'agua_tarde_ml' then coalesce((d->>'agua_tarde_ml')::int, 0)   else a.agua_tarde_ml end;
    v.agua_noite_ml := case when d ? 'agua_noite_ml' then coalesce((d->>'agua_noite_ml')::int, 0)   else a.agua_noite_ml end;
    if not v.treino and v.cardio_min = 0 and v.refeicoes !~ '[pl]' and v.nota is null
       and not v.salada and not v.fruta and not v.legumes and v.agua_manha_ml = 0 and v.agua_tarde_ml = 0 and v.agua_noite_ml = 0 then
      delete from m27_dias where user_id = v_eu and data = v_dia;
    else
      insert into m27_dias (user_id, data, treino, cardio_min, refeicoes, nota, salada, fruta, legumes,
                            agua_manha_ml, agua_tarde_ml, agua_noite_ml, atualizado_em)
      values (v_eu, v_dia, v.treino, v.cardio_min, v.refeicoes, v.nota, v.salada, v.fruta, v.legumes,
              v.agua_manha_ml, v.agua_tarde_ml, v.agua_noite_ml, now())
      on conflict (user_id, data) do update
        set treino = excluded.treino, cardio_min = excluded.cardio_min, refeicoes = excluded.refeicoes, nota = excluded.nota,
            salada = excluded.salada, fruta = excluded.fruta, legumes = excluded.legumes,
            agua_manha_ml = excluded.agua_manha_ml, agua_tarde_ml = excluded.agua_tarde_ml, agua_noite_ml = excluded.agua_noite_ml,
            atualizado_em = now();
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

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

revoke all on function public.m27_carregar(date, date) from public, anon;
revoke all on function public.m27_salvar_dias(jsonb) from public, anon;
revoke all on function public.m27_apagar_tudo() from public, anon;
grant execute on function public.m27_carregar(date, date) to authenticated;
grant execute on function public.m27_salvar_dias(jsonb) to authenticated;
grant execute on function public.m27_apagar_tudo() to authenticated;

-- ---------- conferência ----------
select 'meu2027 parte 2 ok' as resultado,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'm27_dias'
          and column_name in ('salada', 'fruta', 'legumes', 'agua_manha_ml', 'agua_tarde_ml', 'agua_noite_ml')) as colunas_novas_no_dia,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'm27_extras'
          and column_name in ('refeicao', 'kcal_min', 'kcal_max')) as colunas_novas_na_comida,
       (select rowsecurity and relforcerowsecurity from pg_tables t join pg_class c on c.relname = t.tablename and c.relnamespace = 'public'::regnamespace
         where t.schemaname = 'public' and t.tablename = 'm27_intestino') as coco_bonito_com_rls,
       (select count(*) from information_schema.role_table_grants
         where table_schema = 'public' and table_name = 'm27_intestino' and grantee = 'anon') as permissoes_de_quem_nao_entrou;

-- ============================================================
-- MEU 2027 — DESFAZ a parte 2 do banco (supabase/meu2027_fase2.sql).
-- ATENÇÃO: APAGA o que a parte 2 guardou: salada/fruta/legumes, água, a refeição e a faixa de cada comida,
-- todos os registros do Cocô bonito e a legenda das cores. As comidas continuam, como extras.
-- Só para voltar atrás de propósito. Antes, volte o site para a versão anterior (20261230-02).
-- ============================================================
begin;

-- as funções voltam a ser as da parte 1 (supabase/meu2027.sql)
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
    'dias', coalesce((select jsonb_agg(jsonb_build_array(d.data, d.treino, d.cardio_min, d.refeicoes, d.nota) order by d.data)
                        from m27_dias d
                       where d.user_id = auth.uid() and d.data between p_de and p_ate), '[]'::jsonb),
    'extras', coalesce((select jsonb_agg(to_jsonb(e) - 'user_id' - 'atualizado_em' order by e.data, e.criado_em)
                          from m27_extras e
                         where e.user_id = auth.uid() and e.data between p_de and p_ate), '[]'::jsonb),
    'avaliacoes', coalesce((select jsonb_agg(to_jsonb(a) - 'user_id' order by a.data, a.criado_em)
                              from m27_avaliacoes a where a.user_id = auth.uid()), '[]'::jsonb),
    'fotos', coalesce((select jsonb_agg(to_jsonb(f) - 'user_id' order by f.data, f.criado_em)
                         from m27_fotos f where f.user_id = auth.uid()), '[]'::jsonb)
  )
  where auth.uid() is not null
$$;

create or replace function public.m27_salvar_dias(p_dias jsonb)
returns integer
language plpgsql security invoker
set search_path = public
as $$
declare
  v_eu uuid := auth.uid();
  v_n  integer := 0;
  d    jsonb;
begin
  if v_eu is null then raise exception 'sem_login'; end if;
  if jsonb_typeof(p_dias) <> 'array' or jsonb_array_length(p_dias) > 400 then raise exception 'lote_invalido'; end if;
  for d in select * from jsonb_array_elements(p_dias) loop
    if coalesce((d->>'treino')::boolean, false) = false and coalesce((d->>'cardio_min')::int, 0) = 0
       and coalesce(d->>'refeicoes', '') !~ '[pl]' and nullif(btrim(coalesce(d->>'nota', '')), '') is null then
      delete from m27_dias where user_id = v_eu and data = (d->>'data')::date;
    else
      insert into m27_dias (user_id, data, treino, cardio_min, refeicoes, nota, atualizado_em)
      values (v_eu, (d->>'data')::date, coalesce((d->>'treino')::boolean, false), coalesce((d->>'cardio_min')::int, 0),
              coalesce(d->>'refeicoes', ''), nullif(btrim(coalesce(d->>'nota', '')), ''), now())
      on conflict (user_id, data) do update
        set treino = excluded.treino, cardio_min = excluded.cardio_min, refeicoes = excluded.refeicoes,
            nota = excluded.nota, atualizado_em = now();
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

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
  delete from m27_dias where user_id = v_eu;        get diagnostics v_n = row_count; v_r := v_r || jsonb_build_object('dias', v_n);
  delete from m27_metas where user_id = v_eu;       get diagnostics v_n = row_count; v_r := v_r || jsonb_build_object('metas', v_n);
  delete from m27_perfil where user_id = v_eu;      get diagnostics v_n = row_count; v_r := v_r || jsonb_build_object('perfil', v_n);
  return v_r;
end;
$$;

-- um dia que só tinha salada/fruta/legumes/água fica vazio: sai, como a parte 1 faria
delete from public.m27_dias
 where not treino and cardio_min = 0 and refeicoes !~ '[pl]' and nullif(btrim(coalesce(nota, '')), '') is null;

drop table if exists public.m27_intestino;
alter table public.m27_dias drop constraint if exists m27_dias_agua_ok;
alter table public.m27_dias drop column if exists salada, drop column if exists fruta, drop column if exists legumes,
  drop column if exists agua_manha_ml, drop column if exists agua_tarde_ml, drop column if exists agua_noite_ml;
alter table public.m27_extras drop constraint if exists m27_extras_refeicao_ok, drop constraint if exists m27_extras_faixa_ok;
alter table public.m27_extras drop column if exists refeicao, drop column if exists kcal_min, drop column if exists kcal_max;
alter table public.m27_perfil drop constraint if exists m27_perfil_legenda_ok;
alter table public.m27_perfil drop column if exists legenda_verde, drop column if exists legenda_amarelo, drop column if exists legenda_vermelho;

commit;
select 'meu2027 parte 2 desfeita' as resultado;

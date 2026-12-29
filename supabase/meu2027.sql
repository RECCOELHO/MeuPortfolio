-- ============================================================
-- MEU 2027 — Treino, Cardio e Dieta (parte 1: o banco)
-- Para o projeto do Supabase que já tem a Fazendinha: Supabase > SQL Editor > colar este arquivo > Run.
-- Pode rodar de novo sem problema (não duplica nada e não apaga nada).
-- Não mexe em nenhuma tabela da Fazendinha nem do RabbitFin: só cria as tabelas m27_*, as regras de
-- acesso delas, 3 funções e uma pasta de fotos privada ("meu2027") no Storage.
--
-- Como cada pessoa fica separada:
-- • Quem entra com o Google ganha um id no Supabase Auth (auth.uid()). Toda linha daqui guarda esse id
--   em user_id, e as regras (RLS) só deixam ler, gravar e apagar as linhas do próprio id.
-- • Quem não entrou (anon) não tem permissão nenhuma nestas tabelas.
-- • As fotos ficam no Storage, numa pasta com o id da pessoa ("<id>/..."), e as regras do Storage só
--   deixam cada pessoa ver, enviar e apagar o que está na própria pasta. Nada é público: as fotos só
--   abrem por um link assinado que vence em poucos minutos.
-- ============================================================

-- o projeto tem o Auth e o Storage do Supabase?
do $$
begin
  if to_regprocedure('auth.uid()') is null then
    raise exception 'Este arquivo é para um projeto do Supabase (falta o auth.uid()). Nada foi mudado.';
  end if;
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise exception 'O Storage do Supabase não está ligado neste projeto. Nada foi mudado.';
  end if;
end $$;

-- ---------- tabelas ----------

-- uma linha por pessoa: quando aceitou os avisos e se ligou a IA (desligada até a pessoa ligar)
create table if not exists public.m27_perfil (
  user_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  aceitou_em   timestamptz,
  ia_ligada    boolean not null default false,
  criado_em    timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- as metas de cada ano (as de fábrica: 200 treinos no ano, 200 min de cardio por semana, 4 refeições por dia)
create table if not exists public.m27_metas (
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  ano           smallint not null check (ano between 2020 and 2100),
  treinos_ano   smallint not null default 200 check (treinos_ano between 1 and 366),
  cardio_semana smallint not null default 200 check (cardio_semana between 0 and 5000),
  refeicoes_dia smallint not null default 4 check (refeicoes_dia between 1 and 8),
  atualizado_em timestamptz not null default now(),
  primary key (user_id, ano)
);

-- um dia: treino feito, minutos de cardio e as refeições, uma letra por refeição:
-- p = conforme o plano, l = livre, - = ainda não marcada ("pp-l" = 1ª e 2ª no plano, 3ª sem marcar, 4ª livre)
create table if not exists public.m27_dias (
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data          date not null check (data between date '2020-01-01' and date '2100-12-31'),
  treino        boolean not null default false,
  cardio_min    smallint not null default 0 check (cardio_min between 0 and 1440),
  refeicoes     text not null default '' check (refeicoes ~ '^[pl-]{0,8}$'),
  nota          text check (char_length(nota) <= 280),
  atualizado_em timestamptz not null default now(),
  primary key (user_id, data)
);

-- o que saiu da dieta: o quê, as calorias (estimadas, sempre editáveis) e uma foto opcional (a foto aponta para o extra, em m27_fotos)
create table if not exists public.m27_extras (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data          date not null check (data between date '2020-01-01' and date '2100-12-31'),
  descricao     text not null check (char_length(btrim(descricao)) between 1 and 120),
  kcal          smallint not null default 0 check (kcal between 0 and 10000),
  estimativa    boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists m27_extras_dono on public.m27_extras (user_id, data);

-- as fotos (só o endereço; o arquivo fica no Storage, na pasta da pessoa)
create table if not exists public.m27_fotos (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data      date not null check (data between date '2020-01-01' and date '2100-12-31'),
  tipo      text not null check (tipo in ('evolucao', 'refeicao')),
  pose      text check (pose in ('frente', 'lado', 'costas', 'outra')),
  refeicao  smallint check (refeicao between 1 and 8),      -- foto de uma refeição do dia (1ª, 2ª…)
  extra_id  uuid references public.m27_extras (id) on delete set null, -- ou foto de um extra
  caminho   text not null unique,
  largura   smallint check (largura between 1 and 4000),
  altura    smallint check (altura between 1 and 4000),
  bytes     integer check (bytes between 1 and 1500000),
  criado_em timestamptz not null default now(),
  -- a foto só pode apontar para a pasta da própria pessoa
  check (split_part(caminho, '/', 1) = user_id::text)
);
create index if not exists m27_fotos_dono on public.m27_fotos (user_id, tipo, data desc);

-- avaliação do corpo: peso, % de gordura e massa magra (pelo menos um dos três)
create table if not exists public.m27_avaliacoes (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data           date not null check (data between date '2020-01-01' and date '2100-12-31'),
  peso_kg        numeric(5, 1) check (peso_kg between 20 and 400),
  gordura_pct    numeric(4, 1) check (gordura_pct between 2 and 70),
  massa_magra_kg numeric(5, 1) check (massa_magra_kg between 10 and 300),
  nota           text check (char_length(nota) <= 280),
  criado_em      timestamptz not null default now(),
  check (coalesce(peso_kg, gordura_pct, massa_magra_kg) is not null)
);
create index if not exists m27_avaliacoes_dono on public.m27_avaliacoes (user_id, data desc);

-- ---------- quem pode o quê ----------
-- RLS ligado em todas; uma regra por tabela: só as linhas do próprio auth.uid(), para ler e para gravar.
do $$
declare
  t text;
begin
  foreach t in array array['m27_perfil', 'm27_metas', 'm27_dias', 'm27_fotos', 'm27_extras', 'm27_avaliacoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('drop policy if exists m27_so_o_dono on public.%I', t);
    execute format('create policy m27_so_o_dono on public.%I for all to authenticated
                      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from public, anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- ---------- funções (todas rodam com as permissões de quem chama: o RLS vale dentro delas) ----------

-- tudo o que a tela precisa de uma vez, num intervalo de datas: os dias (compactos), os extras, as metas
-- dos anos do intervalo, todas as avaliações e a lista das fotos (sem os arquivos)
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

-- grava vários dias de uma vez (o app junta os toques e manda em lote). Cada item:
-- {"data": "2027-01-04", "treino": true, "cardio_min": 30, "refeicoes": "pp-l", "nota": null}.
-- Um dia que fica vazio (sem treino, sem cardio, sem refeição marcada e sem nota) é apagado.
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

-- apaga TUDO do Meu 2027 desta pessoa (as fotos do Storage o app apaga antes, pela API do Storage).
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

-- ---------- fotos: a pasta privada "meu2027" no Storage ----------
-- até 1,5 MB por foto (o app reduz antes de enviar, para ~1080 px e ~150 KB), só WebP ou JPEG
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('meu2027', 'meu2027', false, 1500000, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- cada pessoa só vê, envia e apaga o que está na pasta com o próprio id ("<id>/evolucao/....webp").
-- Não há regra de update: uma foto enviada não é trocada por cima, só apagada.
drop policy if exists m27_fotos_ver on storage.objects;
drop policy if exists m27_fotos_enviar on storage.objects;
drop policy if exists m27_fotos_apagar on storage.objects;
create policy m27_fotos_ver on storage.objects for select to authenticated
  using (bucket_id = 'meu2027' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy m27_fotos_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'meu2027' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy m27_fotos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'meu2027' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------- conferência ----------
select 'meu2027 ok' as resultado,
       (select count(*) from pg_tables where schemaname = 'public' and tablename like 'm27\_%' and rowsecurity) as tabelas_com_rls,
       (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'm27\_fotos\_%') as regras_das_fotos,
       (select public from storage.buckets where id = 'meu2027') as pasta_publica;

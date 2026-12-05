-- SÓ NO BANCO LOCAL DE TESTE (cópia). Monta uma fazenda "de vitrine" no jogador Jesse para gravar os Reels:
-- canteiros plantados, oficinas trabalhando, cercados com bichos, pomar, caminhos, enfeites.
do $$
declare
  j uuid := (select id from fazenda_jogadores where apelido = 'Jesse');
  p int := 0;
  r record;
  cult text;
begin
  delete from fazenda_canteiros where jogador_id = j;
  delete from fazenda_construcoes where jogador_id = j;
  delete from fazenda_animais where jogador_id = j;
  update fazenda_jogadores set terrenos = 7 where id = j;

  -- canteiros: (x0, x1, y, cultura)
  for r in select * from (values
      (9, 16, 4, 'milho'), (9, 16, 5, 'tomate'), (9, 16, 6, 'abobora'), (9, 16, 7, 'girassol'),
      (9, 16, 10, 'repolho'), (9, 16, 11, 'cenoura'), (9, 16, 12, 'morango'),
      (0, 15, 17, 'algodao'), (0, 15, 18, 'cana'), (0, 15, 19, 'melancia'),
      (2, 13, 22, 'batata'), (2, 13, 23, 'alface'), (2, 13, 24, 'cenoura'), (2, 13, 25, 'milho')) v(x0, x1, y, c) loop
    for x in r.x0 .. r.x1 loop
      insert into fazenda_canteiros (jogador_id, posicao, estado, cultura, plantado_em, erva, praga, seco, roubado, x, y, adubado)
      select j, p, 'plantado', r.c,
             now() - make_interval(secs => t.tempo_seg * (case when (x + r.y) % 4 = 0 then 1.2 else 0.45 + ((x * 7 + r.y * 3) % 10) / 20.0 end)),
             false, false, false, 0, x, r.y, false
        from fazenda_culturas t where t.id = r.c;
      p := p + 1;
    end loop;
  end loop;

  -- construções: (tipo, x, y)
  for r in select * from (values
      -- cercados
      ('cercado_vaca', 23, 1), ('cercado_galinha', 23, 7), ('cercado_ovelha', 33, 1), ('cercado_porco', 41, 1),
      ('cercado_pato', 33, 8), ('cercado_coelho', 41, 8),
      -- oficinas
      ('queijaria', 0, 13), ('padaria', 3, 13), ('confeitaria', 6, 13), ('sorveteria', 9, 13), ('casa_sucos', 12, 13), ('cafeteria', 15, 13),
      ('tecelagem', 33, 14), ('casa_geleia', 36, 14), ('doceria', 39, 14), ('pipocaria', 42, 14),
      -- casas
      ('casa_vermelha', 18, 1), ('casa_azul', 16, 22),
      -- pomar
      ('laranjeira', 19, 13), ('mangueira', 21, 13), ('jabuticabeira', 19, 15), ('abacateiro', 21, 15), ('limoeiro', 19, 17), ('goiabeira', 21, 17),
      -- enfeites
      ('lampiao', 18, 5), ('lampiao', 21, 5), ('lampiao', 8, 9), ('lampiao', 18, 9), ('flores', 18, 4), ('flores', 19, 4), ('flores', 20, 4), ('flores', 21, 4),
      ('girassol', 18, 6), ('girassol', 21, 6), ('arbusto', 18, 7), ('arbusto', 21, 7),
      ('colmeia', 8, 12), ('feno', 30, 7), ('feno', 30, 8), ('barril', 30, 10), ('caixote', 31, 10), ('balde', 30, 5),
      ('flores', 22, 13), ('flores', 23, 13), ('arbusto', 30, 13), ('flores', 30, 19), ('flores', 31, 19), ('arbusto', 22, 19), ('bau', 31, 14),
      ('placa', 8, 4), ('estatua_chico', 17, 13),
      ('guarda_sol', 6, 34), ('cadeira_praia', 7, 34), ('cadeira_praia', 9, 34), ('guarda_sol', 10, 34), ('coqueiro_praia', 4, 33), ('coqueiro_praia', 13, 33), ('castelo_areia', 11, 35)
    ) v(t, x, y) loop
    insert into fazenda_construcoes (jogador_id, x, y, tipo, colhido_em, iniciado_em, estoque, prontos, pago)
    values (j, r.x, r.y, r.t,
            case when r.t in ('laranjeira','mangueira','jabuticabeira','abacateiro','limoeiro','goiabeira') then now() - interval '3 days' end,
            case when r.t in ('queijaria','padaria','confeitaria','sorveteria','casa_sucos','cafeteria','tecelagem','casa_geleia','doceria','pipocaria') then now() - interval '5 minutes' end,
            case when r.t in ('queijaria','padaria','confeitaria','sorveteria','casa_sucos','cafeteria','tecelagem','casa_geleia','doceria','pipocaria') then 3 else 0 end,
            0, 0);
  end loop;
  -- pinheiros na borda de cima e na direita da mata, e o caminho de pedra
  for x in 9 .. 15 loop if x % 2 = 1 then insert into fazenda_construcoes (jogador_id, x, y, tipo) values (j, x, 1, 'pinheiro') on conflict do nothing; end if; end loop;
  for y in 0 .. 12 loop if y % 2 = 0 then insert into fazenda_construcoes (jogador_id, x, y, tipo) values (j, 31, y, 'pinheiro') on conflict do nothing; end if; end loop;
  for x in 0 .. 31 loop insert into fazenda_construcoes (jogador_id, x, y, tipo) values (j, x, 9, 'caminho_pedra') on conflict do nothing; end loop;
  for yy in 0 .. 21 loop
    insert into fazenda_construcoes (jogador_id, x, y, tipo) values (j, 17, yy, 'caminho_pedra') on conflict do nothing; end loop;

  -- bichos
  for r in select * from (values ('vaca', 5), ('galinha', 8), ('ovelha', 5), ('porco', 4), ('pato', 5), ('coelho', 5)) v(t, n) loop
    for k in 1 .. r.n loop
      insert into fazenda_animais (jogador_id, tipo, alimentado_em, criado_em) values (j, r.t, now() - interval '1 hour', now() - interval '10 days');
    end loop;
  end loop;
end $$;
select 'canteiros', count(*) from fazenda_canteiros where jogador_id = (select id from fazenda_jogadores where apelido = 'Jesse')
union all select 'construcoes', count(*) from fazenda_construcoes where jogador_id = (select id from fazenda_jogadores where apelido = 'Jesse')
union all select 'animais', count(*) from fazenda_animais where jogador_id = (select id from fazenda_jogadores where apelido = 'Jesse');
-- a expedição (para o botão da Ilha aparecer)
insert into fazenda_melhorias (jogador_id, id, nivel) select id, 'expedicao', 1 from fazenda_jogadores where apelido = 'Jesse' on conflict do nothing;

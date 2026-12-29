/* Meu 2027 — os cálculos (sem tela e sem rede: dá para testar no Node).
   Datas são texto 'AAAA-MM-DD' no fuso do aparelho. A semana vai de segunda a domingo.
   Refeições de um dia: uma letra por refeição — p = no plano, l = livre, - = não marcada. */
(function (raiz) {
  'use strict';

  const PADRAO = { treinos_ano: 200, cardio_semana: 200, refeicoes_dia: 4 };

  // ---------- datas ----------
  const dois = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
  // meio-dia, para nenhuma troca de horário de verão mudar o dia
  const deIso = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d, 12); };
  const somaDias = (s, n) => { const d = deIso(s); d.setDate(d.getDate() + n); return iso(d); };
  const diaSemana = (s) => (deIso(s).getDay() + 6) % 7; // 0 = segunda … 6 = domingo
  const inicioSemana = (s) => somaDias(s, -diaSemana(s));
  const fimSemana = (s) => somaDias(inicioSemana(s), 6);
  const inicioMes = (s) => s.slice(0, 8) + '01';
  const diasNoMes = (s) => { const d = deIso(s); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
  const fimMes = (s) => s.slice(0, 8) + dois(diasNoMes(s));
  const anoDe = (s) => Number(s.slice(0, 4));
  const diasNoAno = (ano) => ((ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0 ? 366 : 365);
  const entre = (de, ate) => Math.round((deIso(ate) - deIso(de)) / 86400000); // dias de 'de' até 'ate'
  const diaDoAno = (s) => entre(`${anoDe(s)}-01-01`, s) + 1; // 1º de janeiro = 1
  function* cadaDia(de, ate) { for (let d = de; d <= ate; d = somaDias(d, 1)) yield d; }
  const menor = (a, b) => (a < b ? a : b);
  const maior = (a, b) => (a > b ? a : b);

  // quantos dias do intervalo já chegaram (até hoje, contando hoje)
  function diasPassados(de, ate, hoje) {
    if (hoje < de) return 0;
    return entre(de, menor(ate, hoje)) + 1;
  }

  // ---------- metas ----------
  function metasDoAno(lista, ano) {
    const m = (lista || []).find((x) => Number(x.ano) === Number(ano));
    return {
      ano: Number(ano),
      treinos_ano: m ? Number(m.treinos_ano) : PADRAO.treinos_ano,
      cardio_semana: m ? Number(m.cardio_semana) : PADRAO.cardio_semana,
      refeicoes_dia: m ? Number(m.refeicoes_dia) : PADRAO.refeicoes_dia,
      definida: !!m,
    };
  }

  // ---------- refeições ----------
  const refeicoesDe = (texto, n) => {
    const s = String(texto || '').replace(/[^pl-]/g, '');
    return (s + '-'.repeat(Math.max(0, n - s.length))).slice(0, Math.max(n, s.replace(/-+$/, '').length));
  };
  const marcarRefeicao = (texto, i, valor, n) => {
    const s = refeicoesDe(texto, Math.max(n, i + 1)).split('');
    s[i] = valor === 'p' || valor === 'l' ? valor : '-';
    return s.join('').replace(/-+$/, '');
  };
  const contar = (texto, letra) => (String(texto || '').match(new RegExp(letra, 'g')) || []).length;

  // ---------- um período (semana, mês, ano ou qualquer intervalo) ----------
  // dias: Map ou objeto { 'AAAA-MM-DD': { treino, cardio_min, refeicoes } }; extras: [{ data, kcal }]
  // `desde` (opcional): o dia em que a pessoa começou; antes dele nenhuma refeição conta como "sem marcar"
  function resumo(dias, extras, de, ate, hoje, refeicoesDia, desde) {
    const pega = dias instanceof Map ? (d) => dias.get(d) : (d) => dias[d];
    const r = { de, ate, treinos: 0, cardio: 0, plano: 0, livre: 0, marcadas: 0, esperadas: 0, naoMarcadas: 0,
                aderencia: null, extras: 0, kcal: 0, diasComRegistro: 0, diasPassados: diasPassados(de, ate, hoje) };
    for (const d of cadaDia(de, ate)) {
      const x = pega(d);
      if (!x) continue;
      const p = contar(x.refeicoes, 'p'), l = contar(x.refeicoes, 'l');
      if (x.treino) r.treinos++;
      r.cardio += Number(x.cardio_min) || 0;
      r.plano += p; r.livre += l;
      if (x.treino || x.cardio_min > 0 || p + l > 0) r.diasComRegistro++;
    }
    for (const e of extras || []) if (e.data >= de && e.data <= ate) { r.extras++; r.kcal += Number(e.kcal) || 0; }
    r.marcadas = r.plano + r.livre;
    const deConta = desde && desde > de ? desde : de;
    r.esperadas = (deConta > ate ? 0 : diasPassados(deConta, ate, hoje)) * refeicoesDia;
    r.naoMarcadas = Math.max(0, r.esperadas - r.marcadas);
    r.aderencia = r.marcadas ? r.plano / r.marcadas : null; // sem nenhuma marcada, não há aderência (traço na tela)
    return r;
  }

  // ---------- os períodos do Resumo ----------
  // a semana (segunda a domingo), o mês ou o ano que contém `ref`
  function periodo(modo, ref) {
    if (modo === 'semana') return { de: inicioSemana(ref), ate: fimSemana(ref) };
    if (modo === 'mes') return { de: inicioMes(ref), ate: fimMes(ref) };
    const a = anoDe(ref);
    return { de: `${a}-01-01`, ate: `${a}-12-31` };
  }
  // a meta de cardio de um período: na semana é a própria meta; no mês e no ano, proporcional aos dias
  const metaCardio = (modo, metaSemana, de, ate) => (modo === 'semana' ? metaSemana : Math.round((metaSemana * (entre(de, ate) + 1)) / 7));

  // ---------- extras ----------
  // um extra como vai para o banco. Devolve { erro: 'descricao' | 'kcal' } ou { extra }.
  // `kcalIa` é o número que a IA sugeriu: enquanto a pessoa não muda o número, o extra fica marcado
  // como "estimativa da IA" (e sempre como estimativa); se ela muda, o número passa a ser dela.
  function limparExtra(c) {
    const descricao = String(c.descricao == null ? '' : c.descricao).trim();
    const t = String(c.kcal == null ? '' : c.kcal).trim().replace(',', '.');
    const kcal = t === '' ? NaN : Math.round(Number(t));
    if (!descricao || descricao.length > 120) return { erro: 'descricao' };
    if (!(kcal >= 0 && kcal <= 10000)) return { erro: 'kcal' };
    const ia = c.kcalIa !== undefined && c.kcalIa !== null && c.kcalIa !== '' && Number(c.kcalIa) === kcal;
    return { erro: null, extra: { descricao, kcal, estimativa: ia ? true : !!c.estimativa, fonte: ia ? 'ia' : 'manual' } };
  }
  const kcalDe = (extras, de, ate) => (extras || []).reduce((s, e) => s + (e.data >= de && e.data <= ate ? Number(e.kcal) || 0 : 0), 0);

  // ---------- as metas do ano: feito, falta, ritmo ----------
  const um = (v) => Math.round(v * 10) / 10;

  function treinos(dias, ano, hoje, meta) {
    const de = `${ano}-01-01`, ate = `${ano}-12-31`, total = diasNoAno(ano);
    const feito = resumo(dias, [], de, ate, hoje, 0).treinos;
    const passados = diasPassados(de, ate, hoje);
    const restantes = total - passados + (hoje >= de && hoje <= ate ? 1 : 0); // hoje ainda conta como dia para treinar
    const falta = Math.max(0, meta - feito);
    const esperado = meta * passados / total;
    const semanasRestantes = restantes / 7;
    return {
      feito, meta, falta,
      pct: meta ? feito / meta : 0,
      esperado: um(esperado),
      diferenca: Math.round(feito - esperado), // + à frente do ritmo, − atrás
      semanasRestantes: um(semanasRestantes),
      porSemana: semanasRestantes > 0 ? um(falta / semanasRestantes) : null,
      metaPorSemana: um(meta * 7 / total),
      semana: hoje >= de && hoje <= ate ? resumo(dias, [], inicioSemana(hoje), fimSemana(hoje), hoje, 0).treinos : 0,
      mes: hoje >= de && hoje <= ate ? resumo(dias, [], inicioMes(hoje), fimMes(hoje), hoje, 0).treinos : 0,
      encerrado: hoje > ate,
    };
  }

  function cardio(dias, ano, hoje, metaSemana) {
    const de = `${ano}-01-01`, ate = `${ano}-12-31`, total = diasNoAno(ano);
    const noAno = hoje >= de && hoje <= ate;
    const ref = noAno ? hoje : hoje < de ? de : ate;
    const sem = resumo(dias, [], inicioSemana(ref), fimSemana(ref), hoje, 0).cardio;
    const diasRestSemana = noAno ? 7 - diaSemana(hoje) : 7; // contando hoje
    const faltaSem = Math.max(0, metaSemana - sem);
    const mesMeta = Math.round(metaSemana * diasNoMes(ref) / 7);
    const mes = resumo(dias, [], inicioMes(ref), fimMes(ref), hoje, 0).cardio;
    const anoMeta = Math.round(metaSemana * total / 7);
    const anoFeito = resumo(dias, [], de, ate, hoje, 0).cardio;
    const passados = diasPassados(de, ate, hoje);
    return {
      semana: { feito: sem, meta: metaSemana, falta: faltaSem, diasRestantes: diasRestSemana,
                porDia: faltaSem && diasRestSemana ? Math.ceil(faltaSem / diasRestSemana) : 0,
                pct: metaSemana ? sem / metaSemana : 0 },
      mes: { feito: mes, meta: mesMeta, falta: Math.max(0, mesMeta - mes), pct: mesMeta ? mes / mesMeta : 0 },
      ano: { feito: anoFeito, meta: anoMeta, falta: Math.max(0, anoMeta - anoFeito), pct: anoMeta ? anoFeito / anoMeta : 0,
             esperado: Math.round(anoMeta * passados / total), diferenca: Math.round(anoFeito - anoMeta * passados / total) },
    };
  }

  // ---------- corpo ----------
  const numero = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
  const massaMagra = (peso, gordura) => {
    const p = numero(peso), g = numero(gordura);
    return p !== null && g !== null && p > 0 && g >= 0 && g < 100 ? um(p * (1 - g / 100)) : null;
  };

  // a massa magra de uma avaliação: a que foi anotada ou, se ficou em branco, a calculada por peso e % de gordura
  const magraDe = (a) => (!a ? null : numero(a.massa_magra_kg) !== null ? numero(a.massa_magra_kg) : massaMagra(a.peso_kg, a.gordura_pct));

  // uma avaliação como vai para o banco. Devolve { erro: 'data' | 'vazia' | 'faixa' | 'magra' } ou { avaliacao }.
  // Com peso e % de gordura e a massa magra em branco, a massa magra é calculada.
  function limparAvaliacao(c, hoje) {
    const num = (v) => {
      const s = String(v == null ? '' : v).replace(',', '.').trim();
      if (s === '') return null;
      const n = Number(s);
      return Number.isFinite(n) ? um(n) : NaN;
    };
    const a = { data: String(c.data || ''), peso_kg: num(c.peso_kg), gordura_pct: num(c.gordura_pct), massa_magra_kg: num(c.massa_magra_kg),
      nota: String(c.nota == null ? '' : c.nota).trim() || null };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a.data) || (hoje && a.data > hoje)) return { erro: 'data' };
    if ([a.peso_kg, a.gordura_pct, a.massa_magra_kg].some((v) => Number.isNaN(v))) return { erro: 'faixa' };
    if (a.massa_magra_kg === null) a.massa_magra_kg = massaMagra(a.peso_kg, a.gordura_pct);
    if (a.peso_kg === null && a.gordura_pct === null && a.massa_magra_kg === null) return { erro: 'vazia' };
    const fora = (v, x, y) => v !== null && !(v >= x && v <= y);
    if (fora(a.peso_kg, 20, 400) || fora(a.gordura_pct, 2, 70) || fora(a.massa_magra_kg, 10, 300)) return { erro: 'faixa' };
    if (a.peso_kg !== null && a.massa_magra_kg !== null && a.massa_magra_kg > a.peso_kg) return { erro: 'magra' };
    return { erro: null, avaliacao: a };
  }

  // a avaliação anterior a uma (por data) e a diferença de cada medida
  function comparaAvaliacoes(lista) {
    const ord = [...(lista || [])].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
    const ultima = ord[ord.length - 1] || null, anterior = ord[ord.length - 2] || null;
    const dif = (k) => (ultima && anterior && ultima[k] != null && anterior[k] != null ? um(ultima[k] - anterior[k]) : null);
    const mu = magraDe(ultima), ma = magraDe(anterior);
    return { ultima, anterior, peso: dif('peso_kg'), gordura: dif('gordura_pct'), magra: mu !== null && ma !== null ? um(mu - ma) : null, magraUltima: mu };
  }

  // ---------- séries para os gráficos ----------
  function porDia(dias, de, ate, campo) {
    const pega = dias instanceof Map ? (d) => dias.get(d) : (d) => dias[d];
    const out = [];
    for (const d of cadaDia(de, ate)) {
      const x = pega(d);
      out.push(campo === 'treino' ? (x && x.treino ? 1 : 0) : (x ? Number(x[campo]) || 0 : 0));
    }
    return out;
  }
  function porMes(dias, ano, campo) {
    const out = [];
    for (let m = 1; m <= 12; m++) {
      const de = `${ano}-${dois(m)}-01`;
      out.push(porDia(dias, de, fimMes(de), campo).reduce((a, b) => a + b, 0));
    }
    return out;
  }

  const api = { PADRAO, iso, deIso, somaDias, diaSemana, inicioSemana, fimSemana, inicioMes, fimMes, diasNoMes,
    anoDe, diasNoAno, diaDoAno, entre, cadaDia, diasPassados, menor, maior, metasDoAno, refeicoesDe, marcarRefeicao,
    contar, resumo, periodo, metaCardio, limparExtra, kcalDe, treinos, cardio, numero, massaMagra, magraDe, limparAvaliacao,
    comparaAvaliacoes, porDia, porMes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.M27Calc = api;
})(typeof window !== 'undefined' ? window : globalThis);

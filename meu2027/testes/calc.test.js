// node meu2027/testes/calc.test.js — confere as contas do Meu 2027
'use strict';
const assert = require('assert');
const C = require('../calc.js');
let n = 0;
const t = (nome, f) => { f(); n++; console.log('ok -', nome); };

t('datas e semana de segunda a domingo', () => {
  assert.strictEqual(C.diaSemana('2027-01-04'), 0); // segunda
  assert.strictEqual(C.diaSemana('2027-01-03'), 6); // domingo
  assert.strictEqual(C.inicioSemana('2027-01-01'), '2026-12-28');
  assert.strictEqual(C.fimSemana('2027-01-01'), '2027-01-03');
  assert.strictEqual(C.fimMes('2028-02-10'), '2028-02-29');
  assert.strictEqual(C.diasNoAno(2027), 365);
  assert.strictEqual(C.diasNoAno(2028), 366);
  assert.strictEqual(C.diaDoAno('2027-12-31'), 365);
  assert.strictEqual(C.somaDias('2027-03-31', 1), '2027-04-01');
  // troca de horário de verão não pula dia
  let d = '2027-01-01', k = 0; for (; d <= '2027-12-31'; d = C.somaDias(d, 1)) k++; assert.strictEqual(k, 365);
});

t('refeições: marcar, desmarcar e contar', () => {
  assert.strictEqual(C.marcarRefeicao('', 2, 'p', 4), '--p');
  assert.strictEqual(C.marcarRefeicao('--p', 3, 'l', 4), '--pl');
  assert.strictEqual(C.marcarRefeicao('--pl', 3, null, 4), '--p');
  assert.strictEqual(C.marcarRefeicao('--p', 2, null, 4), '');
  assert.strictEqual(C.refeicoesDe('p', 4), 'p---');
  assert.strictEqual(C.refeicoesDe('pplp-l', 4), 'pplp-l'); // meta baixou para 4, mas o que foi marcado não some
  assert.strictEqual(C.contar('pplp', 'p'), 3);
});

const dias = new Map([
  ['2026-12-31', { treino: true, cardio_min: 40, refeicoes: 'pppp' }], // fora de 2027
  ['2027-01-01', { treino: true, cardio_min: 30, refeicoes: 'ppl' }],
  ['2027-01-02', { treino: false, cardio_min: 0, refeicoes: 'pppp' }],
  ['2027-01-04', { treino: true, cardio_min: 45, refeicoes: 'pplp' }],
  ['2027-01-05', { treino: true, cardio_min: 20, refeicoes: '' }],
]);
const extras = [{ data: '2027-01-01', kcal: 570 }, { data: '2027-01-04', kcal: 250 }, { data: '2026-12-31', kcal: 900 }];

t('resumo de um período soma só as datas do período', () => {
  const r = C.resumo(dias, extras, '2027-01-01', '2027-01-07', '2027-01-05', 4);
  assert.strictEqual(r.treinos, 3);
  assert.strictEqual(r.cardio, 95);
  assert.strictEqual(r.plano, 9); assert.strictEqual(r.livre, 2);
  assert.strictEqual(r.extras, 2); assert.strictEqual(r.kcal, 820);
  assert.strictEqual(r.diasPassados, 5);
  assert.strictEqual(r.esperadas, 20); assert.strictEqual(r.naoMarcadas, 9);
  assert.strictEqual(r.aderencia, 9 / 11);
  const vazio = C.resumo(new Map(), [], '2027-02-01', '2027-02-28', '2027-02-10', 4);
  assert.strictEqual(vazio.aderencia, null); // nada marcado: traço, não 0%
  assert.strictEqual(vazio.treinos, 0);
});

t('treinos do ano: feito, falta, ritmo', () => {
  const r = C.treinos(dias, 2027, '2027-01-05', 200);
  assert.strictEqual(r.feito, 3); assert.strictEqual(r.falta, 197);
  assert.strictEqual(r.pct, 0.015);
  // 5 dias passados de 365: esperado 200*5/365 = 2,7
  assert.strictEqual(r.esperado, 2.7); assert.strictEqual(r.diferenca, 0);
  // restam 361 dias contando hoje = 51,6 semanas; 197/51,57 = 3,8 por semana
  assert.strictEqual(r.semanasRestantes, 51.6); assert.strictEqual(r.porSemana, 3.8);
  assert.strictEqual(r.metaPorSemana, 3.8);
  assert.strictEqual(r.semana, 2); // seg 4 e ter 5
  assert.strictEqual(r.mes, 3);
  const antes = C.treinos(new Map([['2026-12-28', { treino: true }]]), 2027, '2026-12-28', 200); // o ano ainda não começou: treino de 2026 não conta
  assert.strictEqual(antes.feito, 0); assert.strictEqual(antes.esperado, 0); assert.strictEqual(antes.semanasRestantes, 52.1);
  const meta = C.treinos(new Map([['2027-03-01', { treino: true }]]), 2027, '2027-12-31', 1);
  assert.strictEqual(meta.falta, 0); assert.strictEqual(meta.pct, 1);
});

t('cardio: semana, mês e ano', () => {
  const r = C.cardio(dias, 2027, '2027-01-05', 200);
  assert.strictEqual(r.semana.feito, 65); // seg 45 + ter 20
  assert.strictEqual(r.semana.falta, 135);
  assert.strictEqual(r.semana.diasRestantes, 6); // ter (hoje) até dom
  assert.strictEqual(r.semana.porDia, 23); // 135/6 = 22,5 → 23
  assert.strictEqual(r.mes.meta, Math.round(200 * 31 / 7)); // 886
  assert.strictEqual(r.mes.feito, 95);
  assert.strictEqual(r.ano.meta, Math.round(200 * 365 / 7));
  assert.strictEqual(r.ano.feito, 95);
  // semana que começa em 2026: o dia 31/12/2026 conta na semana, não no ano
  const ate1 = new Map([...dias].filter(([d]) => d <= '2027-01-01'));
  const s = C.cardio(ate1, 2027, '2027-01-01', 200);
  assert.strictEqual(s.semana.feito, 70);
  assert.strictEqual(s.ano.feito, 30);
  const feita = C.cardio(new Map([['2027-01-04', { cardio_min: 250 }]]), 2027, '2027-01-04', 200);
  assert.strictEqual(feita.semana.falta, 0); assert.strictEqual(feita.semana.porDia, 0);
});

t('metas: padrão e salvas', () => {
  assert.deepStrictEqual(C.metasDoAno([], 2027), { ano: 2027, treinos_ano: 200, cardio_semana: 200, refeicoes_dia: 4, definida: false });
  assert.strictEqual(C.metasDoAno([{ ano: 2027, treinos_ano: 150, cardio_semana: 300, refeicoes_dia: 5 }], 2027).treinos_ano, 150);
});

t('corpo: massa magra e comparação', () => {
  assert.strictEqual(C.massaMagra(82.4, 21.5), 64.7);
  assert.strictEqual(C.massaMagra(82.4, null), null);
  assert.strictEqual(C.massaMagra(82.4, ''), null);
  assert.strictEqual(C.massaMagra('82.4', '21.5'), 64.7);
  const c = C.comparaAvaliacoes([
    { data: '2027-02-01', peso_kg: 81.6, gordura_pct: 20.4, massa_magra_kg: 65.0 },
    { data: '2027-01-02', peso_kg: 82.4, gordura_pct: 21.5, massa_magra_kg: 64.7 },
  ]);
  assert.strictEqual(c.ultima.data, '2027-02-01');
  assert.strictEqual(c.peso, -0.8); assert.strictEqual(c.gordura, -1.1); assert.strictEqual(c.magra, 0.3);
  assert.strictEqual(C.comparaAvaliacoes([{ data: '2027-01-02', peso_kg: 82 }]).peso, null);
});

t('resumo: refeições sem marcar só contam a partir do primeiro dia de uso', () => {
  assert.strictEqual(C.resumo(dias, [], '2027-01-01', '2027-01-07', '2027-01-07', 4).esperadas, 28);
  assert.strictEqual(C.resumo(dias, [], '2027-01-01', '2027-01-07', '2027-01-07', 4, '2027-01-05').esperadas, 12);
  assert.strictEqual(C.resumo(dias, [], '2027-01-01', '2027-01-07', '2027-01-07', 4, '2027-02-01').esperadas, 0);
  assert.strictEqual(C.resumo(dias, [], '2027-01-01', '2027-01-07', '2027-01-07', 4, '2026-12-01').esperadas, 28);
});

t('séries por dia e por mês', () => {
  assert.deepStrictEqual(C.porDia(dias, '2027-01-01', '2027-01-05', 'cardio_min'), [30, 0, 0, 45, 20]);
  assert.deepStrictEqual(C.porDia(dias, '2027-01-01', '2027-01-05', 'treino'), [1, 0, 0, 1, 1]);
  const m = C.porMes(dias, 2027, 'treino');
  assert.strictEqual(m.length, 12); assert.strictEqual(m[0], 3); assert.strictEqual(m.reduce((a, b) => a + b, 0), 3);
});
// ---------- resumos semanal, mensal e anual (os mesmos números das telas Resumo e Metas) ----------
// janeiro de 2027: a 1ª semana cheia vai de seg 04 a dom 10; fevereiro tem um dia também
const jan = new Map([
  ['2027-01-04', { treino: true, cardio_min: 30, refeicoes: 'pppp' }],
  ['2027-01-05', { treino: true, cardio_min: 0, refeicoes: 'ppl' }],
  ['2027-01-07', { treino: false, cardio_min: 45, refeicoes: 'llpp' }],
  ['2027-01-10', { treino: true, cardio_min: 60, refeicoes: '' }],
  ['2027-01-11', { treino: true, cardio_min: 20, refeicoes: 'p-p' }],
  ['2027-01-31', { treino: false, cardio_min: 50, refeicoes: 'pppl' }],
  ['2027-02-01', { treino: true, cardio_min: 40, refeicoes: 'pppp' }],
]);
const exJan = [
  { data: '2027-01-05', kcal: 420 }, { data: '2027-01-07', kcal: 250 }, { data: '2027-01-07', kcal: 180 },
  { data: '2027-01-31', kcal: 900 }, { data: '2027-02-01', kcal: 300 }, { data: '2026-12-31', kcal: 1000 },
];

t('períodos: semana de segunda a domingo, mês e ano', () => {
  assert.deepStrictEqual(C.periodo('semana', '2027-01-07'), { de: '2027-01-04', ate: '2027-01-10' });
  assert.deepStrictEqual(C.periodo('semana', '2027-01-03'), { de: '2026-12-28', ate: '2027-01-03' }); // domingo fecha a semana
  assert.deepStrictEqual(C.periodo('mes', '2027-02-14'), { de: '2027-02-01', ate: '2027-02-28' });
  assert.deepStrictEqual(C.periodo('mes', '2028-02-14'), { de: '2028-02-01', ate: '2028-02-29' });
  assert.deepStrictEqual(C.periodo('ano', '2027-07-01'), { de: '2027-01-01', ate: '2027-12-31' });
  assert.strictEqual(C.metaCardio('semana', 200, '2027-01-04', '2027-01-10'), 200);
  assert.strictEqual(C.metaCardio('mes', 200, '2027-01-01', '2027-01-31'), 886); // 200 × 31 / 7
  assert.strictEqual(C.metaCardio('mes', 200, '2027-02-01', '2027-02-28'), 800); // 4 semanas exatas
  assert.strictEqual(C.metaCardio('ano', 200, '2027-01-01', '2027-12-31'), 10429); // 200 × 365 / 7
  assert.strictEqual(C.metaCardio('ano', 150, '2028-01-01', '2028-12-31'), 7843); // ano bissexto: 150 × 366 / 7
});

t('resumo semanal: treinos, cardio, refeições, aderência, extras e kcal', () => {
  const P = C.periodo('semana', '2027-01-07');
  const r = C.resumo(jan, exJan, P.de, P.ate, '2027-01-10', 4, '2027-01-01');
  assert.strictEqual(r.treinos, 3);            // seg, ter, dom
  assert.strictEqual(r.cardio, 135);           // 30 + 45 + 60
  assert.strictEqual(r.plano, 8); assert.strictEqual(r.livre, 3);
  assert.strictEqual(r.marcadas, 11);
  assert.strictEqual(r.esperadas, 28);         // 7 dias × 4
  assert.strictEqual(r.naoMarcadas, 17);
  assert.strictEqual(r.aderencia, 8 / 11);     // só sobre as marcadas: 72,7%
  assert.strictEqual(r.extras, 3); assert.strictEqual(r.kcal, 850);
  assert.strictEqual(r.diasComRegistro, 4);
  // no meio da semana (quarta), só os dias que já chegaram contam como esperados
  const meio = C.resumo(jan, exJan, P.de, P.ate, '2027-01-06', 4, '2027-01-01');
  assert.strictEqual(meio.esperadas, 12); assert.strictEqual(meio.diasPassados, 3);
});

t('resumo mensal: janeiro inteiro, sem pegar dezembro nem fevereiro', () => {
  const P = C.periodo('mes', '2027-01-20');
  const r = C.resumo(jan, exJan, P.de, P.ate, '2027-02-10', 4, '2027-01-01');
  assert.strictEqual(r.treinos, 4);            // 04, 05, 10, 11
  assert.strictEqual(r.cardio, 205);           // 30 + 45 + 60 + 20 + 50
  assert.strictEqual(r.plano, 13); assert.strictEqual(r.livre, 4);
  assert.strictEqual(r.aderencia, 13 / 17);
  assert.strictEqual(r.extras, 4); assert.strictEqual(r.kcal, 1750); // o de 31/12/2026 e o de 01/02 ficam de fora
  assert.strictEqual(r.esperadas, 124);        // 31 dias × 4
  assert.strictEqual(C.kcalDe(exJan, P.de, P.ate), 1750);
});

t('resumo anual: o ano inteiro e a meta proporcional', () => {
  const P = C.periodo('ano', '2027-01-20');
  const r = C.resumo(jan, exJan, P.de, P.ate, '2027-02-01', 4, '2027-01-04');
  assert.strictEqual(r.treinos, 5); assert.strictEqual(r.cardio, 245);
  assert.strictEqual(r.extras, 5); assert.strictEqual(r.kcal, 2050);
  assert.strictEqual(r.plano, 17); assert.strictEqual(r.livre, 4);
  assert.strictEqual(r.esperadas, 29 * 4);     // de 04/01 (primeiro dia de uso) até 01/02 = 29 dias
  assert.deepStrictEqual(C.porMes(jan, 2027, 'treino').slice(0, 3), [4, 1, 0]);
  assert.deepStrictEqual(C.porMes(jan, 2027, 'cardio_min').slice(0, 3), [205, 40, 0]);
});

t('aderência: só livres = 0%, nada marcado = sem número, refeição a mais não some', () => {
  const so = new Map([['2027-03-01', { refeicoes: 'llll' }]]);
  assert.strictEqual(C.resumo(so, [], '2027-03-01', '2027-03-01', '2027-03-01', 4).aderencia, 0);
  const tudo = new Map([['2027-03-01', { refeicoes: 'pppp' }]]);
  assert.strictEqual(C.resumo(tudo, [], '2027-03-01', '2027-03-01', '2027-03-01', 4).aderencia, 1);
  const buraco = new Map([['2027-03-01', { refeicoes: 'p--l' }]]); // 2ª e 3ª sem marcar não entram na conta
  const rb = C.resumo(buraco, [], '2027-03-01', '2027-03-01', '2027-03-01', 4);
  assert.strictEqual(rb.aderencia, 0.5); assert.strictEqual(rb.naoMarcadas, 2);
  const cinco = new Map([['2027-03-01', { refeicoes: 'ppppl' }]]); // marcou 5 com a meta em 4
  const rc = C.resumo(cinco, [], '2027-03-01', '2027-03-01', '2027-03-01', 4);
  assert.strictEqual(rc.marcadas, 5); assert.strictEqual(rc.naoMarcadas, 0); assert.strictEqual(rc.aderencia, 0.8);
});

t('extras: validação, calorias editáveis e estimativa da IA', () => {
  assert.deepStrictEqual(C.limparExtra({ descricao: '  Pizza  ', kcal: '570', estimativa: true }),
    { erro: null, extra: { descricao: 'Pizza', kcal: 570, estimativa: true, fonte: 'manual' } });
  assert.strictEqual(C.limparExtra({ descricao: 'Bolo', kcal: '312,6', estimativa: false }).extra.kcal, 313); // vírgula e arredonda
  assert.strictEqual(C.limparExtra({ descricao: 'Água', kcal: '0' }).extra.kcal, 0);
  assert.strictEqual(C.limparExtra({ descricao: '', kcal: 100 }).erro, 'descricao');
  assert.strictEqual(C.limparExtra({ descricao: 'x'.repeat(121), kcal: 100 }).erro, 'descricao');
  assert.strictEqual(C.limparExtra({ descricao: 'Sorvete', kcal: '' }).erro, 'kcal');
  assert.strictEqual(C.limparExtra({ descricao: 'Sorvete', kcal: '-5' }).erro, 'kcal');
  assert.strictEqual(C.limparExtra({ descricao: 'Sorvete', kcal: '10001' }).erro, 'kcal');
  assert.strictEqual(C.limparExtra({ descricao: 'Sorvete', kcal: 'abc' }).erro, 'kcal');
  // número da IA mantido: fica "estimativa da IA" e sempre estimativa, mesmo com a caixa desmarcada
  assert.deepStrictEqual(C.limparExtra({ descricao: 'Hambúrguer', kcal: '650', estimativa: false, kcalIa: 650 }).extra,
    { descricao: 'Hambúrguer', kcal: 650, estimativa: true, fonte: 'ia' });
  // a pessoa mudou o número da IA: o número passa a ser dela
  assert.deepStrictEqual(C.limparExtra({ descricao: 'Hambúrguer', kcal: '700', estimativa: false, kcalIa: 650 }).extra,
    { descricao: 'Hambúrguer', kcal: 700, estimativa: false, fonte: 'manual' });
  // editar as kcal de um extra muda os totais do dia e do período
  const lista = [{ data: '2027-01-05', kcal: 420 }, { data: '2027-01-05', kcal: 250 }];
  assert.strictEqual(C.kcalDe(lista, '2027-01-05', '2027-01-05'), 670);
  lista[0].kcal = C.limparExtra({ descricao: 'Pizza', kcal: '380' }).extra.kcal;
  assert.strictEqual(C.kcalDe(lista, '2027-01-05', '2027-01-05'), 630);
  assert.strictEqual(C.resumo(new Map(), lista, '2027-01-04', '2027-01-10', '2027-01-10', 4).kcal, 630);
});

t('massa magra: calculada, anotada, em branco e fora da faixa', () => {
  assert.strictEqual(C.massaMagra(70, 0), 70);
  assert.strictEqual(C.massaMagra(70, 100), null);
  assert.strictEqual(C.massaMagra(0, 20), null);
  assert.strictEqual(C.massaMagra(90, 25), 67.5);
  assert.strictEqual(C.magraDe({ peso_kg: 90, gordura_pct: 25, massa_magra_kg: null }), 67.5); // em branco: calculada
  assert.strictEqual(C.magraDe({ peso_kg: 90, gordura_pct: 25, massa_magra_kg: 66 }), 66);     // anotada vale mais
  assert.strictEqual(C.magraDe({ peso_kg: 90 }), null);
  const h = '2027-03-10';
  assert.deepStrictEqual(C.limparAvaliacao({ data: '2027-03-01', peso_kg: '83,2', gordura_pct: '22,4', massa_magra_kg: '' }, h).avaliacao,
    { data: '2027-03-01', peso_kg: 83.2, gordura_pct: 22.4, massa_magra_kg: 64.6, nota: null });
  assert.strictEqual(C.limparAvaliacao({ data: '2027-03-01', peso_kg: '83.2', gordura_pct: '', massa_magra_kg: '' }, h).avaliacao.massa_magra_kg, null);
  assert.strictEqual(C.limparAvaliacao({ data: '2027-03-01', peso_kg: '83', gordura_pct: '22', massa_magra_kg: '60' }, h).avaliacao.massa_magra_kg, 60);
  assert.strictEqual(C.limparAvaliacao({ data: '2027-03-01', massa_magra_kg: '62', nota: ' ok ' }, h).avaliacao.nota, 'ok');
  assert.strictEqual(C.limparAvaliacao({ data: '2027-03-11', peso_kg: '80' }, h).erro, 'data');   // data no futuro
  assert.strictEqual(C.limparAvaliacao({ data: '', peso_kg: '80' }, h).erro, 'data');
  assert.strictEqual(C.limparAvaliacao({ data: '2027-03-01' }, h).erro, 'vazia');
  assert.strictEqual(C.limparAvaliacao({ data: '2027-03-01', peso_kg: '15' }, h).erro, 'faixa');
  assert.strictEqual(C.limparAvaliacao({ data: '2027-03-01', gordura_pct: '75' }, h).erro, 'faixa');
  assert.strictEqual(C.limparAvaliacao({ data: '2027-03-01', peso_kg: 'abc' }, h).erro, 'faixa');
  assert.strictEqual(C.limparAvaliacao({ data: '2027-03-01', peso_kg: '70', massa_magra_kg: '75' }, h).erro, 'magra');
  // a comparação usa a massa magra calculada quando ela ficou em branco numa das datas
  const c = C.comparaAvaliacoes([{ data: '2027-01-02', peso_kg: 90, gordura_pct: 25 }, { data: '2027-02-02', peso_kg: 88, gordura_pct: 23, massa_magra_kg: 67.8 }]);
  assert.strictEqual(c.magra, 0.3); assert.strictEqual(c.magraUltima, 67.8);
});

t('treinos: ritmo no meio do ano, no fim, em ano bissexto e com meta batida', () => {
  // 1º de julho de 2027: 182 dias passados de 365
  const d = new Map(); for (let k = 0; k < 90; k++) d.set(C.somaDias('2027-01-01', k * 2), { treino: true });
  const r = C.treinos(d, 2027, '2027-07-01', 200);
  assert.strictEqual(r.feito, 90); assert.strictEqual(r.falta, 110); assert.strictEqual(r.pct, 0.45);
  assert.strictEqual(r.esperado, 99.7);        // 200 × 182 / 365
  assert.strictEqual(r.diferenca, -10);        // 10 atrás do ritmo
  assert.strictEqual(r.semanasRestantes, 26.3); // 184 dias contando hoje
  assert.strictEqual(r.porSemana, 4.2);        // 110 / 26,29
  // último dia do ano: o ritmo que falta é tudo o que falta nesse dia
  const fim = C.treinos(d, 2027, '2027-12-31', 200);
  assert.strictEqual(fim.semanasRestantes, 0.1); assert.strictEqual(fim.porSemana, 770); assert.strictEqual(fim.encerrado, false);
  const depois = C.treinos(d, 2027, '2028-01-02', 200);
  assert.strictEqual(depois.encerrado, true); assert.strictEqual(depois.porSemana, null); assert.strictEqual(depois.feito, 90);
  // 2028 tem 366 dias: o ritmo da meta é 200 × 7 / 366
  assert.strictEqual(C.treinos(new Map(), 2028, '2028-01-01', 200).metaPorSemana, 3.8);
  assert.strictEqual(C.treinos(new Map(), 2028, '2028-12-31', 200).esperado, 200);
  // meta batida antes do fim: falta 0, 100% e nada por semana
  const muitos = new Map(); for (let k = 0; k < 210; k++) muitos.set(C.somaDias('2027-01-01', k), { treino: true });
  const b = C.treinos(muitos, 2027, '2027-08-15', 200);
  assert.strictEqual(b.falta, 0); assert.strictEqual(b.pct, 1.05); assert.strictEqual(b.porSemana, 0);
});

t('cardio: semana com meta zero, minutos por dia no domingo e semana que vira o mês', () => {
  const z = C.cardio(new Map([['2027-01-05', { cardio_min: 30 }]]), 2027, '2027-01-06', 0);
  assert.strictEqual(z.semana.falta, 0); assert.strictEqual(z.semana.pct, 0); assert.strictEqual(z.semana.porDia, 0);
  const dom = C.cardio(new Map([['2027-01-04', { cardio_min: 120 }]]), 2027, '2027-01-10', 200);
  assert.strictEqual(dom.semana.diasRestantes, 1); assert.strictEqual(dom.semana.porDia, 80); // só domingo para os 80 que faltam
  assert.strictEqual(dom.semana.pct, 0.6);
  // semana de 29/03 a 04/04: soma os dois meses na semana, e cada mês só o seu
  const vira = new Map([['2027-03-30', { cardio_min: 40 }], ['2027-04-02', { cardio_min: 50 }]]);
  const v = C.cardio(vira, 2027, '2027-04-02', 200);
  assert.strictEqual(v.semana.feito, 90); assert.strictEqual(v.mes.feito, 50); assert.strictEqual(v.mes.meta, Math.round(200 * 30 / 7));
});
t('comida por refeição: refeição, faixa da IA e o que conta como extra', () => {
  const a = C.limparExtra({ descricao: 'Arroz e feijão (exemplo)', kcal: '650', refeicao: 2, kcalIa: 650, faixaIa: { min: 550, max: 750 } });
  assert.deepStrictEqual(a.extra, { descricao: 'Arroz e feijão (exemplo)', kcal: 650, estimativa: true, fonte: 'ia', refeicao: 2, kcal_min: 550, kcal_max: 750 });
  // mudou o número: a faixa da IA sai e o número passa a ser da pessoa
  const b = C.limparExtra({ descricao: 'Arroz', kcal: '600', refeicao: 2, kcalIa: 650, faixaIa: { min: 550, max: 750 }, estimativa: true });
  assert.strictEqual(b.extra.fonte, 'manual'); assert.strictEqual(b.extra.kcal_min, null); assert.strictEqual(b.extra.refeicao, 2);
  assert.strictEqual(C.limparExtra({ descricao: 'x', kcal: 1, refeicao: 9 }).erro, 'refeicao');
  // extra antigo (sem refeição) continua igual
  assert.deepStrictEqual(C.limparExtra({ descricao: 'Bolo', kcal: 300, estimativa: true }).extra, { descricao: 'Bolo', kcal: 300, estimativa: true, fonte: 'manual' });
  assert.strictEqual(C.limparExtra({ descricao: 'Bolo', kcal: 300, refeicao: '' }).extra.refeicao, null);
  assert.ok(C.ehExtra({ refeicao: null }) && C.ehExtra({}) && !C.ehExtra({ refeicao: 1 }));
  const r = C.resumo({}, [{ data: '2027-01-04', kcal: 300 }, { data: '2027-01-04', kcal: 650, refeicao: 2 }], '2027-01-04', '2027-01-10', '2027-01-10', 4);
  assert.strictEqual(r.extras, 1); assert.strictEqual(r.kcal, 300); assert.strictEqual(r.comidas, 1); assert.strictEqual(r.kcalComida, 950);
  assert.deepStrictEqual([0, 629, 630, 899, 900, 1109, 1110, 1439].map((m) => C.refeicaoDaHora(m, 4)), [1, 1, 2, 2, 3, 3, 4, 4]);
  assert.ok([0, 700, 1439].every((m) => { const v = C.refeicaoDaHora(m, 3); return v >= 1 && v <= 3; }));
});

t('água: períodos, total, meta de 3 L e valor digitado', () => {
  assert.deepStrictEqual([0, 4, 5, 11, 12, 17, 18, 23].map(C.periodoDaHora), ['noite', 'noite', 'manha', 'manha', 'tarde', 'tarde', 'noite', 'noite']);
  const a = C.aguaDe({ agua_manha_ml: 1500, agua_tarde_ml: 1000, agua_noite_ml: 500 });
  assert.strictEqual(a.total, 3000); assert.ok(a.naMeta);
  assert.ok(!C.aguaDe({ agua_manha_ml: 2000, agua_tarde_ml: 500 }).naMeta);
  assert.ok(C.aguaDe({ agua_manha_ml: 3000 }).naMeta); // a meta do dia é o total
  assert.strictEqual(C.aguaDe(undefined).total, 0);
  assert.deepStrictEqual(['300', '1,5', '2', '0.25', '750 ml', '1,5 L', '', 'abc', '20000', '-1'].map(C.lerMl), [300, 1500, 2000, 250, 750, 1500, null, null, null, null]);
});

t('salada, fruta, legumes e a semana boa', () => {
  const sem = (f) => { const m = new Map(); for (let k = 0; k < 7; k++) { const d = C.somaDias('2027-01-04', k); m.set(d, f(k, d)); } return m; };
  const cheio = (k) => ({ salada: true, fruta: true, legumes: k === 2, agua_manha_ml: 1500, agua_tarde_ml: 1000, agua_noite_ml: 500 });
  const boa = C.habitosSemana(sem(cheio), '2027-01-04', '2027-01-10', '2027-01-11');
  assert.ok(boa.boa && boa.legumesOk && boa.encerrada); assert.strictEqual(boa.salada, 7); assert.strictEqual(boa.agua, 7);
  assert.deepStrictEqual(boa.faltou, { salada: 0, fruta: 0, agua: 0, legumes: false });
  // semana sem legumes: não é boa e mostra que faltou
  const sl = C.habitosSemana(sem((k) => Object.assign(cheio(k), { legumes: false })), '2027-01-04', '2027-01-10', '2027-01-11');
  assert.ok(!sl.boa && !sl.legumesOk && sl.faltou.legumes);
  // dois dias sem salada e um sem água
  const fa = C.habitosSemana(sem((k) => Object.assign(cheio(k), { salada: k > 1, agua_noite_ml: k === 6 ? 0 : 500 })), '2027-01-04', '2027-01-10', '2027-01-11');
  assert.strictEqual(fa.faltou.salada, 2); assert.strictEqual(fa.faltou.agua, 1); assert.ok(!fa.boa);
  // semana em andamento (quarta): o que faltou conta só os dias que passaram; legumes 1x já cumpre
  const an = C.habitosSemana(sem((k) => (k < 3 ? cheio(k) : {})), '2027-01-04', '2027-01-10', '2027-01-06');
  assert.ok(!an.encerrada && an.legumesOk && !an.boa); assert.strictEqual(an.passados, 3); assert.strictEqual(an.faltou.salada, 0);
  // hoje (quarta) ainda sem salada não conta como "faltou"; terça sem salada conta. Legumes em andamento: ainda não "faltou"
  const hj = C.habitosSemana(sem((k) => (k < 3 ? Object.assign(cheio(k), { salada: k !== 1 && k !== 2, legumes: false }) : {})), '2027-01-04', '2027-01-10', '2027-01-06');
  assert.strictEqual(hj.faltou.salada, 1); assert.strictEqual(hj.faltou.fruta, 0); assert.ok(!hj.faltou.legumes && !hj.legumesOk);
  // começou a usar na quinta: só conta de quinta a domingo
  const co = C.habitosSemana(sem((k) => (k >= 3 ? cheio(k === 4 ? 2 : k) : {})), '2027-01-04', '2027-01-10', '2027-01-11', '2027-01-07');
  assert.strictEqual(co.dias, 4); assert.ok(co.boa);
  // resumo conta os dias
  const r = C.resumo(sem(cheio), [], '2027-01-04', '2027-01-10', '2027-01-11', 4);
  assert.strictEqual(r.salada, 7); assert.strictEqual(r.fruta, 7); assert.strictEqual(r.legumes, 1); assert.strictEqual(r.agua, 7); assert.strictEqual(r.diasComRegistro, 7);
});

t('Cocô bonito: registro válido e contagem por cor', () => {
  assert.deepStrictEqual(C.limparIntestino({ data: '2027-01-04', hora: '08:05', cor: 'verde' }).registro, { data: '2027-01-04', hora: '08:05', cor: 'verde' });
  assert.strictEqual(C.limparIntestino({ data: '2027-01-04', hora: '08:05:00', cor: 'amarelo' }).registro.hora, '08:05');
  assert.strictEqual(C.limparIntestino({ data: '2027-01-04', hora: '25:00', cor: 'verde' }).erro, 'hora');
  assert.strictEqual(C.limparIntestino({ data: '2027-01-04', hora: '08:00', cor: 'azul' }).erro, 'cor');
  assert.strictEqual(C.limparIntestino({ data: 'ontem', hora: '08:00', cor: 'verde' }).erro, 'data');
  const l = [{ data: '2027-01-04', cor: 'verde' }, { data: '2027-01-04', cor: 'vermelho' }, { data: '2027-01-05', cor: 'verde' }, { data: '2027-01-11', cor: 'amarelo' }];
  assert.deepStrictEqual(C.contarIntestino(l, '2027-01-04', '2027-01-10'), { total: 3, verde: 2, amarelo: 0, vermelho: 1 });
});
t('números do jeito que a pessoa escreve (regra de Postel)', () => {
  const L = (v, c) => C.lerNumero(v, c);
  // inteiros (kcal, minutos, metas): ponto de milhar, unidade, "~" e "cerca de"
  assert.deepStrictEqual(['650', ' 650 ', '650 kcal', '650kcal', '~650', '≈ 650 kcal', 'cerca de 650', '1.200', '1.200 kcal', '12.000', '30 min', '45 minutos', '312,6', '1.200,5'].map((v) => L(v, 0)),
    [650, 650, 650, 650, 650, 650, 650, 1200, 1200, 12000, 30, 45, 313, 1201]);
  // decimais (peso, % de gordura): vírgula ou ponto
  assert.deepStrictEqual(['72,5', '72.5', '72,5 kg', '72.5kg', '18%', '18 %', '18,25', '83', '1.234,56'].map((v) => L(v, 1)),
    [72.5, 72.5, 72.5, 72.5, 18, 18, 18.3, 83, 1234.6]);
  // vazio é null; o que não dá para ler é NaN (vira erro embaixo do campo)
  assert.strictEqual(L('', 0), null); assert.strictEqual(L('   ', 0), null); assert.strictEqual(L(null, 0), null); assert.strictEqual(L('kcal', 0), null);
  ['abc', '-5', '6 5 0x', '1..2', '12,3,4', '1e3'].forEach((v) => assert.ok(Number.isNaN(L(v, 0)), v));
  // nos formulários de verdade
  assert.strictEqual(C.limparExtra({ descricao: 'Pizza', kcal: '1.200 kcal' }).extra.kcal, 1200);
  assert.strictEqual(C.limparExtra({ descricao: 'Pizza', kcal: '~650' }).extra.kcal, 650);
  assert.strictEqual(C.limparAvaliacao({ data: '2027-03-01', peso_kg: '72,5 kg', gordura_pct: '18%' }, '2027-03-10').avaliacao.peso_kg, 72.5);
  assert.strictEqual(C.limparAvaliacao({ data: '2027-03-01', peso_kg: '72,5 kg', gordura_pct: '18%' }, '2027-03-10').avaliacao.gordura_pct, 18);
  // água: a unidade escrita vale
  assert.deepStrictEqual(['1.500 ml', '2 litros', '1,5 litro', '~300', '500ml', '1.5'].map(C.lerMl), [1500, 2000, 1500, 300, 500, 1500]);
});
console.log(`\n${n} grupos de testes passaram`);

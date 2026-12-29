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
console.log(`\n${n} grupos de testes passaram`);

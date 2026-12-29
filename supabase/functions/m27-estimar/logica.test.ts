// node --experimental-strip-types supabase/functions/m27-estimar/logica.test.ts
// Testa o atendimento da estimativa por foto sem rede: o banco e o modelo são de mentira.
import assert from 'node:assert';
import { criarAtendente, criarPedirUso, lerPedido, lerResposta, mensagem, ESQUEMA, type RespostaModelo, type Uso } from './logica.ts';

let n = 0;
const t = async (nome: string, f: () => Promise<void> | void) => { await f(); n++; console.log('ok -', nome); };
const FOTO = Buffer.from('foto de teste, não é uma imagem de verdade').toString('base64');
const respostaOk = (x: Record<string, unknown>, stop = 'end_turn'): RespostaModelo =>
  ({ stop_reason: stop, content: [{ type: 'thinking' }, { type: 'text', text: JSON.stringify(x) }] });
const PIZZA = { e_comida: true, descricao: '2 fatias de pizza de calabresa', kcal: 570, kcal_min: 480, kcal_max: 680,
  proteina_g: 24, carboidratos_g: 60, gorduras_g: 26, confianca: 'media', observacao: 'O óleo da calabresa muda bastante.' };

function montar(op: { uso?: Uso | Error; respostas?: Array<RespostaModelo | Error>; temChave?: boolean } = {}) {
  const chamadas = { uso: [] as string[], modelo: [] as unknown[], registros: [] as string[] };
  const respostas = op.respostas ? [...op.respostas] : [respostaOk(PIZZA)];
  const atender = criarAtendente({
    origens: ['https://www.jessecoelho.com.br'],
    temChave: op.temChave ?? true,
    pedirUso: async (aut) => { chamadas.uso.push(aut); if (op.uso instanceof Error) throw op.uso; return op.uso ?? { ok: true }; },
    estimar: async (p) => { chamadas.modelo.push(p); const r = respostas.shift(); if (!r) throw new Error('sem mais respostas'); if (r instanceof Error) throw r; return r; },
    registrar: (e) => chamadas.registros.push(e),
  });
  return { atender, chamadas };
}
const pedido = (corpo: unknown, h: Record<string, string> = {}) => new Request('https://x.supabase.co/functions/v1/m27-estimar', {
  method: 'POST', headers: { Authorization: 'Bearer token-da-ana', apikey: 'sb_publishable_x', Origin: 'https://www.jessecoelho.com.br', ...h },
  body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
});

await t('pedido: aceita webp/jpeg em base64, recusa o resto', () => {
  assert.deepStrictEqual(lerPedido({ imagem: FOTO, tipo: 'image/webp', descricao: '  pizza ' }), { pedido: { imagem: FOTO, tipo: 'image/webp', descricao: 'pizza' } });
  assert.deepStrictEqual(lerPedido({ imagem: FOTO, tipo: 'image/jpeg' }), { pedido: { imagem: FOTO, tipo: 'image/jpeg', descricao: null } });
  assert.deepStrictEqual(lerPedido({ imagem: FOTO, tipo: 'image/png' }), { erro: 'foto_invalida' });
  assert.deepStrictEqual(lerPedido({ imagem: 'não é base64!', tipo: 'image/webp' }), { erro: 'foto_invalida' });
  assert.deepStrictEqual(lerPedido({ imagem: 'A'.repeat(1_700_000), tipo: 'image/webp' }), { erro: 'foto_invalida' }); // > 1,2 MB
  assert.deepStrictEqual(lerPedido({ imagem: FOTO, tipo: 'image/webp', descricao: 12 }), { erro: 'pedido_invalido' });
  assert.deepStrictEqual(lerPedido(null), { erro: 'pedido_invalido' });
  assert.strictEqual((lerPedido({ imagem: FOTO, tipo: 'image/webp', descricao: 'x'.repeat(300) }) as { pedido: { descricao: string } }).pedido.descricao.length, 120);
});

await t('mensagem: só a foto e o texto da pessoa vão para o modelo', () => {
  const m = mensagem({ imagem: FOTO, tipo: 'image/webp', descricao: 'pizza' });
  assert.strictEqual(m.length, 2);
  assert.deepStrictEqual(m[0], { type: 'image', source: { type: 'base64', media_type: 'image/webp', data: FOTO } });
  assert.ok(m[1].text.includes('"pizza"'));
  assert.ok(!mensagem({ imagem: FOTO, tipo: 'image/jpeg', descricao: null })[1].text.includes('escreveu'));
  assert.deepStrictEqual(ESQUEMA.required.slice().sort(), Object.keys(ESQUEMA.properties).sort()); // todo campo é obrigatório (null quando não der)
});

await t('resposta: lê o JSON só quando terminou normalmente e arruma números fora da faixa', () => {
  const v = lerResposta(respostaOk(PIZZA));
  assert.ok('estimativa' in v);
  assert.deepStrictEqual(v.estimativa, { descricao: '2 fatias de pizza de calabresa', kcal: 570, kcal_min: 480, kcal_max: 680, proteina_g: 24,
    carboidratos_g: 60, gorduras_g: 26, confianca: 'media', observacao: 'O óleo da calabresa muda bastante.', estimativa: true });
  const torta = lerResposta(respostaOk({ ...PIZZA, kcal: 612.4, kcal_min: 700, kcal_max: 20000, proteina_g: null, confianca: 'talvez', observacao: '  ' }));
  assert.ok('estimativa' in torta);
  assert.strictEqual(torta.estimativa.kcal, 612); assert.strictEqual(torta.estimativa.kcal_min, 612); assert.strictEqual(torta.estimativa.kcal_max, 10000);
  assert.strictEqual(torta.estimativa.proteina_g, null); assert.strictEqual(torta.estimativa.confianca, 'baixa'); assert.strictEqual(torta.estimativa.observacao, null);
  assert.deepStrictEqual(lerResposta(respostaOk({ ...PIZZA, e_comida: false })), { erro: 'nao_e_comida' });
  assert.deepStrictEqual(lerResposta({ stop_reason: 'refusal', content: [] }), { erro: 'recusou' });
  assert.deepStrictEqual(lerResposta({ stop_reason: 'schema_enforcement_failed', content: [{ type: 'text', text: '{"kcal": 5' }] }), { erro: 'tentar_de_novo' });
  assert.deepStrictEqual(lerResposta({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{}' }] }), { erro: 'sem_resposta' });
  assert.deepStrictEqual(lerResposta({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'não é JSON' }] }), { erro: 'tentar_de_novo' });
  assert.deepStrictEqual(lerResposta({ stop_reason: 'end_turn', content: [] }), { erro: 'sem_resposta' });
});

await t('atendimento: pedido certo volta a estimativa, com o login conferido antes', async () => {
  const { atender, chamadas } = montar();
  const r = await atender(pedido({ imagem: FOTO, tipo: 'image/webp', descricao: 'pizza' }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers.get('access-control-allow-origin'), 'https://www.jessecoelho.com.br');
  assert.strictEqual(r.headers.get('cache-control'), 'no-store');
  const x = await r.json();
  assert.strictEqual(x.estimativa.kcal, 570); assert.strictEqual(x.estimativa.estimativa, true);
  assert.deepStrictEqual(chamadas.uso, ['Bearer token-da-ana']);
  assert.strictEqual(chamadas.modelo.length, 1);
  assert.deepStrictEqual(chamadas.registros, []); // nada registrado quando dá certo
});

await t('atendimento: sem login, IA desligada e limite do dia não chamam o modelo', async () => {
  for (const [uso, status, cod] of [[{ ok: false, erro: 'ia_desligada' }, 403, 'ia_desligada'], [{ ok: false, erro: 'limite_do_dia' }, 429, 'limite_do_dia'],
    [{ ok: false, erro: 'sem_login' }, 401, 'sem_login']] as Array<[Uso, number, string]>) {
    const { atender, chamadas } = montar({ uso });
    const r = await atender(pedido({ imagem: FOTO, tipo: 'image/webp' }));
    assert.strictEqual(r.status, status); assert.strictEqual((await r.json()).erro, cod);
    assert.strictEqual(chamadas.modelo.length, 0);
  }
  const sem = montar();
  const r = await sem.atender(pedido({ imagem: FOTO, tipo: 'image/webp' }, { Authorization: '' }));
  assert.strictEqual(r.status, 401); assert.strictEqual(sem.chamadas.uso.length, 0); assert.strictEqual(sem.chamadas.modelo.length, 0);
});

await t('atendimento: sem chave configurada responde 503 e não conta uso', async () => {
  const { atender, chamadas } = montar({ temChave: false });
  const r = await atender(pedido({ imagem: FOTO, tipo: 'image/webp' }));
  assert.strictEqual(r.status, 503); assert.strictEqual((await r.json()).erro, 'sem_chave');
  assert.strictEqual(chamadas.uso.length, 0);
});

await t('atendimento: foto inválida, JSON quebrado e método errado', async () => {
  const a = montar();
  assert.strictEqual((await a.atender(pedido({ imagem: FOTO, tipo: 'image/gif' }))).status, 400);
  assert.strictEqual((await a.atender(pedido('{quebrado'))).status, 400);
  assert.strictEqual((await a.atender(new Request('https://x/f', { method: 'GET' }))).status, 405);
  const pre = await a.atender(new Request('https://x/f', { method: 'OPTIONS', headers: { Origin: 'https://site-estranho.example' } }));
  assert.strictEqual(pre.status, 204); assert.strictEqual(pre.headers.get('access-control-allow-origin'), null); // outro site não ganha permissão
  assert.strictEqual(a.chamadas.uso.length, 0);
});

await t('atendimento: formato errado tenta mais uma vez; recusa e erro do modelo viram mensagens claras', async () => {
  const duas = montar({ respostas: [{ stop_reason: 'schema_enforcement_failed', content: [] }, respostaOk(PIZZA)] });
  assert.strictEqual((await duas.atender(pedido({ imagem: FOTO, tipo: 'image/webp' }))).status, 200);
  assert.strictEqual(duas.chamadas.modelo.length, 2);
  const nunca = montar({ respostas: [{ stop_reason: 'schema_enforcement_failed', content: [] }, { stop_reason: 'schema_enforcement_failed', content: [] }] });
  const rn = await nunca.atender(pedido({ imagem: FOTO, tipo: 'image/webp' }));
  assert.strictEqual(rn.status, 502); assert.strictEqual(nunca.chamadas.modelo.length, 2);
  const recusa = montar({ respostas: [{ stop_reason: 'refusal', content: [] }] });
  const rr = await recusa.atender(pedido({ imagem: FOTO, tipo: 'image/webp' }));
  assert.strictEqual(rr.status, 422); assert.strictEqual((await rr.json()).erro, 'recusou'); assert.strictEqual(recusa.chamadas.modelo.length, 1);
  const naoComida = montar({ respostas: [respostaOk({ ...PIZZA, e_comida: false })] });
  assert.strictEqual((await (await naoComida.atender(pedido({ imagem: FOTO, tipo: 'image/jpeg' }))).json()).erro, 'nao_e_comida');
  const caiu = montar({ respostas: [Object.assign(new Error('fora do ar'), { status: 529 })] });
  const rc = await caiu.atender(pedido({ imagem: FOTO, tipo: 'image/webp' }));
  assert.strictEqual(rc.status, 502); assert.deepStrictEqual(caiu.chamadas.registros, ['modelo: 529']); // o registro não leva a foto nem o texto
  const banco = montar({ uso: new Error('banco fora') });
  assert.strictEqual((await banco.atender(pedido({ imagem: FOTO, tipo: 'image/webp' }))).status, 502);
});

await t('banco: o pedido de uso leva o login de quem pediu e lê a resposta de m27_ia_pedir', async () => {
  const vistos: Array<{ url: string; h: Record<string, string> }> = [];
  const falso = (status: number, corpo: unknown) => (async (url: string, op: { headers: Record<string, string> }) => {
    vistos.push({ url, h: op.headers });
    return new Response(JSON.stringify(corpo), { status });
  }) as unknown as typeof fetch;
  const url = 'https://x.supabase.co/rest/v1/rpc/m27_ia_pedir';
  assert.deepStrictEqual(await criarPedirUso(url, 'chave-publica', falso(200, { ok: true, usos: 1, limite: 5 }))('Bearer t', ''), { ok: true });
  assert.deepStrictEqual(vistos[0], { url, h: { apikey: 'chave-publica', Authorization: 'Bearer t', 'Content-Type': 'application/json' } });
  assert.deepStrictEqual(await criarPedirUso(url, 'k', falso(200, { ok: false, erro: 'limite_do_dia', limite: 5 }))('Bearer t', 'a'), { ok: false, erro: 'limite_do_dia' });
  assert.deepStrictEqual(await criarPedirUso(url, 'k', falso(200, { ok: false, erro: 'ia_desligada' }))('Bearer t', 'a'), { ok: false, erro: 'ia_desligada' });
  assert.deepStrictEqual(await criarPedirUso(url, 'k', falso(401, { message: 'JWT expired' }))('Bearer t', 'a'), { ok: false, erro: 'sem_login' });
  assert.deepStrictEqual(await criarPedirUso(url, 'k', falso(500, {}))('Bearer t', 'a'), { ok: false, erro: 'banco' });
  assert.deepStrictEqual(await criarPedirUso(url, 'k', falso(200, { coisa: 1 }))('Bearer t', 'a'), { ok: false, erro: 'banco' });
});

console.log(`\n${n} grupos de testes passaram`);

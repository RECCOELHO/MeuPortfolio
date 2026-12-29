// Meu 2027 — estimativa de calorias pela foto de um extra: tudo o que não depende de rede.
// O index.ts liga isto à Anthropic e ao banco; os testes (logica.test.ts) rodam no Node sem rede.
//
// O caminho de um pedido:
//   1. o app manda { imagem (base64), tipo, descricao } com o login da pessoa (Authorization: Bearer ...);
//   2. pedirUso() chama m27_ia_pedir no banco com esse mesmo login: confere que a pessoa ligou a IA e
//      conta mais um uso de hoje (até 5). Sem login válido, o banco recusa;
//   3. estimar() manda só a foto e o texto para o modelo (sem nome, e-mail nem id da pessoa);
//   4. a resposta é conferida aqui e volta como { estimativa: { kcal, kcal_min, kcal_max, ..., estimativa: true } }.
// Nada é guardado: nem a foto, nem o texto, nem a resposta.

export const LIMITE_BYTES = 1_200_000; // o app manda a foto reduzida (até 768 px, ~100 KB)
export const TIPOS = ['image/webp', 'image/jpeg'];

export type Pedido = { imagem: string; tipo: string; descricao: string | null };
export type Estimativa = {
  descricao: string; kcal: number; kcal_min: number; kcal_max: number;
  proteina_g: number | null; carboidratos_g: number | null; gorduras_g: number | null;
  confianca: 'baixa' | 'media' | 'alta'; observacao: string | null; estimativa: true;
};
// o pedaço da resposta da API que é lido aqui
export type RespostaModelo = { stop_reason: string | null; content: Array<{ type: string; text?: string }> };
export type Uso = { ok: true } | { ok: false; erro: 'sem_login' | 'ia_desligada' | 'limite_do_dia' | 'banco' };

export function lerPedido(corpo: unknown): { erro: string } | { pedido: Pedido } {
  if (!corpo || typeof corpo !== 'object') return { erro: 'pedido_invalido' };
  const c = corpo as Record<string, unknown>;
  const tipo = typeof c.tipo === 'string' ? c.tipo : '';
  const imagem = typeof c.imagem === 'string' ? c.imagem.replace(/\s+/g, '') : '';
  if (!TIPOS.includes(tipo)) return { erro: 'foto_invalida' };
  if (!imagem || imagem.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(imagem)) return { erro: 'foto_invalida' };
  if ((imagem.length * 3) / 4 > LIMITE_BYTES) return { erro: 'foto_invalida' };
  let descricao: string | null = null;
  if (c.descricao !== undefined && c.descricao !== null) {
    if (typeof c.descricao !== 'string') return { erro: 'pedido_invalido' };
    descricao = c.descricao.trim().slice(0, 120) || null;
  }
  return { pedido: { imagem, tipo, descricao } };
}

// o formato que o modelo tem de seguir (saída estruturada). Valores ausentes são null, não omitidos.
const inteiroOuNulo = { anyOf: [{ type: 'integer' }, { type: 'null' }] };
export const ESQUEMA = {
  type: 'object',
  properties: {
    e_comida: { type: 'boolean' },
    descricao: { type: 'string' },
    kcal: { type: 'integer' },
    kcal_min: { type: 'integer' },
    kcal_max: { type: 'integer' },
    proteina_g: inteiroOuNulo,
    carboidratos_g: inteiroOuNulo,
    gorduras_g: inteiroOuNulo,
    confianca: { type: 'string', enum: ['baixa', 'media', 'alta'] },
    observacao: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  },
  required: ['e_comida', 'descricao', 'kcal', 'kcal_min', 'kcal_max', 'proteina_g', 'carboidratos_g', 'gorduras_g', 'confianca', 'observacao'],
  additionalProperties: false,
};

export const INSTRUCOES = `Você estima as calorias de uma comida ou bebida a partir de uma foto, para um app pessoal em que a pessoa anota o que comeu fora da dieta. Ela vai ver o seu número como estimativa e corrigir se quiser.

Responda em português do Brasil, no formato pedido:
- e_comida: false se a foto não mostra comida nem bebida; nesse caso use 0 nas calorias, null nos macros e confiança "baixa".
- descricao: o que aparece, em poucas palavras (até 60 caracteres), com a porção estimada, como "2 fatias de pizza de calabresa".
- kcal: as calorias totais da porção que aparece na foto; kcal_min e kcal_max: uma faixa realista em volta dela.
- proteina_g, carboidratos_g, gorduras_g: gramas aproximados da porção, ou null se não der para estimar.
- confianca: "alta" quando a comida e a porção estão claras; "baixa" quando a porção, o preparo ou a própria comida são incertos.
- observacao: uma frase curta sobre o que mais pesa na incerteza (molho, óleo, tamanho do prato), ou null.

Se a pessoa escreveu o que é, use o texto dela para identificar a comida, mas estime a porção pela foto. Não dê conselhos de saúde, não julgue a escolha e não prometa resultado.`;

// o conteúdo da mensagem: a foto e, se houver, o texto que a pessoa escreveu
export function mensagem(p: Pedido) {
  return [
    { type: 'image' as const, source: { type: 'base64' as const, media_type: p.tipo as 'image/webp' | 'image/jpeg', data: p.imagem } },
    { type: 'text' as const, text: p.descricao ? `A pessoa escreveu: "${p.descricao}". Estime as calorias da foto.` : 'Estime as calorias da foto.' },
  ];
}

const inteiro = (v: unknown, de: number, ate: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(ate, Math.max(de, Math.round(v))) : null;

// confere a resposta do modelo. Só lê o JSON quando ele terminou normalmente (end_turn).
export function lerResposta(r: RespostaModelo): { erro: 'recusou' | 'tentar_de_novo' | 'sem_resposta' | 'nao_e_comida' } | { estimativa: Estimativa } {
  if (r.stop_reason === 'refusal') return { erro: 'recusou' };
  if (r.stop_reason === 'schema_enforcement_failed') return { erro: 'tentar_de_novo' };
  if (r.stop_reason !== 'end_turn') return { erro: 'sem_resposta' };
  const textos = (r.content || []).filter((b) => b.type === 'text' && typeof b.text === 'string');
  if (!textos.length) return { erro: 'sem_resposta' };
  let x: Record<string, unknown>;
  try { x = JSON.parse(textos[textos.length - 1].text as string); } catch { return { erro: 'tentar_de_novo' }; }
  if (!x || typeof x !== 'object') return { erro: 'tentar_de_novo' };
  if (x.e_comida === false) return { erro: 'nao_e_comida' };
  const kcal = inteiro(x.kcal, 0, 10000);
  if (kcal === null || typeof x.descricao !== 'string') return { erro: 'tentar_de_novo' };
  let min = inteiro(x.kcal_min, 0, 10000) ?? kcal, max = inteiro(x.kcal_max, 0, 10000) ?? kcal;
  if (min > kcal) min = kcal;
  if (max < kcal) max = kcal;
  const conf = x.confianca === 'alta' || x.confianca === 'media' || x.confianca === 'baixa' ? x.confianca : 'baixa';
  return {
    estimativa: {
      descricao: x.descricao.trim().slice(0, 120) || 'Comida da foto',
      kcal, kcal_min: min, kcal_max: max,
      proteina_g: inteiro(x.proteina_g, 0, 1000), carboidratos_g: inteiro(x.carboidratos_g, 0, 2000), gorduras_g: inteiro(x.gorduras_g, 0, 1000),
      confianca: conf, observacao: typeof x.observacao === 'string' && x.observacao.trim() ? x.observacao.trim().slice(0, 200) : null,
      estimativa: true,
    },
  };
}

// a chamada ao banco: m27_ia_pedir com o login de quem pediu (o banco confere o token e conta o uso de hoje)
export function criarPedirUso(urlRpc: string, chavePublica: string, buscar: typeof fetch = fetch) {
  return async (autorizacao: string, apikey: string): Promise<Uso> => {
    const r = await buscar(urlRpc, {
      method: 'POST',
      headers: { apikey: apikey || chavePublica, Authorization: autorizacao, 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (r.status === 401 || r.status === 403) return { ok: false, erro: 'sem_login' };
    if (!r.ok) return { ok: false, erro: 'banco' };
    const x = await r.json().catch(() => null);
    if (x && x.ok === true) return { ok: true };
    return { ok: false, erro: x && (x.erro === 'ia_desligada' || x.erro === 'limite_do_dia') ? x.erro : 'banco' };
  };
}

// o atendimento HTTP inteiro, com o que tem rede (banco e modelo) vindo de fora
export type Dependencias = {
  origens: string[];                                   // sites que podem chamar (CORS)
  temChave: boolean;                                   // a chave da Anthropic foi configurada?
  pedirUso: (autorizacao: string, apikey: string) => Promise<Uso>;
  estimar: (p: Pedido) => Promise<RespostaModelo>;
  registrar?: (evento: string) => void;                // só o tipo do problema, nunca a foto nem o texto
};
const STATUS: Record<string, number> = {
  pedido_invalido: 400, foto_invalida: 400, sem_login: 401, ia_desligada: 403, limite_do_dia: 429,
  nao_e_comida: 422, recusou: 422, sem_chave: 503, banco: 502, falhou: 502, metodo: 405,
};

export function criarAtendente(dep: Dependencias) {
  return async (req: Request): Promise<Response> => {
    const origem = req.headers.get('origin') || '';
    const cors: Record<string, string> = {
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Vary': 'Origin',
    };
    if (dep.origens.includes(origem)) cors['Access-Control-Allow-Origin'] = origem;
    const json = (corpo: unknown, status = 200) =>
      new Response(JSON.stringify(corpo), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    const erro = (cod: string) => json({ erro: cod }, STATUS[cod] || 500);

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return erro('metodo');
    if (!dep.temChave) return erro('sem_chave');
    const autorizacao = req.headers.get('authorization') || '';
    if (!/^Bearer\s+\S+$/i.test(autorizacao)) return erro('sem_login');

    let corpo: unknown;
    try {
      const txt = await req.text();
      if (txt.length > LIMITE_BYTES * 1.4 + 2000) return erro('foto_invalida');
      corpo = JSON.parse(txt);
    } catch { return erro('pedido_invalido'); }
    const lido = lerPedido(corpo);
    if ('erro' in lido) return erro(lido.erro);

    let uso: Uso;
    try { uso = await dep.pedirUso(autorizacao, req.headers.get('apikey') || ''); } catch { dep.registrar?.('banco'); return erro('banco'); }
    if (!uso.ok) return erro(uso.erro);

    // uma segunda tentativa só quando a saída não bateu com o formato (o pedido é válido)
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      let r: RespostaModelo;
      try { r = await dep.estimar(lido.pedido); } catch (e) { dep.registrar?.('modelo: ' + ((e as { status?: number }).status ?? 'sem status')); return erro('falhou'); }
      const v = lerResposta(r);
      if ('estimativa' in v) return json({ estimativa: v.estimativa });
      if (v.erro === 'tentar_de_novo' && tentativa === 0) continue;
      dep.registrar?.('resposta: ' + v.erro);
      return erro(v.erro === 'tentar_de_novo' || v.erro === 'sem_resposta' ? 'falhou' : v.erro);
    }
    return erro('falhou');
  };
}

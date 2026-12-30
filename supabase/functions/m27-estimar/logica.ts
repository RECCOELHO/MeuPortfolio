// Meu 2027 — estimativa de calorias pela foto de um extra: tudo o que não depende de rede.
// O index.ts liga isto ao Gemini (plano gratuito, API generateContent) e ao banco; os testes (logica.test.ts) rodam
// no Node sem rede.
//
// O caminho de um pedido:
//   1. o app manda { imagem (base64), tipo, descricao } com o login da pessoa (Authorization: Bearer ...);
//   2. pedirUso() chama m27_ia_pedir no banco com esse mesmo login: confere que a pessoa ligou a IA e
//      conta mais um uso de hoje (até 5). Sem login válido, o banco recusa;
//   3. estimar() manda só a foto e o texto para o modelo (sem nome, e-mail nem id da pessoa);
//   4. a resposta é conferida aqui e volta como { estimativa: { kcal, kcal_min, kcal_max, ..., estimativa: true } }.
// Se a cota gratuita acabar (429), o Gemini falhar ou não houver chave, volta um código de erro e o app pede as
// calorias à mão. Nada é guardado: nem a foto, nem o texto, nem a resposta.

export const LIMITE_BYTES = 1_200_000; // o app manda a foto reduzida (até 768 px, ~100 KB)
export const TIPOS = ['image/webp', 'image/jpeg'];

export type Pedido = { imagem: string; tipo: string; descricao: string | null };
export type Estimativa = {
  descricao: string; kcal: number; kcal_min: number; kcal_max: number;
  proteina_g: number | null; carboidratos_g: number | null; gorduras_g: number | null;
  confianca: 'baixa' | 'media' | 'alta'; observacao: string | null; estimativa: true;
};
// o pedaço da resposta do Gemini (generateContent) que é lido aqui
export type RespostaModelo = {
  candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  promptFeedback?: { blockReason?: string };
};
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

// o formato que o modelo tem de seguir (saída estruturada, no formato de esquema do Gemini). Valores ausentes são null.
const inteiroOuNulo = { type: 'INTEGER', nullable: true };
const CAMPOS = ['e_comida', 'descricao', 'kcal', 'kcal_min', 'kcal_max', 'proteina_g', 'carboidratos_g', 'gorduras_g', 'confianca', 'observacao'];
export const ESQUEMA = {
  type: 'OBJECT',
  properties: {
    e_comida: { type: 'BOOLEAN' },
    descricao: { type: 'STRING' },
    kcal: { type: 'INTEGER' },
    kcal_min: { type: 'INTEGER' },
    kcal_max: { type: 'INTEGER' },
    proteina_g: inteiroOuNulo,
    carboidratos_g: inteiroOuNulo,
    gorduras_g: inteiroOuNulo,
    confianca: { type: 'STRING', enum: ['baixa', 'media', 'alta'] },
    observacao: { type: 'STRING', nullable: true },
  },
  required: CAMPOS,
  propertyOrdering: CAMPOS,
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

// o conteúdo da mensagem: a foto e, se houver, o texto que a pessoa escreveu (nada mais: nem nome, nem e-mail, nem id)
export function mensagem(p: Pedido) {
  return [
    { inlineData: { mimeType: p.tipo, data: p.imagem } },
    { text: p.descricao ? `A pessoa escreveu: "${p.descricao}". Estime as calorias da foto.` : 'Estime as calorias da foto.' },
  ];
}

// o corpo inteiro do pedido ao Gemini (POST .../models/{modelo}:generateContent)
export function corpoGemini(p: Pedido) {
  return {
    systemInstruction: { parts: [{ text: INSTRUCOES }] },
    contents: [{ role: 'user', parts: mensagem(p) }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: ESQUEMA, maxOutputTokens: 8192 },
  };
}

// a chamada ao Gemini. A chave vai só no cabeçalho x-goog-api-key (nunca na URL, nunca nos registros).
// Resposta diferente de 2xx vira um erro com o status (429 = cota gratuita acabou).
export const URL_GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/';
export function criarEstimar(chave: string, modelo: string, buscar: typeof fetch = fetch, prazoMs = 40_000) {
  return async (p: Pedido): Promise<RespostaModelo> => {
    const r = await buscar(`${URL_GEMINI}${encodeURIComponent(modelo)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': chave, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpoGemini(p)),
      signal: AbortSignal.timeout(prazoMs),
    });
    if (!r.ok) { await r.body?.cancel().catch(() => {}); throw Object.assign(new Error('gemini ' + r.status), { status: r.status }); }
    return await r.json() as RespostaModelo;
  };
}

const inteiro = (v: unknown, de: number, ate: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(ate, Math.max(de, Math.round(v))) : null;

// por que o Gemini parou: estes motivos são bloqueio de conteúdo (a pessoa preenche à mão)
const BLOQUEIOS = ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT'];

// confere a resposta do modelo. Só lê o JSON quando ele terminou normalmente (finishReason STOP).
export function lerResposta(r: RespostaModelo): { erro: 'recusou' | 'tentar_de_novo' | 'sem_resposta' | 'nao_e_comida' } | { estimativa: Estimativa } {
  if (!r || typeof r !== 'object') return { erro: 'sem_resposta' };
  if (r.promptFeedback?.blockReason) return { erro: 'recusou' }; // pedido bloqueado: vem sem candidates
  const c = Array.isArray(r.candidates) ? r.candidates[0] : undefined;
  if (!c) return { erro: 'sem_resposta' };
  if (c.finishReason && BLOQUEIOS.includes(c.finishReason)) return { erro: 'recusou' };
  if (c.finishReason === 'MALFORMED_RESPONSE') return { erro: 'tentar_de_novo' };
  if (c.finishReason !== 'STOP') return { erro: 'sem_resposta' }; // MAX_TOKENS e os outros
  const texto = (c.content?.parts || []).filter((b) => typeof b.text === 'string' && !b.thought).map((b) => b.text).join('');
  if (!texto.trim()) return { erro: 'sem_resposta' };
  let x: Record<string, unknown>;
  try { x = JSON.parse(texto); } catch { return { erro: 'tentar_de_novo' }; }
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
  temChave: boolean | (() => boolean);                 // a chave do Gemini foi configurada? (função: lida a cada pedido)
  pedirUso: (autorizacao: string, apikey: string) => Promise<Uso>;
  estimar: (p: Pedido) => Promise<RespostaModelo>;
  registrar?: (evento: string) => void;                // só o tipo do problema, nunca a foto nem o texto
};
const STATUS: Record<string, number> = {
  pedido_invalido: 400, foto_invalida: 400, sem_login: 401, ia_desligada: 403, limite_do_dia: 429,
  nao_e_comida: 422, recusou: 422, sem_chave: 503, cota_gratuita: 503, banco: 502, falhou: 502, metodo: 405,
};

export function criarAtendente(dep: Dependencias) {
  return async (req: Request): Promise<Response> => {
    const origem = req.headers.get('origin') || '';
    const cors: Record<string, string> = {
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Vary': 'Origin',
    };
    if (dep.origens.includes(origem)) cors['Access-Control-Allow-Origin'] = origem;
    const json = (corpo: unknown, status = 200) =>
      new Response(JSON.stringify(corpo), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    const erro = (cod: string) => json({ erro: cod }, STATUS[cod] || 500);

    const temChave = typeof dep.temChave === 'function' ? dep.temChave() : dep.temChave;
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    // GET: só diz se a estimativa está pronta (a chave existe). Não precisa de login, não conta uso e não chama o
    // Gemini; o app usa isso para avisar antes de a pessoa escolher a foto.
    if (req.method === 'GET') return json({ pronta: temChave });
    if (req.method !== 'POST') return erro('metodo');
    if (!temChave) return erro('sem_chave');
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
      try { r = await dep.estimar(lido.pedido); } catch (e) {
        const status = (e as { status?: number }).status;
        dep.registrar?.('modelo: ' + (status ?? (e as Error)?.name ?? 'sem status'));
        return erro(status === 429 ? 'cota_gratuita' : 'falhou'); // 429: a cota gratuita do Gemini acabou por agora
      }
      const v = lerResposta(r);
      if ('estimativa' in v) return json({ estimativa: v.estimativa });
      if (v.erro === 'tentar_de_novo' && tentativa === 0) continue;
      dep.registrar?.('resposta: ' + v.erro);
      return erro(v.erro === 'tentar_de_novo' || v.erro === 'sem_resposta' ? 'falhou' : v.erro);
    }
    return erro('falhou');
  };
}

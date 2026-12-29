// Meu 2027 — estimativa de calorias pela foto de um extra (opcional; a pessoa liga em Ajustes).
//
//   POST /functions/v1/m27-estimar   { imagem: base64, tipo: 'image/webp' | 'image/jpeg', descricao?: string }
//   → 200 { estimativa: { descricao, kcal, kcal_min, kcal_max, proteina_g, carboidratos_g, gorduras_g, confianca, observacao, estimativa: true } }
//   → 401 sem_login · 403 ia_desligada · 429 limite_do_dia · 422 nao_e_comida | recusou · 503 sem_chave · 502 falhou
//
// AINDA NÃO PUBLICADA. Para funcionar precisa (decisão e custo do dono do site):
//   1. supabase/meu2027.sql rodado (a função m27_ia_pedir, que confere "IA ligada" e o limite de 5 por dia);
//   2. uma chave da API da Anthropic em Edge Functions → Secrets, com o nome ANTHROPIC_API_KEY (crédito pré-pago);
//   3. esta função publicada (supabase functions deploy m27-estimar). "Verify JWT" pode ficar desligado:
//      quem confere o login é o banco, na chamada a m27_ia_pedir, com o token de quem pediu.
// Opcional: M27_IA_MODELO troca o modelo (o padrão está em MODELO, logo abaixo).
//
// O que sai daqui para a Anthropic: só a foto (já reduzida e sem localização pelo app) e o texto que a pessoa
// escreveu. Nome, e-mail e id não vão. A função não guarda nada; os registros só dizem o tipo do problema.
import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { criarAtendente, criarPedirUso, ESQUEMA, INSTRUCOES, mensagem, type Pedido } from './logica.ts';

const CHAVE = (Deno.env.get('ANTHROPIC_API_KEY') ?? '').trim();
const MODELO = (Deno.env.get('M27_IA_MODELO') ?? '').trim() || 'claude-opus-5-6';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const CHAVE_PUBLICA = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const cliente = CHAVE ? new Anthropic({ apiKey: CHAVE, maxRetries: 1, timeout: 40_000 }) : null;

async function estimar(p: Pedido) {
  return await cliente!.beta.messages.create({
    model: MODELO,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default', // se o modelo recusar por política, a própria API tenta o modelo indicado para o caso
    system: INSTRUCOES,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: ESQUEMA } },
    messages: [{ role: 'user', content: mensagem(p) }],
  });
}

Deno.serve(criarAtendente({
  origens: ['https://www.jessecoelho.com.br', 'https://jessecoelho.com.br'],
  temChave: !!cliente,
  pedirUso: criarPedirUso(`${SUPABASE_URL}/rest/v1/rpc/m27_ia_pedir`, CHAVE_PUBLICA),
  estimar,
  registrar: (evento) => console.warn('m27-estimar:', evento),
}));

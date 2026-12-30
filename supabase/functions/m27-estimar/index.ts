// Meu 2027 — estimativa de calorias pela foto de um extra (opcional; a pessoa liga em Ajustes).
//
//   POST /functions/v1/m27-estimar   { imagem: base64, tipo: 'image/webp' | 'image/jpeg', descricao?: string }
//   → 200 { estimativa: { descricao, kcal, kcal_min, kcal_max, proteina_g, carboidratos_g, gorduras_g, confianca, observacao, estimativa: true } }
//   → 401 sem_login · 403 ia_desligada · 429 limite_do_dia · 422 nao_e_comida | recusou
//   → 503 sem_chave | cota_gratuita · 502 falhou        (em todos os erros o app pede as calorias à mão)
//   GET /functions/v1/m27-estimar → 200 { pronta: true | false }   (só diz se a chave existe; sem login, sem contar uso)
//
// Usa o Gemini, do Google, no plano GRATUITO (sem cartão, sem faturamento). Para funcionar precisa:
//   1. supabase/meu2027.sql rodado (a função m27_ia_pedir, que confere "IA ligada" e o limite de 5 por dia);
//   2. uma chave do Gemini criada no Google AI Studio num projeto só do Meu 2027 e SEM faturamento ligado
//      (projeto com faturamento sai do plano gratuito), salva em Edge Functions → Secrets como M27_GEMINI_API_KEY;
//   3. esta função publicada com "Verify JWT" desligado: quem confere o login é o banco, na chamada a
//      m27_ia_pedir, com o token de quem pediu.
// Sem a chave a função responde sem_chave e o app segue com as calorias à mão.
// Opcional: M27_IA_MODELO troca o modelo (só nomes gemini-...; o padrão está em MODELO_PADRAO, logo abaixo).
//
// No plano gratuito o Google pode usar o que é enviado e a resposta para melhorar os produtos dele; o app avisa
// isso ao ligar e antes de cada envio. O que sai daqui: só a foto (já reduzida e sem localização pelo app) e o
// texto que a pessoa escreveu. Nome, e-mail e id não vão. A função não guarda nada; os registros só dizem o tipo
// do problema (nunca a foto, o texto ou a chave).
import { criarAtendente, criarEstimar, criarPedirUso } from './logica.ts';

const MODELO_PADRAO = 'gemini-3.8-flash';
// a chave é lida a cada pedido: colada nos segredos, vale sem publicar a função de novo
const chave = () => (Deno.env.get('M27_GEMINI_API_KEY') ?? '').trim();
const escolhido = (Deno.env.get('M27_IA_MODELO') ?? '').trim();
const MODELO = /^gemini-[a-z0-9.-]+$/.test(escolhido) ? escolhido : MODELO_PADRAO;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const CHAVE_PUBLICA = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

Deno.serve(criarAtendente({
  origens: ['https://www.jessecoelho.com.br', 'https://jessecoelho.com.br'],
  temChave: () => chave() !== '',
  pedirUso: criarPedirUso(`${SUPABASE_URL}/rest/v1/rpc/m27_ia_pedir`, CHAVE_PUBLICA),
  estimar: (p) => criarEstimar(chave(), MODELO)(p),
  registrar: (evento) => console.warn('m27-estimar:', evento),
}));

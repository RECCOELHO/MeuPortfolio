# Meu 2027: estado, como colocar no ar e decisões pendentes

Treino, cardio e dieta de 2027, numa página do portfólio. HTML, CSS e JavaScript puros (sem framework e sem
`package.json`, para não mudar como a Vercel publica o site). Nada disto está publicado e nenhum SQL foi rodado
em produção: tudo abaixo que depende de produção espera o ok do Carlos.

## Estado anterior encontrado (29/12/2026)

- **Ramo `meu2027`**: um commit (`a6c9ca5`, 28/12, "painel de treino, cardio e dieta com login Google"), já no
  GitHub, sem PR aberto. `main` não recebeu commits desde então (`d8af72b`).
- **Prévia da Vercel do ramo**: no ar (HTTP 200) em
  https://meu-portfolio-git-meu2027-reccoelhos-projects.vercel.app/meu2027/. O login Google não funciona lá:
  o endereço da prévia não está autorizado no Google e o banco ainda não tem as tabelas.
- **Produção**: https://www.jessecoelho.com.br/meu2027/ responde 404 (não publicado).
- **Banco**: nenhuma tabela `m27_*` no projeto Supabase (conferido só com leitura): o `supabase/meu2027.sql` não
  foi rodado.
- **O que já existia no ramo**: as seis telas (Hoje, Metas, Resumo, Corpo, Histórico, Ajustes), login Google,
  regras de acesso por pessoa (RLS), pasta de fotos privada, funcionamento sem internet, política de privacidade,
  testes dos cálculos (9 grupos) e um teste de ponta a ponta local (33 verificações).
- **O que faltava para o MVP**: a IA aparecia como "ainda não disponível"; resumo semanal/mensal/anual, meta de
  cardio proporcional ao período, validação de extras e de avaliações e massa magra anotada estavam dentro de
  `app.js` sem teste; e não havia como olhar as telas na prévia.

## Decisão da página (a confirmar)

- **Endereço**: `https://www.jessecoelho.com.br/meu2027/`, uma pasta do próprio portfólio, no mesmo projeto da
  Vercel. Foi o caminho proposto no plano de 28/12; não houve objeção nem outra escolha depois. **Carlos confirma
  antes do merge.**
- **Dados**: o mesmo projeto Supabase da Fazendinha (escolha de 28/12: "Mesmo projeto da fazenda").

## O que o PR acrescenta

- **Cálculos testados** (`meu2027/calc.js`): períodos (semana de segunda a domingo, mês, ano), meta de cardio
  proporcional ao período, validação de extras (vírgula, arredondamento, 0 a 10.000 kcal, origem "ia" só quando o
  número é o que a IA deu), soma de kcal por período, validação de avaliação (faixas, massa magra calculada quando
  vazia, massa magra anotada tem prioridade). As telas agora usam essas funções.
- **IA opcional** (desligada por padrão): estimativa de calorias pela foto de um extra.
  - Só aparece depois que a pessoa liga em Ajustes, com uma confirmação que diz para onde a foto vai.
  - Antes de enviar, mostra a foto reduzida (até 768 px, sem localização) e o texto que vão. Nome e e-mail não vão.
  - O número entra no campo de calorias marcado como estimativa ("estimativa da IA"); a pessoa muda antes ou
    depois de salvar. Mudou o número, a origem passa a "manual".
  - Até 5 estimativas por pessoa por dia, contadas no banco (`m27_ia_pedir`), que também confere se a IA está
    ligada. Fotos do corpo nunca vão.
  - Servidor: `supabase/functions/m27-estimar/` (lógica pura em `logica.ts`, testada sem rede, inclusive a
    chamada HTTP; `index.ts` liga ao **Gemini, do Google, no plano gratuito**, modelo padrão `gemini-3.8-flash`).
    Sem SDK e sem dependência: um `fetch` para a API `generateContent`, com a chave só no cabeçalho.
  - Quando não dá para estimar (cota gratuita acabou, erro do Gemini, foto bloqueada, sem chave ou IA desligada),
    a tela diz o motivo e o campo de calorias fica livre para preencher à mão. Nada trava.
- **Banco** (`supabase/meu2027.sql`, ainda não rodado): coluna `fonte` em `m27_extras` (`manual` ou `ia`, e
  número da IA é sempre estimativa), `ia_ligada_em` em `m27_perfil`, tabela `m27_ia_uso` fechada para todos
  (só a função mexe) e a função `m27_ia_pedir`. Quem já tivesse rodado a versão anterior ganha só as colunas
  novas (`add column if not exists`).
- **Demonstração para a prévia** (`meu2027/demo.js`): fora de `jessecoelho.com.br` aparece "Ver a demonstração,
  sem login". Abre o app com seis semanas de dados de exemplo guardados só no aparelho (localStorage e
  IndexedDB), com uma faixa avisando. Não chama banco, login, fotos nem IA (a estimativa devolve um exemplo fixo
  e diz isso). Sair apaga tudo. No domínio de verdade ela não existe, nem forçando.
- **Privacidade** (`meu2027/privacidade.html`): seção da IA reescrita para o Gemini (o que vai, para onde, o aviso
  do plano gratuito, o que fica guardado, o contador do dia, o que acontece quando não dá).
- **Aviso do plano gratuito**: no plano gratuito do Gemini o Google pode usar o que é enviado e a resposta para
  melhorar os produtos dele, e pessoas podem revisar. O app diz isso na confirmação de ligar, na tela de enviar
  (junto da prévia da foto e do texto) e em Ajustes, e pede para enviar só fotos de comida.

## Como colocar no ar (só com o ok do Carlos, nesta ordem)

1. **SQL**: no Supabase, SQL Editor do projeto da Fazendinha, colar e rodar `supabase/meu2027.sql` inteiro (Run).
   Pode rodar de novo sem estragar nada. A última linha deve mostrar
   `meu2027 ok | 7 | 3 | f | 0` (7 tabelas com RLS, 3 regras das fotos, pasta não pública, 0 permissões diretas
   na contagem da IA).
2. **Login Google no Supabase**: Authentication → Sign In / Providers → Google: incluir o Client ID
   `399889578261-33gg9c2uq7d40v6nba2qf1g3b87qfugj.apps.googleusercontent.com` na lista de Client IDs autorizados
   (é o mesmo da Fazendinha; é público).
3. **Google Cloud**: conferir que a tela de consentimento OAuth está "Em produção" (em "Teste", só as contas de
   teste entram) e que `https://www.jessecoelho.com.br` está nas origens JavaScript autorizadas desse cliente.
4. **Publicar**: merge do PR em `main`; a Vercel publica sozinha.
5. **IA (opcional, gratuita)**: ver abaixo. Sem a chave o app funciona inteiro; quem ligar a IA recebe
   "a estimativa ainda não foi ativada" e preenche as calorias à mão.

## Decisões pendentes

- **Endereço `/meu2027/`**: confirmar (acima).
- **SQL em produção**: rodar `supabase/meu2027.sql` (passo 1). Nada foi rodado.
- **Deploy**: merge do PR (passo 4). Nada foi publicado.
- **IA (Gemini gratuito)**: a função `m27-estimar` lê a chave do segredo `M27_GEMINI_API_KEY`. Sem ele, responde
  `sem_chave` e o app segue à mão. Quem cria e cola a chave é o Carlos (nunca no chat, nunca no repositório):
  1. Google AI Studio → API Keys → criar a chave num **projeto novo, só do Meu 2027**, e **sem faturamento**
     (as cotas são por projeto, e um projeto com faturamento sai do plano gratuito). Se a tela pedir cartão ou
     faturamento, parar: não é preciso para o plano gratuito.
  2. Supabase → Edge Functions → Secrets → nome `M27_GEMINI_API_KEY`, valor = a chave → Save.
  3. Não precisa publicar de novo: a função lê o segredo a cada início.
  - Modelo: `gemini-3.8-flash` (estável, aceita imagem e saída em JSON). Dá para trocar pela variável
    `M27_IA_MODELO` (só nomes `gemini-...`), por exemplo `gemini-3.5-flash-lite`, se a cota do Flash ficar curta.
  - Cotas do plano gratuito: a documentação não publica os números deste modelo; eles aparecem no AI Studio, na
    página de limites, depois de entrar. Os pedidos por dia voltam à meia-noite do Pacífico. Quando acaba, o
    Gemini responde 429 e o app mostra "a cota gratuita acabou por agora".
  - Termos do plano gratuito: o Google pode usar o conteúdo para melhorar os produtos, pessoas podem revisar, não
    se deve mandar informação sensível ou pessoal, e o plano gratuito não vale para quem usa o app no Espaço
    Econômico Europeu, na Suíça ou no Reino Unido.
- **Riscos do projeto compartilhado** (já vistos em 28/12):
  - toda conta nova, mesmo de quem só usa o Meu 2027, ganha uma conta vazia no RabbitFin pelo gatilho que já
    existe lá;
  - funções do RabbitFin como `mesclar_household` podem ser chamadas sem login (correção oferecida em 28/12, não
    aplicada);
  - os limites do plano gratuito do Supabase são divididos entre todos os sites.

## Checklist para olhar no celular

**Na prévia, agora** (link do ramo acima, botão "Ver a demonstração, sem login"):

- [ ] Hoje: marcar treino e desfazer pelo aviso; somar e corrigir minutos de cardio; marcar as 4 refeições
      (verde = plano, vermelha = livre); trocar de dia pelas setas.
- [ ] Extras: adicionar com kcal, editar, repetir um recente; o total do dia muda.
- [ ] Metas: mudar treinos do ano e minutos de cardio por semana e ver o ritmo (feito, falta, % e por semana).
- [ ] Resumo: semana, mês e ano, com aderência, cardio contra a meta e kcal dos extras.
- [ ] Corpo: nova avaliação com peso e % de gordura (massa magra calculada sozinha); foto de evolução; comparar
      duas lado a lado.
- [ ] Histórico: abrir um dia, editar, apagar (pede confirmação).
- [ ] Ajustes → Estimativa por foto: ligar (pede confirmação), voltar a um extra, "Estimar pela foto": aparece a
      prévia da foto e do texto; "Enviar" põe 480 kcal marcado como estimativa (na demonstração é um exemplo
      fixo, sem IA).
- [ ] Ajustes → "Sair da demonstração" apaga tudo dela do aparelho.
- [ ] Ler a política de privacidade.

**Só depois do SQL, do Google configurado e do merge** (no endereço de verdade):

- [ ] Entrar com o Google; aceitar os avisos; os dados ficam na conta e aparecem em outro aparelho.
- [ ] Outra conta Google não vê nada da primeira.
- [ ] Fotos sobem e só abrem por link que vence; "Apagar tudo" some com registros e fotos.
- [ ] Sem internet, as marcações ficam guardadas e sobem quando a conexão volta.

**Só depois de o Carlos colar a chave do Gemini** (Supabase → Edge Functions → Secrets):

- [ ] Ligar a estimativa em Ajustes, tirar foto de uma comida (sem rosto), conferir a prévia e o aviso, enviar:
      o número entra marcado como estimativa e dá para mudar. O 6º pedido do dia é recusado.

## Testes

Rodam no computador, sem rede e sem tocar em produção:

```
node meu2027/testes/calc.test.js
node --experimental-strip-types supabase/functions/m27-estimar/logica.test.ts
```

Além desses, cada mudança foi conferida num servidor de teste local (Postgres 16 + PostgREST, com o login, as
fotos e a IA imitados; o modelo da IA é de mentira e nunca sai da máquina): o SQL rodado duas vezes num banco
limpo, as regras da IA direto no SQL e o app inteiro no navegador em tela de celular e de computador. Esse
servidor de teste não faz parte do repositório. Nele o Gemini também é de mentira (no lugar do `fetch`), e dá
para fazê-lo responder 429 (cota), 500, bloqueio ou "sem chave" e ver o app cair para as calorias à mão.

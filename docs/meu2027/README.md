# Meu 2027: estado, como foi colocado no ar e o que falta

Treino, cardio e dieta de 2027, numa página do portfólio. HTML, CSS e JavaScript puros (sem framework e sem
`package.json`, para não mudar como a Vercel publica o site). **No ar desde 29/12/2026** em
https://www.jessecoelho.com.br/meu2027/, com o ok do Carlos. **Instalável como app desde 30/12/2026** (ver
"Instalar como app"). **A parte 2 (alimentação com foto, água, salada/fruta/legumes e Cocô bonito) está no ar desde
31/12/2026.** A parte 3 (privacidade e rapidez) está em revisão. O que ainda depende dele está em "O que falta" e nas
pendências da parte 3.

## Publicação (29/12/2026)

- **Banco**: `supabase/meu2027.sql` rodado no projeto da Fazendinha. Última linha: `meu2027 ok | 7 | 3 | f | 0`.
- **Função da IA**: `m27-estimar` publicada (Verify JWT desligado; quem confere o login é o banco). Ainda sem a
  chave do Gemini: responde `sem_chave` e o app segue com as calorias à mão.
- **Site**: PR #228 juntado em `main` (`b58c450`); a Vercel publicou e os arquivos no ar são iguais aos do
  repositório.
- **Conferido no ar**: a página abre só com o login Google, sem demonstração (nem forçando) e sem chamar dados
  antes do login; nenhum padrão de chave nos arquivos publicados; no banco de produção, com duas pessoas
  fictícias e tudo desfeito no fim, uma não vê, não muda, não apaga e não grava nada em nome da outra (tabelas e
  fotos), e quem não entrou não alcança nada. Os cálculos, a IA de mentira e as exclusões foram conferidos no
  front-end publicado ligado a um banco de teste, porque o login real depende da conta do Carlos.

## App instalável e IA pronta para a chave (30/12/2026)

- **Instalar como app (PWA)**: `meu2027/manifest.webmanifest`, ícones próprios em `meu2027/icones/`,
  `meu2027/sw.js` (service worker) e `meu2027/pwa.js` (botão "Instalar app", instruções por aparelho e aviso de
  versão nova). Versão `20261230-02` (o mesmo número no `?v=` do `index.html` e no `VERSAO` do `sw.js`); a `-02` só tira o
  retângulo branco que o Chrome desenhava em volta do botão do Google.
- **IA pronta para a chave**: `m27-estimar` versão 2 publicada. Novo `GET /functions/v1/m27-estimar` responde
  só `{ "pronta": true | false }` (sem login, sem contar uso, sem chamar o Gemini). O app usa isso para dizer em
  Ajustes "No servidor: ainda não ativada" ou "pronta para estimar", e, enquanto não há chave, o formulário do
  extra pede as calorias à mão em vez de mostrar o botão "Estimar pela foto". A chave é lida a cada pedido.
- **Gravação no aparelho**: a cópia local (para abrir sem internet) agora é gravada na hora quando o app vai para
  segundo plano ou fecha, e nunca depois de "Sair" ou "Apagar tudo".

## Parte 3: privacidade (LGPD) e rapidez (em revisão, ainda não está no ar)

PR no ramo `meu2027`, versão `20270101-01`. Nada vai para o ar sem um ok do Carlos para cada etapa da ordem abaixo.
Custo: R$ 0 (nenhum serviço novo e nenhuma dependência nova).

### Checklist "Tribunal da T.I." (não é parecer jurídico)

| # | Item | Estado | Onde |
| --- | --- | --- | --- |
| 1 | Senha com hash, nunca texto puro | feito (não se aplica) | não há senha: o login é pelo Google |
| 2 | Acesso individual | feito no app | cada pessoa só vê o que é dela (RLS). Falta o Carlos conferir que os painéis (Supabase, Vercel, GitHub, Google) são só dele e têm verificação em duas etapas |
| 3 | Registro de acesso (quem, quando, de onde) | feito nesta parte | `m27_acessos`: quando, navegador e sistema, IP cortado; 90 dias; só a pessoa vê, em Ajustes |
| 4 | Backup testado, restaurando de verdade | feito nesta parte | "Baixar meus dados" com as fotos e "Restaurar de um arquivo" no app; cópia mensal do banco em [backup.md](backup.md), com teste de restauração |
| 5 | HTTPS | feito | http vai para https (308), com HSTS de 2 anos |
| 6 | Só o dado necessário | parcial | o app só guarda o que mostra. Mas o login compartilhado cria um cadastro no RabbitFin (ver "Pendências") |
| 7 | Política de privacidade própria | feito nesta parte | `privacidade.html`, versão 2: dados de saúde com consentimento, operadores, login, acessos, prazos, incidente, ANPD |
| 8 | Canal para ver, corrigir e apagar | feito nesta parte | Ajustes: ver e corrigir, baixar, restaurar, apagar tudo e "Pedir para apagar a conta inteira" (até 15 dias) |
| 9 | Plano de vazamento (ANPD e titulares, 3 dias úteis) | feito nesta parte | [incidente.md](incidente.md) |
| 10 | Contrato e licenças em dia | parcial | Montserrat (OFL 1.1, `fontes/OFL.txt`) e o código dos gráficos (MIT) estão certos. Pendentes: a origem da imagem da Vovó Juju e o plano da Vercel (o Hobby é só para uso não comercial) |

### O que muda no app

- **Privacidade**:
  - Um aceite novo e específico para os dados de saúde. Quem já usava vê uma vez o que mudou e concorda ou sai.
  - "Baixar meus dados" leva tudo, com as fotos dentro.
  - "Restaurar de um arquivo" só funciona numa conta sem registros e mostra o progresso em etapas.
  - Em Ajustes, "Acessos à conta" mostra os últimos 10 acessos, e dá para "Pedir para apagar a conta inteira" com uma mensagem pronta.
  - O "Apagar tudo" apaga também os acessos e mostra as etapas.
- **Rapidez (as 9 regras)**:
  1. Os números aceitam o jeito de escrever ("1.200 kcal", "~650", "72,5 kg", "18%", "2 litros") e mostram "Lido como…".
  2. A estimativa por foto mostra as etapas de verdade (a foto subindo, a IA olhando) e o tempo.
  3. O erro aparece embaixo do próprio campo, e o primeiro campo com erro recebe o foco.
  4. "Restam N de 5 estimativas hoje" aparece antes de enviar.
  5. O esqueleto do Hoje só aparece se abrir demorar mais de 300 ms, e fica pelo menos 400 ms.
  6. Se o servidor recusar a mudança de um dia, o dia volta ao que estava salvo, com aviso e "Tentar de novo". Sem internet, continua guardado no aparelho.
  7. O botão responde na hora, e um toque duplo sem querer não conta por dois (um Cocô bonito só). Os botões de foto mostram "Abrindo…".
  8. A refeição e o período da água escolhidos pela hora dizem "pela hora".
  9. A estimativa tem "Cancelar" e limite de 45 s. A foto que falha oferece "Tentar de novo" ou "Seguir sem a foto".
- **Banco**: `supabase/meu2027_fase3.sql`. Ele cria a tabela `m27_acessos` (RLS: a pessoa só lê e apaga os dela; só a função grava), as funções `m27_registrar_acesso` e `m27_ia_hoje`, as colunas do aceite em `m27_perfil` e o `m27_apagar_tudo` com os acessos. Para voltar atrás: `supabase/meu2027_fase3_desfazer.sql`.
- **Funciona nas duas ordens**: o app novo com o banco antigo não pede aceite de novo, não quebra e só não mostra acessos nem "Restam N". O app antigo com o banco novo segue igual.

### Ordem para colocar no ar (cada passo com o ok do Carlos)

1. Revisar o PR (sem merge).
2. Rodar `supabase/meu2027_fase3.sql` no projeto. A última linha deve dizer `meu2027 parte 3 ok | 2 | t | DELETE,SELECT | 0`.
3. Juntar o PR em `main`. Na primeira abertura, quem já usa vê o aceite novo.
4. O Carlos faz a primeira cópia do banco e testa a restauração ([backup.md](backup.md)).

### Pendências (decisões do Carlos)

- **A imagem da Vovó Juju**: de onde ela veio e com qual licença. Se for de banco de imagens, pode exigir crédito.
- **O plano da Vercel**: o Hobby é só para uso não comercial, e a página inicial oferece serviços pagos.
- **O login cria um cadastro no RabbitFin** (e-mail e nome) para quem só usa o Meu 2027. A política agora conta isso. Para parar de criar, é preciso mudar a função de login do RabbitFin, numa etapa própria.
- **As permissões extras** que o Supabase dá por padrão nas tabelas `m27_` (TRUNCATE, REFERENCES, TRIGGER): a API não deixa usar, mas dá para tirar.

## Parte 2: alimentação com foto, salada, fruta, legumes, água e Cocô bonito (no ar desde 31/12/2026)

Foi para o ar em 31/12/2026 (PR #231), com um ok do Carlos para cada etapa: primeiro o banco, depois o site.

- **Hoje**, nesta ordem no celular:
  - **Alimentação**, que junta as refeições e os extras:
    - botões grandes "Tirar foto da comida" (abre a câmera) e "Escolher da galeria", mais "Registrar sem foto";
    - antes de salvar dá para mudar a refeição (café, almoço, lanche, jantar ou extra; vem escolhida pela hora), o nome e as calorias;
    - com a estimativa ligada, aparece "cerca de 650 kcal, faixa 550–750";
    - "Guardar a foto (pasta privada)" vem marcado;
    - cada refeição lista o que foi comido, e o total do dia fica embaixo.
  - **Salada, fruta e legumes**: salada e fruta todo dia, legumes 1 vez na semana. Fica verde, sempre com o texto "Feito".
  - **Água**:
    - 1,5 L de manhã, 1 L à tarde e 0,5 L à noite (3 L no dia);
    - o período vem pela hora (manhã até 11h59, tarde até 17h59, noite depois e de madrugada) e dá para trocar;
    - +250 ml, +500 ml e "Outro valor" (ml ou litros), Desfazer e Corrigir.
  - **Treino** e **Cardio**: iguais.
  - **Cocô bonito**:
    - verde, amarelo e vermelho registram "agora", e dá para corrigir dia e hora;
    - apagar pede confirmação;
    - a legenda das cores é opcional e escrita por quem usa. O app não dá significado nem diagnóstico;
    - logo abaixo do título fica o desenho da Vovó Juju, "Em homenagem à Vovó Juju". O desenho foi escolhido pelo
      Carlos e fica em `meu2027/imagens/vovo-juju.webp`, redondo e com 5 KB. Entra no cache do app, para aparecer
      também sem internet.
- **Resumo**:
  - na semana, salada X de 7, fruta X de 7, legumes cumprido/faltou, água X de 7 dias na meta e Cocô bonito por cor;
  - "Semana boa: objetivos cumpridos" quando salada, fruta e 3 L de água são todo dia e há legumes 1 vez;
  - senão, "Nesta semana ficou faltando: …", sem bronca;
  - no mês e no ano, dias e semanas.
- **Histórico**: o editor do dia tem salada, fruta, legumes, água por período, comida por refeição e o Cocô bonito; "Apagar este dia" lista tudo antes.
- **Metas**: as metas fixas da parte 2. **Ajustes**: a legenda das cores; "Baixar meus dados" e "Apagar tudo" incluem o que é novo.
- **Privacidade**:
  - o Cocô bonito e a legenda ficam só na conta (RLS por dono) e nunca na cópia do aparelho nem no cache do app;
  - sem internet, o bloco diz que aparece quando ela voltar;
  - `privacidade.html` atualizada.
- **Banco**:
  - `supabase/meu2027_fase2.sql`: colunas novas só em tabelas `m27_` e a tabela nova `m27_intestino` com RLS, mais as 3 funções atualizadas;
  - um app antigo aberto num celular não apaga os campos novos, porque o banco mantém o que não veio;
  - para voltar atrás: `supabase/meu2027_fase2_desfazer.sql`.
- **Versão do app**: `20261231-01`; a `20261231-02` acrescenta a homenagem à Vovó Juju.

### Ordem para colocar no ar (cada passo com o ok do Carlos)

1. Revisar o PR (sem merge).
2. Rodar `supabase/meu2027_fase2.sql` no SQL Editor do projeto. A última linha deve dizer
   `meu2027 parte 2 ok | 6 | 3 | t | 0`. O site atual continua funcionando com o banco novo.
   **Feito em 31/12/2026**, com o ok do Carlos. A saída foi essa mesma, e as três funções no banco são iguais às do
   arquivo. Nenhuma tabela de outro sistema mudou, os dados que já existiam ficaram intactos e não apareceu nenhum
   aviso de segurança novo no Supabase. Numa conferência que desfez tudo no fim, quem não entrou não chega ao Cocô
   bonito, e uma conta qualquer não vê nada de ninguém nem grava em nome de outra pessoa.
3. Juntar o PR em `main` (a Vercel publica). Quem estiver com o app aberto vê "Versão nova… Atualizar".
   **Feito em 31/12/2026**, com o ok do Carlos. A Vercel publicou a `20261231-01`, e os 21 arquivos no ar são
   iguais aos do repositório. No site real, sem login: só o login do Google, sem demonstração, nenhum pedido de
   dados antes de entrar, o cache com só os arquivos do app e o Chrome oferecendo a instalação.

## Estado antes da publicação (29/12/2026)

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

## Decisão da página

- **Endereço**: `https://www.jessecoelho.com.br/meu2027/`, uma pasta do próprio portfólio, no mesmo projeto da
  Vercel. Carlos autorizou em 29/12.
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
- **Banco** (`supabase/meu2027.sql`, rodado em produção em 29/12): coluna `fonte` em `m27_extras` (`manual` ou `ia`, e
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

## Como colocar no ar (1, 2 e 4 feitos em 29/12; 3 e 5 são do Carlos)

1. **SQL**: no Supabase, SQL Editor do projeto da Fazendinha, colar e rodar `supabase/meu2027.sql` inteiro (Run).
   Pode rodar de novo sem estragar nada. A última linha deve mostrar
   `meu2027 ok | 7 | 3 | f | 0` (7 tabelas com RLS, 3 regras das fotos, pasta não pública, 0 permissões diretas
   na contagem da IA).
2. **Login Google no Supabase** (feito pelo Carlos em 29/12; o login dele funcionou): Authentication → Sign In / Providers → Google: incluir o Client ID
   `399889578261-33gg9c2uq7d40v6nba2qf1g3b87qfugj.apps.googleusercontent.com` na lista de Client IDs autorizados
   (é o mesmo da Fazendinha; é público). O primeiro da lista hoje é o do RabbitFin, que entra pelo
   redirecionamento: ele fica em primeiro, este vai depois de uma vírgula, e o Client Secret não muda.
3. **Google Cloud**: conferir que a tela de consentimento OAuth está "Em produção" (em "Teste", só as contas de
   teste entram) e que `https://www.jessecoelho.com.br` está nas origens JavaScript autorizadas desse cliente.
4. **Publicar**: merge do PR em `main`; a Vercel publica sozinha.
5. **IA (opcional, gratuita)**: ver abaixo. Sem a chave o app funciona inteiro; quem ligar a IA recebe
   "a estimativa ainda não foi ativada" e preenche as calorias à mão.

## O que falta (depende do Carlos)

- **Login Google**: feito (passo 2). Falta conferir os itens do checklist "No endereço de verdade".
- **Tela de consentimento**: passo 3 (conferir "Em produção").
- **IA (Gemini gratuito)**: a função `m27-estimar` lê a chave do segredo `M27_GEMINI_API_KEY`. Sem ele, responde
  `sem_chave` e o app segue à mão. Quem cria e cola a chave é o Carlos (nunca no chat, nunca no repositório):
  1. Google AI Studio (https://aistudio.google.com/apikey) → criar a chave num **projeto novo, só do Meu 2027**,
     e **sem faturamento** (as cotas são por projeto, e um projeto com faturamento sai do plano gratuito). Se a
     tela pedir cartão ou faturamento, parar: não é preciso para o plano gratuito.
  2. Supabase → Edge Functions → Secrets
     (https://supabase.com/dashboard/project/vhdjqppzylxdksgjzvsh/functions/secrets) → nome exato
     `M27_GEMINI_API_KEY`, valor = a chave → Save.
  3. Não precisa publicar de novo: a função lê o segredo a cada pedido. Para conferir, abrir o Meu 2027 →
     Ajustes → Estimativa por foto: deve aparecer "No servidor: pronta para estimar". Se depois de alguns minutos
     ainda disser "ainda não ativada", publicar a função de novo, sem mudar nada, força a leitura.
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

## Instalar como app

- **Android (Chrome, Samsung Internet)** e **computador (Chrome, Edge)**: quando o navegador oferece, a entrada e
  Ajustes → "App no aparelho" mostram o botão **Instalar app**. Sem a oferta, aparece o caminho pelo menu
  (⋮ → Instalar app / Adicionar à tela inicial).
- **iPhone e iPad**: o Safari não oferece; aparece o passo a passo (Compartilhar → Adicionar à Tela de Início →
  Adicionar). O app instalado no iPhone guarda o login separado do Safari.
- **O que o service worker guarda**: só os 19 arquivos do próprio app, iguais para todo mundo (página, política,
  estilos, scripts, manifest, ícones e fontes). Não passa por ele nada do Supabase (login, banco, fotos,
  estimativa) nem do Google, e nenhuma resposta de API é guardada. Os dados de cada pessoa continuam como antes:
  na conta e, para abrir sem internet, uma cópia no aparelho que "Sair" apaga.
- **Versão nova**: a página vem sempre da rede primeiro (a cópia guardada só aparece sem internet ou com a rede
  travada por 5 s). Para publicar uma versão nova, trocar o mesmo número em `?v=` no `index.html` e
  `privacidade.html` e em `VERSAO` no `sw.js`: ao abrir, o app baixa a versão nova e apaga a antiga; com o app já
  aberto, aparece "Versão nova do Meu 2027 pronta. Atualizar".
- **Limite conhecido, iPhone**: o Google recomenda o login por redirecionamento no iPhone (por causa da proteção
  contra rastreamento do Safari), e o Meu 2027 usa a janela do Google. Não deu para testar num iPhone de verdade.
  Se a janela do Google não voltar para o app instalado, o app avisa para usar pelo Safari. Se isso acontecer,
  dá para acrescentar o login por redirecionamento (pede um endereço de retorno autorizado no Google Cloud, passo
  do Carlos).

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

**No endereço de verdade** (depois do passo 2):

- [ ] Entrar com o Google; aceitar os avisos; os dados ficam na conta e aparecem em outro aparelho.
- [ ] Outra conta Google não vê nada da primeira.
- [ ] Fotos sobem e só abrem por link que vence; "Apagar tudo" some com registros e fotos.
- [ ] Sem internet, as marcações ficam guardadas e sobem quando a conexão volta.
- [ ] Android: "Instalar app" (ou ⋮ → Instalar app), abrir pelo ícone: abre em tela cheia, já com a conta.
- [ ] iPhone: Safari → Compartilhar → Adicionar à Tela de Início; abrir pelo ícone e entrar com o Google.
- [ ] Ajustes → "App no aparelho" diz "Você está usando o Meu 2027 instalado" e a versão.

**Só depois de o Carlos colar a chave do Gemini** (Supabase → Edge Functions → Secrets):

- [ ] Ligar a estimativa em Ajustes, tirar foto de uma comida (sem rosto), conferir a prévia e o aviso, enviar:
      o número entra marcado como estimativa e dá para mudar. O 6º pedido do dia é recusado.

## Testes

Rodam no computador, sem rede e sem tocar em produção:

```
node meu2027/testes/calc.test.js
node --experimental-strip-types supabase/functions/m27-estimar/logica.test.ts
```

A parte 2 foi conferida no mesmo servidor de teste local, com duas contas fictícias ("Exemplo A" e "Exemplo B"):

- a migração rodada duas vezes e desfeita;
- um app antigo gravando por cima sem apagar os campos novos;
- os 8 testes de aceite (foto e estimativa, com a IA desligada, sem cota e sem chave; salada e fruta; legumes e a semana boa; água; Cocô bonito; isolamento entre contas; cache e cópia do aparelho; celular com toque de 44 px);
- a regressão inteira do app e do app instalável.

Além desses, cada mudança foi conferida num servidor de teste local (Postgres 16 + PostgREST, com o login, as
fotos e a IA imitados; o modelo da IA é de mentira e nunca sai da máquina): o SQL rodado duas vezes num banco
limpo, as regras da IA direto no SQL e o app inteiro no navegador em tela de celular e de computador. Esse
servidor de teste não faz parte do repositório. Nele o Gemini também é de mentira (no lugar do `fetch`), e dá
para fazê-lo responder 429 (cota), 500, bloqueio ou "sem chave" e ver o app cair para as calorias à mão.
A instalação foi testada no Chrome com janela: o Chrome dizia que dava para instalar (sem erros de manifest nem
de instalabilidade), ofereceu a instalação, instalou e abriu pelo ícone no modo app; o cache foi conferido depois
de entrar, registrar extras, usar a IA e subir foto; e três versões seguidas foram publicadas no servidor de
teste com os mesmos cabeçalhos de cache do site, com o app aberto e fechado.

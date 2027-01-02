/* ============================================================
   FAZENDINHA SECRETA — cliente
   Todas as regras (tempo, moedas, nível) são validadas no Supabase
   pelas funções fazenda_* (ver supabase/fazenda.sql). Aqui só
   desenhamos o estado (via fazenda-arte.js) e mandamos as ações.
============================================================ */
(function () {
    'use strict';

    const A = window.FazendaArte;
    const SUPABASE_URL = 'https://vhdjqppzylxdksgjzvsh.supabase.co';
    const SUPABASE_KEY = 'sb_publishable_y-rrBFvf0QRFG3WL3P0kxQ_gItonE2U';
    // Anúncio premiado (AdSense, anúncios para jogos H5). ligado: false até o Google aprovar o
    // site e liberar os anúncios para jogos; teste: true mostra só anúncios de teste do Google
    // (troque para false depois de conferir que funciona).
    const ANUNCIO = { cliente: 'ca-pub-9193438749452073', ligado: false, teste: true };
    // Login com Google para ligar a fazenda e abrir ela em outro aparelho. É o ID do cliente OAuth
    // (público; o mesmo da Edge Function fazenda-diamantes). Vazio = sem Google.
    const GOOGLE_CLIENT_ID = '399889578261-33gg9c2uq7d40v6nba2qf1g3b87qfugj.apps.googleusercontent.com';

    // Em localhost dá pra apontar para um backend de teste: fazenda.html?api=http://localhost:8787
    let API = SUPABASE_URL;
    try {
        const alt = new URLSearchParams(location.search).get('api');
        if (alt && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) API = alt;
    } catch { /* ignora */ }

    const POLL_MS = 90000;   // de quanto em quanto a fazenda aberta busca o estado (cada busca grava no banco; fase 129: era 60 s)
    const POLL_PARADO_MS = 600000;   // aba aberta e ninguém mexe há 5 min: busca de 10 em 10 min (fase 129: era 5)

    /* ---------- Armazenamento local (protegido) ---------- */
    const LS = {
        token: 'fazenda_token', codigo: 'fazenda_codigo', semente: 'fazenda_semente',
        diarioVisto: 'fazenda_diario_visto', mudo: 'fazenda_mudo', tutorial: 'fazenda_tutorial', avisos: 'fazenda_avisos', convite: 'fazenda_convite',
        historico: 'fazenda_historico', historicoVisto: 'fazenda_historico_visto',
        volMusica: 'fazenda_vol_musica', volEfeitos: 'fazenda_vol_efeitos', faixaMusica: 'fazenda_faixa_musica',
        novidades: 'fazenda_novidades', chatVisto: 'fazenda_chat_visto', chatSilencio: 'fazenda_chat_silencio',
        calendarioVisto: 'fazenda_calendario_visto', catalogos: 'fazenda_catalogos',
        tokenDono: 'fazenda_token_dono', codigoDono: 'fazenda_codigo_dono'   // fase 120: a sua conta guardada enquanto usa a de teste
    };
    const store = {
        get(k) { try { return localStorage.getItem(k); } catch { return null; } },
        set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignora */ } },
        del(k) { try { localStorage.removeItem(k); } catch { /* ignora */ } }
    };

    /* ---- selo "Novo": o que liberou (ou chegou numa atualização) e o jogador ainda não viu ---- */
    // Guarda no aparelho as chaves já vistas. Na 1ª vez, tudo o que já está liberado conta como visto.
    // O selo fica enquanto a tela está aberta e some na próxima vez; os contadores contam só os não vistos.
    const ABAS_CONSTR = ['pomar', 'bichos', 'oficina', 'maquina', 'energia', 'caminho', 'natureza', 'objeto', 'construcao', 'praia'];
    const novos = (() => {
        const CHAVE = 'fazenda_vistos';
        let vistos = null, timer = 0;
        const mostrando = new Set();
        function liberados() {
            if (!S || !S.jogador) return [];
            const r = [], nv = S.jogador.nivel;
            (S.culturas || []).forEach((k) => { if (k.tipo === 'cultura' && k.nivel_min <= nv) r.push({ chave: 'c:' + k.id, onde: 'loja', aba: 'sementes' }); });
            (S.animais_tipos || []).forEach((t) => { if (t.nivel_min <= nv) r.push({ chave: 'a:' + t.id, onde: 'loja', aba: 'animais' }); });
            (S.ajudantes_tipos || []).forEach((t) => { if (t.nivel_min <= nv) r.push({ chave: 'j:' + t.id, onde: 'loja', aba: 'ajudantes' }); });
            (S.itens || []).forEach((i) => { if (i.nivel_min <= nv && ABAS_CONSTR.includes(i.categoria)) r.push({ chave: 'i:' + i.id, onde: 'construir', aba: i.categoria }); });
            return r;
        }
        const salvar = () => { clearTimeout(timer); timer = setTimeout(() => store.set(CHAVE, JSON.stringify([...vistos])), 400); };
        function carregar() {
            if (vistos || !S || !S.itens) return !!vistos;
            try { const v = JSON.parse(store.get(CHAVE) || 'null'); if (Array.isArray(v)) vistos = new Set(v); } catch { /* ignora */ }
            if (!vistos) { vistos = new Set(liberados().map((x) => x.chave)); salvar(); }
            return true;
        }
        return {
            // devolve o selo (e já conta como visto) ou ''
            selo(chave, liberado) {
                if (!liberado || !carregar()) return '';
                if (!vistos.has(chave)) { vistos.add(chave); mostrando.add(chave); salvar(); }
                return mostrando.has(chave) ? '<b class="selo-novo">Novo</b>' : '';
            },
            quantos(onde, aba) {
                if (!carregar()) return 0;
                return liberados().filter((x) => x.onde === onde && (!aba || x.aba === aba) && !vistos.has(x.chave)).length;
            },
            // bolinha com o número, para as abas
            ponto(onde, aba) { const n = this.quantos(onde, aba); return n ? `<i class="ponto-novo" title="${n} novo${n > 1 ? 's' : ''}">${n}</i>` : ''; },
            limpar() { mostrando.clear(); },
            contadores() {
                document.querySelectorAll('[data-novos]').forEach((b) => {
                    const n = this.quantos(b.dataset.novos);
                    b.hidden = !n;
                    b.textContent = n ? 'Novo' + (n > 1 ? ` ${n}` : '') : '';
                });
            }
        };
    })();

    /* ---------- Mensagens de erro do servidor ---------- */
    const ERROS = {
        token_invalido: 'Sessão expirada. Entre de novo com seu código.',
        // fase 97: a praia
        praia_sem_estoque: 'Acabou o estoque no celeiro: a barraca não tem o que vender.',
        praia_juntando: 'Os banhistas ainda estão comprando: volte daqui a pouco.',
        // fase 106: a Ilha da Caveira Dourada
        ilha_fechada: 'A ilha abre no nível 46, com o kit de expedição no barco (Alto-mar → Melhorar).',
        ilha_ordem: 'Essa obra já foi feita (ou não é a próxima). Abra as obras de novo.',
        ilha_pronta: 'Todas as obras da ilha já estão prontas!',
        ilha_sem_cais: 'Construa o cais primeiro: com ele pronto, dá para cavar o baú da praia.',
        ilha_bau_hoje: 'O baú de hoje já foi cavado. Amanhã tem outro no X da praia.',
        cachorro_raca_invalida: 'Escolha um dos cachorros da lista.',   // fase 111
        pista_ordem: 'Essa pista já foi (ou ainda não é a vez dela). Siga a pista que está brilhando.',   // fase 118
        ilha_pistas: 'Antes do X, ache as 3 pistas do mapa do tesouro na ilha.',
        caverna_fechada: 'A caverna abre com a 15ª obra: a bandeira no alto do morro.',
        caverna_hoje: 'Você já explorou a caverna hoje. Volte amanhã!',
        caverna_extra_limite: 'Hoje você já usou as 2 explorações extras. A caverna abre de graça à meia-noite.',   // fase 124
        capitao_falta: 'Ainda não tem o bastante no celeiro para esse pedido (o que está guardado para os bichos ou o navio não conta).',   // fase 117
        capitao_ja_entregue: 'Esse pedido já foi entregue hoje.',
        capitao_sem_pedido: 'O Capitão já trocou os pedidos (virou o dia). Abra de novo.',
        so_no_dia: 'A Viih só pode ser plantada no dia 25/01, o Dia dos Namorados da Fazendinha.',   // fase 115
        viih_limite: 'Você já plantou as 25 Viih deste ano. Ano que vem, no 25/01, tem mais.',
        flor_da_feira: 'Só a Viih que você colheu vira diamante (a que veio da feira, ou a guardada, não).',
        cachorro_ja_tem: 'Você já tem um cachorro na ilha (a raça não troca; o nome dá).',
        cachorro_nome_invalido: 'O nome do cachorro precisa ter de 2 a 20 letras.',
        cachorro_palavrao: 'Esse nome não dá. Escolha outro para o cachorro.',
        cachorro_churros: 'O Churros é homenagem ao cachorro do 1º do ranking: o nome dele não muda.',
        // fase 95: a troca de nome
        apelido_palavrao: 'Esse nome não pode: tem palavrão.',
        apelido_igual: 'Esse já é o seu nome.',
        // fase 94: a Invasão de Varginha
        invasao_antes: 'A invasão ainda não começou. Veja o dia e a hora no botão da Invasão.',
        agenda_horario: 'Horário inválido: a invasão precisa durar de 30 min a 24 h e começar de agora até 60 dias.',
        agenda_conflito: 'Já tem uma invasão agendada nesse horário.',
        agenda_comecou: 'Essa invasão já começou (ou já foi cancelada): não dá para cancelar.',
        invasao_acabou: 'A invasão acabou! Os prêmios saem no placar.',
        invasao_nivel: 'A sala da invasão abre no nível 10.',
        arma_invalida: 'Essa arma não existe.',
        arma_maxima: 'Essa arma já está no nível máximo.',
        sem_moedas: 'Moedas insuficientes para essa arma.',
        conta_banida: 'Esta fazenda foi suspensa por desrespeitar as regras do jogo.',
        sem_conta_teste: 'Esta fazenda não tem conta de teste.',   // fase 120
        sem_permissao: 'Só os admins do jogo podem fazer isso.',
        // fase 69: o calendário
        calendario_hoje: 'Você já pegou o prêmio de hoje. Volte amanhã!',
        limite_semana: 'Esta semana você já comprou os 2 raros. Na segunda tem mais!',
        vale_invalido: 'Esse vale já foi usado.',
        ja_dourado: 'A trilha dourada já está liberada neste ciclo.',
        avatar_exclusivo: 'Esse personagem só sai no dia 28 do calendário dourado.',
        // fase 67: o chat
        chat_nivel: 'Você já lê o chat; escrever libera no nível 5.',
        chat_vazio: 'Escreva alguma coisa antes de enviar.',
        chat_longo: 'Mensagem muito comprida: até 120 letras.',
        chat_link: 'Link não pode no chat (protege todo mundo de golpe).',
        chat_palavrao: 'Essa mensagem tem palavra que não pode no chat.',
        chat_rapido: 'Calma! Uma mensagem a cada 8 segundos.',
        chat_repetida: 'Você acabou de mandar essa mesma mensagem.',
        chat_limite: 'Você já mandou muitas mensagens nesta hora (30, ou 6 pedidos). Espere um pouco.',
        mensagem_sumiu: 'Essa mensagem já sumiu.',
        pedido_seu: 'Esse pedido é seu.',
        pedido_sumiu: 'Esse pedido já sumiu do chat (passou de 1 hora ou foi apagado).',
        pedido_atendido: 'Esse pedido já foi atendido.',
        anuncio_reservado: 'Esse lote está separado para quem pediu no chat. Daqui a pouco, se a pessoa não comprar, ele fica livre.',
        admin_propria_conta: 'Isso não vale para a sua própria conta (nem para a do dono).',
        admin_alvo_admin: 'Essa conta é admin: o dono tira o admin antes de banir.',
        admin_motivo: 'Escreva o motivo do banimento.',
        admin_banido: 'Conta banida não pode ser admin.',
        admin_codigo_banido: 'Conta banida não entra nem com código novo: desbana antes.',
        lento: 'A fazenda está demorando para responder (o servidor está lento agora). Tente de novo daqui a pouco.',
        servidor: 'O servidor da fazenda está sobrecarregado agora. Tente de novo daqui a pouco.',
        apelido_invalido: 'O apelido precisa ter de 2 a 20 letras.',
        codigo_invalido: 'Código não encontrado. Confira e tente de novo.',
        canteiro_bloqueado: 'Esse canteiro ainda está bloqueado.',
        ja_arado: 'Esse canteiro já está arado.',
        canteiro_ocupado: 'Tem uma planta crescendo aí.',
        precisa_arar: 'Are o canteiro antes de plantar.',
        cultura_invalida: 'Semente inválida.',
        nivel_insuficiente: 'Você ainda não tem nível para essa semente.',
        moedas_insuficientes: 'Moedas insuficientes.',
        sem_ajudante: 'Esse ajudante não trabalha mais na sua fazenda.',
        diamantes_insuficientes: 'Faltam diamantes. Você ganha 5 a cada nível.',
        nao_alimentado: 'Esse bicho está com fome: dê a ração antes.',
        portao_ilha: 'O portão de ferro do porto protege os canteiros da ilha: ninguém pega deles.',
        canhoes_hoje: 'Os canhões de festa já soltaram o presente de hoje. Amanhã tem mais!',
        canhoes_fechado: 'Os canhões de festa são a 12ª obra da ilha.',
        lugar_invalido: 'Lugar inválido.',
        limite_diario: 'Hoje já foram os 3 pacotes de XP. Amanhã tem mais!',
        xp_maximo: 'Você já está no nível máximo.',
        energia_cheia: 'As baterias já estão cheias.',
        sem_maquinas: 'Você ainda não tem nada de energia (painel solar, bateria...).',
        sem_ajudantes: 'Contrate um ajudante primeiro (Loja → Ajudantes).',
        oficina_parada: 'Essa oficina está parada: não tem receita para terminar.',
        pacote_invalido: 'Pacote de diamantes inválido.',
        muitas_compras: 'Muitas compras abertas na última hora. Espere um pouco e tente de novo.',
        loja_fechada: 'A loja de diamantes ainda não abriu.',
        compra_invalida: 'Compra não encontrada.',
        erro_pagamento: 'O Mercado Pago não respondeu agora. Tente daqui a pouco.',
        google_invalido: 'Não deu para confirmar o login do Google. Tente de novo.',
        google_em_uso: 'Essa conta Google já está ligada a outra fazenda.',
        google_sem_fazenda: 'Nenhuma fazenda ligada a essa conta Google. Entre com o código e ligue ao Google no Perfil.',
        google_fechado: 'O login com Google ainda não está ligado.',
        google_indisponivel: 'O Google não respondeu agora. Tente daqui a pouco.',
        nada_a_fazer: 'Nada pra fazer aqui.',
        nao_maduro: 'Ainda não está pronto.',
        murchou: 'Essa planta murchou… are o canteiro para limpar.',
        acao_invalida: 'Ação inválida.',
        quantidade_invalida: 'Quantidade inválida.',
        muitas_fazendas: 'Muita gente chegando agora! Tente de novo daqui a pouco.',
        propria_fazenda: 'Essa é a sua própria fazenda!',
        vizinho_invalido: 'Essa fazenda não existe mais.',
        nenhum_vizinho: 'Ainda não tem vizinhos por aqui. Chame alguém para jogar!',
        ja_pegou: 'Você já pegou desse canteiro. Deixa um pouco pro dono!',
        nada_pra_pegar: 'Esse canteiro já foi bem visitado… não sobrou nada.',
        limite_pegadas: 'Você já pegou demais hoje. Volte amanhã.',
        sem_racao: 'Falta ração no celeiro.',
        ja_salvou: 'Você já salvou duas plantas nessa fazenda hoje. Volte amanhã!',
        preco_invalido: 'Preço fora da faixa da feira para esse item (a faixa aparece embaixo do preço).',
        limite_anuncios: 'Os seus lugares na feira estão todos ocupados. Cada barraca nova (no painel da Feira, até 4) dá mais 2; ou espere vender ou cancele um.',
        limite_barracas: 'A sua feira já tem as 4 barracas.',
        sem_itens: 'Não tem tudo isso livre no celeiro (a ração reservada fica).',
        anuncio_invalido: 'Esse lote já foi vendido, cancelado ou acabou.',
        anuncio_seu: 'Esse anúncio é seu.',
        limite_compras: 'Hoje você já comprou 40 lotes na feira. Amanhã tem mais!',
        limite_bichos: 'Você já deu ração a 10 bichos nessa fazenda hoje.',
        sem_racao_sua: 'Você não tem essa ração no seu celeiro (a que você guardou para os seus bichos fica).',
        ja_limpou: 'Você já limpou 2 plantas murchas nessa fazenda hoje.',
        nao_abandonada: 'Só dá para plantar na fazenda de quem sumiu há mais de 3 dias.',
        ja_alimentado: 'Esse bicho já comeu.',
        nao_pronto: 'Ainda não tem nada pra coletar.',
        animal_invalido: 'Esse animal não está mais aqui.',
        limite_animais: 'Você já tem o máximo desse animal.',
        sem_cercado: 'Esse bicho precisa do cercado dele primeiro (Construir → Bichos).',
        cercado_com_bichos: 'Esse cercado tem bichos morando: dá para mudar ele de lugar, mas não desmanchar.',
        terreno_max: 'Você já comprou todos os terrenos.',
        terreno_fora_de_ordem: 'Compre os terrenos em ordem: primeiro o anterior.',
        nivel_maximo: 'Esse ajudante já está no nível máximo.',
        sem_ingredientes: 'Faltam ingredientes no celeiro (a ração reservada não entra na receita).',
        estoque_cheio: 'O estoque dessa oficina está cheio (10 receitas).',
        sem_visita: 'A visita já foi embora. Outra chega daqui a pouco.',
        visita_mudou: 'Essa visita já foi embora e chegou outra: toque nela para ver o pedido.',
        sem_sobrecarga: 'Esse gerador já está funcionando.',
        avatar_invalido: 'Não deu para salvar esse avatar.',
        falta_pedido: 'Ainda não tem o bastante no celeiro para esse pedido.',
        sem_canteiros_crescendo: 'Não tem canteiro crescendo para adubar: plante primeiro.',
        estoque_vazio: 'Não tem nada no estoque para tirar.',
        fora_de_estacao: 'Essa semente é de outra estação. Espere a época dela (ou plante perto de uma estufa elétrica).',
        sem_energia: 'Sem energia nas baterias. Construa geradores (painel solar, turbina...) e espere carregar.',
        sem_milho: 'O gerador a biomassa queima milho: colha milho e tente de novo.',
        anuncio_cedo: 'Calma! Espere uns minutos entre um anúncio e outro.',
        anuncio_limite: 'Por hoje chega de anúncio. Volte amanhã!',   // fase 70
        sem_lago: 'Compre o Vale do sudeste (aba Terrenos da loja) para liberar o lago.',
        cesto_vazio: 'O cesto ainda está vazio: o Bira tira um peixe a cada 30 minutos.',
        limite_canteiros: 'Você já usou todos os seus canteiros. Suba de nível ou compre terrenos para ter mais.',
        limite_maquina: 'Você já tem essa máquina (uma basta para a fazenda toda).',
        fabrica_lado: 'Já tem uma fábrica automática deste lado. Pode ter uma na fazenda e uma na ilha (a da ilha a partir do nível 46).',   // fase 125
        melhoria_max: 'Essa melhoria já está no máximo.',
        ajudante_descansando: 'Esse ajudante já está descansando (ou não precisa).',
        pier_pronto: 'O seu píer já está pronto.',
        sem_litoral: 'Compre o terreno do Litoral (Loja → Terrenos, nível 31) para construir o píer.',
        faltam_pecas: 'Ainda faltam peças do píer. Veja na tela do píer o que falta.',
        peca_nao_falta: 'Essa peça você já tem para o píer.',
        peca_comprada: 'Com diamantes, só dá para comprar as peças que a receita do píer pede.',   // fase 70
        muitas_fazendas_ip: 'Já criaram muitas fazendas daqui hoje. Tente mais tarde ou entre na sua com o código.',
        muitas_tentativas: 'Muitas tentativas de código. Espere uma hora e tente de novo.',
        sem_pier: 'Construa o píer primeiro (no Litoral, do nível 31 em diante).',   // fase 62: o alto-mar
        cardume_vazio: 'O cardume acabou: ele enche sozinho com o tempo.',
        sem_lance: 'A linha não estava na água. Lance de novo.',
        sem_marinheiro: 'Contrate o marinheiro primeiro (Alto-mar → Melhorar, nível 33).',
        cesto_mar_vazio: 'O cesto do Seu Nonato ainda está vazio.',
        faltam_materiais: 'Faltam materiais no celeiro para essa peça (o que está guardado para o navio conta).',   // fase 65: a tunagem
        sem_luva: 'Acabaram as luvas do Perks.',   // fase 66
        ajudante_disposto: 'Ele ainda está bem disposto: só dá para mandar descansar com menos de 75% de energia.',
        barco_pequeno: 'O kit de expedição só cabe no barco oceânico.',
        nada_mudou: 'Escolha uma cor ou bandeira diferente da que o barco já tem.',
        cor_invalida: 'Essa cor não existe.',
        sem_cama: 'Todas as camas estão ocupadas: construa mais casinhas (Construir → Casas) para mais ajudantes descansarem ao mesmo tempo.',
        limite_terreno: 'Já tem o máximo dessa árvore: cada fruta tem 1 pé, +1 a cada 2 terrenos comprados (até 4).',
        alarme: 'O alarme disparou! Esse canteiro está protegido.',
        item_invalido: 'Item inválido.',
        sem_item: 'Esse prêmio não está mais no celeiro.',   // fase 93
        lugar_reservado: 'Esse lugar é reservado (celeiro, casa, pasto, galinheiro) ou fica na mata fora do seu terreno.',
        lugar_ocupado: 'Já tem algo nesse lugar.',
        so_na_areia: 'Isso é da praia: só vai na areia do Litoral.',
        so_na_ilha: 'Isso é da ilha: só planta e constrói na Ilha da Caveira Dourada (botão Ilha).',   // fase 108
        limite_construcoes: 'Sua fazenda chegou ao limite de construções. Cada terreno comprado dá espaço para mais 150; ou guarde algumas que não usa.',
        missao_invalida: 'Missão não encontrada.',
        ja_resgatada: 'Você já pegou essa recompensa.',
        missao_incompleta: 'Termine a missão antes de resgatar.'
    };

    // Com o servidor lento, desiste depois de 25 s (senão a fila de ações trava esperando). Criar
    // fazenda espera o quanto for: o código de recuperação só vem nessa resposta.
    const RPC_ESPERA_MS = 25000;
    const SEM_OFICINA = 'canteiros,animais', SEM_BICHO = 'canteiros';   // fase 135
    // fase 135: a função nova ainda não está no banco (o SQL roda depois do deploy): o jogo faz do jeito antigo
    const semFuncao = (e) => e && e.status === 404;
    // fase 135: sem = as partes do estado que a ação não mexe ('canteiros', 'animais'): o servidor não manda de volta
    async function rpc(fn, args, sem) {
        let res;
        const parar = new AbortController();
        const relogio = fn === 'fazenda_criar' ? null : setTimeout(() => parar.abort(), RPC_ESPERA_MS);
        try {
            res = await fetch(`${API}/rest/v1/rpc/${fn}`, {
                method: 'POST',
                headers: {
                    apikey: SUPABASE_KEY,
                    Authorization: 'Bearer ' + SUPABASE_KEY,
                    'Content-Type': 'application/json',
                    ...(sem && S ? { 'X-Fazenda-Sem': sem } : {})
                },
                body: JSON.stringify(args),
                signal: parar.signal
            });
        } catch {
            clearTimeout(relogio);
            if (parar.signal.aborted) throw Object.assign(new Error(ERROS.lento), { code: 'lento' });
            throw Object.assign(new Error('Sem conexão com a fazenda. Tente de novo.'), { code: 'rede' });
        }
        clearTimeout(relogio);
        const data = await res.json().catch(() => null);
        if (!res.ok) {
            let code = data && data.message;
            if (res.status >= 500 && !ERROS[code]) code = 'servidor';   // banco sobrecarregado, tempo esgotado...
            // fase 92: o código vai junto no aviso genérico, para o print já dizer a causa
            throw Object.assign(new Error(ERROS[code] || `Algo deu errado na fazenda (código: ${String(code || res.status).slice(0, 60)}).`), { code, status: res.status });
        }
        return data;
    }

    /* ---------- DOM ---------- */
    const $ = (id) => document.getElementById(id);
    const el = {
        canvas: $('cena'), hud: $('hud'), barra: $('barra'), status: $('status'),
        apelido: $('hudApelido'), nivel: $('hudNivel'), xpBar: $('hudXpBar'), xp: $('hudXp'), premio: $('hudPremio'),
        moedas: $('hudMoedas'), diamantes: $('hudDiamantes'), celeiroCont: $('hudCeleiro'),
        semIcone: $('semIcone'), semNome: $('semNome'), btnSemente: $('btnSemente'),
        toasts: $('toasts'), flut: $('flutuantes'),
        entrada: $('telaEntrada'), entradaCarregando: $('entradaCarregando'), entradaAbas: $('entradaAbas'), conviteFaixa: $('conviteFaixa'),
        entradaErro: $('entradaErro'), formNova: $('formNova'), formCodigo: $('formCodigo'),
        inApelido: $('inApelido'), inCodigo: $('inCodigo'),
        painel: $('painel'), painelTitulo: $('painelTitulo'), painelCorpo: $('painelCorpo'), painelFechar: $('painelFechar'),
        faixaVisita: $('faixaVisita'), visitaApelido: $('visitaApelido'), visitaNivel: $('visitaNivel'),
        btnVoltarCasa: $('btnVoltarCasa'), acoesVisita: $('acoesVisita'), acoesCasa: $('acoesCasa'), btnIlha: $('btnIlha'),
        diarioCont: $('hudDiario'), missoesCont: $('hudMissoes'),
        barraConstr: $('barraConstr'), constrAbas: $('constrAbas'), constrItens: $('constrItens'),
        constrFerramentas: $('constrFerramentas'), btnConstruir: $('btnConstruir'), construirCont: $('hudConstruir'),
        hudPerfil: $('hudPerfil'), btnMenu: $('btnMenu'), menuCont: $('hudMenu'), celeiroContDock: $('hudCeleiroDock'),
        acoesGrupo: $('acoesGrupo'), btnAcoes: $('btnAcoes'), clima: $('hudClima'), energia: $('hudEnergia'), anuncio: $('btnAnuncio')
    };

    /* ---------- Ícones (pixel art) ---------- */
    const ico = (nome, px) => A.htmlIcone(nome, px);
    const spr = (i, px, pacote) => A.htmlTile(i, px, pacote);
    const moeda = (n) => `${ico('moeda', 14)}${n}`;
    // fase 94: números grandes curtos (1.000 vira 1k, 1.500 vira 1,5k, 2.250.000 vira 2,2M); arredonda
    // para baixo, para nunca mostrar mais do que tem
    function curto(v, casas = 1) {   // casas: decimais quando fica abaixo de 10 (o XP usa 2: 1,31M)
        const n = Math.floor(Number(v) || 0), a = Math.abs(n), p = Math.pow(10, casas);
        const f = (x, s) => (x < 10 ? Math.floor(x * p) / p : Math.floor(x)).toLocaleString('pt-BR') + s;
        return a >= 1e9 ? f(n / 1e9, 'B') : a >= 1e6 ? f(n / 1e6, 'M') : a >= 1e3 ? f(n / 1e3, 'k') : String(n);
    }
    const itemDe = (k, px = 22) => spr(A.cultura(k.id).item, px);

    document.querySelectorAll('[data-spr]').forEach((s) => { s.outerHTML = spr(Number(s.dataset.spr), Number(s.dataset.px) || 32, s.dataset.pack || 'farm'); });
    document.querySelectorAll('[data-ico]').forEach((s) => { s.outerHTML = ico(s.dataset.ico, Number(s.dataset.px) || 18); });
    // fase 106: no PC estreito o menu mostra só os ícones: o nome vai na dica do mouse
    document.querySelectorAll('#hudBotoes .botao').forEach((b) => { if (!b.title) b.title = ((b.querySelector('em') || {}).textContent || b.getAttribute('aria-label') || '').trim(); });

    /* ---------- Sons 8-bit e Trilha Sonora ---------- */
    const som = (() => {
        let ctx = null;
        let mudo = store.get(LS.mudo) === '1';
        let pausado = false;   // durante o anúncio
        let volMusica = store.get(LS.volMusica) !== null ? Math.max(0, Math.min(100, Number(store.get(LS.volMusica)))) : 35;
        let volEfeitos = store.get(LS.volEfeitos) !== null ? Math.max(0, Math.min(100, Number(store.get(LS.volEfeitos)))) : 80;
        // fase 108: as 4 músicas tocam uma atrás da outra, de dia e de noite (na fase 107 eram listas separadas
        // para o dia e para a noite). Acabou uma, entra a próxima; depois da última, volta para a primeira.
        // O rádio da feira pula para a próxima ou escolhe uma.
        const FAIXAS = [
            { nome: 'Over the Garden Fence', src: 'assets/music/fazenda-dia-1.mp3?v=20261103' },
            { nome: 'The Porch Swing at Three', src: 'assets/music/fazenda-dia-2.mp3?v=20261103' },
            { nome: 'Starlight Over the Acre', src: 'assets/music/fazenda-noite-1.mp3?v=20261103' },
            { nome: 'Sem título', src: 'assets/music/fazenda-dia-3.mp3?v=20261103' }
        ];
        let faixaIdx = Math.max(0, Number(store.get('fazenda_faixa')) || 0) % FAIXAS.length;
        const faixaDaVez = () => FAIXAS[faixaIdx % FAIXAS.length];
        let fade = 1;   // 0..1: a música sumindo ou voltando na troca
        let aoMudar = null;

        let musicaAudio = null;
        let desbloqueado = false;

        function audio() {
            if (!ctx) {
                const C = window.AudioContext || window.webkitAudioContext;
                if (!C) return null;
                ctx = new C();
            }
            if (ctx.state === 'suspended') ctx.resume();
            return ctx;
        }

        function aplicarVolumeMusica() {
            if (!musicaAudio) return;
            musicaAudio.volume = (mudo || pausado) ? 0 : (volMusica / 100) * fade;
        }

        function tocarMusica() {
            if (!musicaAudio) {
                musicaAudio = new Audio();
                musicaAudio.loop = false;   // fase 108: acabou, vem a próxima
                musicaAudio.preload = 'auto';
                musicaAudio.addEventListener('ended', () => {
                    faixaIdx = (faixaIdx + 1) % FAIXAS.length;
                    store.set('fazenda_faixa', String(faixaIdx));
                    tocarMusica();
                    if (aoMudar) aoMudar();
                });
            }
            const faixa = faixaDaVez();
            const srcAtual = musicaAudio.getAttribute('src');
            if (srcAtual !== faixa.src) {
                musicaAudio.src = faixa.src;
            }
            aplicarVolumeMusica();
            if (!mudo && !pausado && volMusica > 0 && !document.hidden) {   // fase 98: fora do jogo não toca
                const prom = musicaAudio.play();
                if (prom && typeof prom.catch === 'function') {
                    prom.catch(() => { /* aguarda interação do usuário */ });
                }
            }
        }

        // some devagar, troca a música e volta (1,2 s para cada lado)
        let trocando = null;
        function trocarSuave() {
            if (!musicaAudio || !desbloqueado) return;
            if (trocando) clearInterval(trocando);
            trocando = setInterval(() => {
                fade = Math.max(0, fade - 0.1); aplicarVolumeMusica();
                if (fade > 0) return;
                clearInterval(trocando);
                tocarMusica();
                trocando = setInterval(() => { fade = Math.min(1, fade + 0.1); aplicarVolumeMusica(); if (fade >= 1) { clearInterval(trocando); trocando = null; } }, 120);
            }, 120);
            if (aoMudar) aoMudar();
        }

        function desbloquearAudio() {
            if (desbloqueado) return;
            desbloqueado = true;
            try { audio(); } catch {}
            if (!mudo && !pausado && volMusica > 0) {
                tocarMusica();
            }
        }

        // fase 98: o jogo saiu da tela (outro app, celular bloqueado, outra aba): a música e os efeitos param;
        // ao voltar, a música continua de onde estava
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                if (musicaAudio) musicaAudio.pause();
                if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
            } else if (desbloqueado) {
                if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
                tocarMusica();
            }
        });
        window.addEventListener('pagehide', () => { if (musicaAudio) musicaAudio.pause(); });

        // Tenta iniciar a música na primeira interação do jogador com a página
        ['click', 'keydown', 'touchstart'].forEach((ev) => {
            window.addEventListener(ev, desbloquearAudio, { once: true, passive: true });
        });

        function nota(freq, ini, dur, tipo = 'square', vol = 0.05) {
            if (document.hidden) return;   // fase 98: fora do jogo não toca efeito
            const c = audio();
            if (!c || mudo || pausado || volEfeitos <= 0) return;
            const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + ini;
            const ganhoReal = vol * (volEfeitos / 100);
            o.type = tipo;
            o.frequency.setValueAtTime(freq, t);
            g.gain.setValueAtTime(ganhoReal, t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            o.connect(g).connect(c.destination);
            o.start(t);
            o.stop(t + dur + 0.02);
        }

        const SONS = {
            arar: () => { nota(180, 0, 0.08, 'triangle', 0.09); nota(130, 0.06, 0.09, 'triangle', 0.07); },
            plantar: () => { nota(523, 0, 0.07); nota(784, 0.06, 0.1); },
            colher: () => { nota(523, 0, 0.06); nota(659, 0.06, 0.06); nota(784, 0.12, 0.12); },
            cuidar: () => { nota(880, 0, 0.06, 'triangle', 0.07); nota(1175, 0.05, 0.08, 'triangle', 0.06); },
            moeda: () => { nota(988, 0, 0.06); nota(1319, 0.06, 0.16); },
            construir: () => { nota(220, 0, 0.05, 'square', 0.05); nota(330, 0.05, 0.07, 'square', 0.05); },
            erro: () => { nota(170, 0, 0.12, 'sawtooth', 0.035); nota(120, 0.1, 0.16, 'sawtooth', 0.035); },
            festa: () => { [523, 659, 784, 1047].forEach((f, n) => nota(f, n * 0.09, 0.14)); },
            tiro: () => { nota(1400, 0, 0.04, 'square', 0.025); nota(900, 0.03, 0.05, 'square', 0.02); },   // fase 94
            et: () => { nota(330, 0, 0.07, 'sawtooth', 0.035); nota(165, 0.06, 0.12, 'sawtooth', 0.03); },
            bauTreme: () => { nota(140, 0, 0.05, 'square', 0.04); nota(120, 0.07, 0.05, 'square', 0.04); },   // o baú do tesouro
            bauAbre: () => { nota(392, 0, 0.08, 'triangle', 0.08); [784, 988, 1175, 1568].forEach((f, n) => nota(f, 0.08 + n * 0.07, 0.16)); }
        };

        return {
            tocar(nome) { if (!mudo && !pausado && SONS[nome]) { try { SONS[nome](); } catch { /* sem áudio */ } } },
            pausar(p) {
                pausado = p;
                aplicarVolumeMusica();
                if (musicaAudio) {
                    if (pausado) musicaAudio.pause();
                    else if (!mudo && volMusica > 0 && !document.hidden) musicaAudio.play().catch(() => {});
                }
            },
            alternar() {
                mudo = !mudo;
                store.set(LS.mudo, mudo ? '1' : '0');
                aplicarVolumeMusica();
                if (!mudo && volMusica > 0 && musicaAudio) {
                    musicaAudio.play().catch(() => {});
                }
                return mudo;
            },
            definirVolMusica(v) {
                volMusica = Math.max(0, Math.min(100, Number(v) || 0));
                store.set(LS.volMusica, String(volMusica));
                aplicarVolumeMusica();
                if (!mudo && !pausado && volMusica > 0 && musicaAudio && musicaAudio.paused) {
                    musicaAudio.play().catch(() => {});
                }
            },
            definirVolEfeitos(v) {
                volEfeitos = Math.max(0, Math.min(100, Number(v) || 0));
                store.set(LS.volEfeitos, String(volEfeitos));
            },
            // escolhe uma música da lista (n = null: a próxima; -1: a anterior)
            escolher(n) {
                faixaIdx = n == null ? (faixaIdx + 1) % FAIXAS.length : n === -1 ? (faixaIdx + FAIXAS.length - 1) % FAIXAS.length
                    : Math.max(0, Math.min(FAIXAS.length - 1, n));
                store.set('fazenda_faixa', String(faixaIdx));
                if (musicaAudio && desbloqueado) trocarSuave(); else if (aoMudar) aoMudar();
            },
            get tocando() { return !!musicaAudio && !musicaAudio.paused && !mudo && volMusica > 0; },
            get faixa() { return faixaDaVez(); },
            get indice() { return faixaIdx; },
            set aoMudar(fn) { aoMudar = fn; },
            desbloquear: desbloquearAudio,
            get mudo() { return mudo; },
            get volMusica() { return volMusica; },
            get volEfeitos() { return volEfeitos; },
            get faixas() { return FAIXAS; }
        };
    })();
    const SOM_DA_ACAO = { arar: 'arar', plantar: 'plantar', colher: 'colher', agora: 'colher', erva: 'cuidar', praga: 'cuidar', seco: 'cuidar' };

    /* ---------- Estado ---------- */
    let token = store.get(LS.token);
    let S = null;                 // último estado vindo do servidor
    let visita = null;            // fazenda do vizinho sendo visitada (null = em casa)
    let abaVizinhos = 'ranking';
    let abaLoja = 'sementes';
    let abaCeleiro = 'tudo';
    let ultimoAvisoDiario = Number(store.get(LS.diarioVisto)) || 0;
    let culturas = {};            // id -> cultura
    let offset = 0;               // relógio do servidor - relógio local (ms)
    let semente = store.get(LS.semente) || 'alface';
    let fila = Promise.resolve(); // ações em série para o estado nunca voltar no tempo
    let pendentes = 0;
    const pendentesPos = new Set();
    let painelAtual = null;
    let ultimoFoco = null;
    let voltaFazendeiro = null;

    const agora = () => Date.now() + offset;
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    function fmtTempo(ms) {
        const s = Math.max(0, Math.ceil(ms / 1000));
        const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
        if (d) return `${d}d ${h}h`;
        if (h) return `${h}h ${m}m`;
        if (m) return `${m}m ${ss}s`;
        return `${ss}s`;
    }

    function fmtDuracao(seg) {
        if (seg < 3600) return seg % 60 ? `${Math.floor(seg / 60)} min ${String(seg % 60).padStart(2, '0')} s` : `${Math.round(seg / 60)} min`;   // fase 131: 25 min 01 s
        if (seg < 86400) {
            const h = Math.floor(seg / 3600), m = Math.round((seg % 3600) / 60);
            return m ? `${h} h ${m} min` : `${h} h`;
        }
        return `${Math.round(seg / 86400)} dia`;
    }

    /* ---------- Terrenos: áreas da mata compradas para a fazenda crescer ---------- */
    const zonasDaTela = () => (visita ? visita.zonas : S && S.jogador.zonas) || 0;
    const direitaDaTela = () => (visita ? visita.direita : S && S.jogador.direita) || 0;   // fase 78: os terrenos da direita
    const zonasVenda = () => (S && S.zonas_venda) || [];
    const ehDireita = (z) => z.lado === 'direita';
    const ehIlha = (z) => z.lado === 'ilha';   // fase 106: os 3 da ilha (11 a 13)
    const zonaComprada = (z) => (ehIlha(z) ? z.n - 10 <= ((S && S.jogador.ilha_terrenos) || 0)
        : ehDireita(z) ? z.n - 7 <= ((S && S.jogador.direita) || 0) : z.n <= ((S && S.jogador.zonas) || 0));
    // o próximo de cada lado: o da fila (1 a 7), o da direita (8 a 10) e o da ilha (11 a 13)
    const ladoDe = (z) => (ehIlha(z) ? 'ilha' : ehDireita(z) ? 'direita' : 'fila');
    const proximaDoLado = (dir) => zonasVenda().find((z) => ladoDe(z) === (dir === true ? 'direita' : dir === false ? 'fila' : dir) && !zonaComprada(z)) || null;
    // os terrenos à venda agora (só na sua fazenda; vazio quando acabou ou o banco ainda não tem o SQL)
    // (a placa da direita só aparece no nível dela, ou depois de comprar o primeiro de lá: antes fica longe da fazenda)
    const proximasZonas = () => {
        if (!S || visita) return [];
        const dir = proximaDoLado(true), ilha = ilhaPode() ? proximaDoLado('ilha') : null;
        return [proximaDoLado(false), dir && (S.jogador.nivel >= dir.nivel || S.jogador.direita > 0) ? dir : null, ilha].filter(Boolean);
    };
    function atualizarTerreno() {
        cena.definirTerreno({ zonas: zonasDaTela(), direita: direitaDaTela(), ilha: visita ? 0 : (S && S.jogador.ilha_terrenos) || 0, venda: proximasZonas().map((z) => z.n) });
        // fase 125: na visita, o píer e o navio do vizinho (o servidor manda o nível, as peças e a pintura dele)
        const nv = visita && visita.navio;
        cena.definirPier(visita ? !!nv : !!(S && S.pier && S.pier.pronto));   // fase 61
        // fase 104: o navio atracado (o nível do barco, as peças e a pintura)
        if (cena.definirBarco) cena.definirBarco(visita
            ? (nv ? { nivel: nv.nivel || 1, pecas: nv.pecas || {}, visual: { casco: 'padrao', faixa: 'padrao', vela: 'padrao', bandeira: 'padrao', ...(nv.visual || {}) } } : null)
            : S && S.pier && S.pier.pronto ? { nivel: (S.mar && S.mar.barco && S.mar.barco.valor) || 1, pecas: pecasMar(), visual: visualBarco() } : null);
        atualizarIlha();   // fase 106
    }
    /* ---------- Estação e clima (vêm do servidor: o mesmo dia para todo mundo) ---------- */
    const NOME_ESTACAO = { primavera: 'primavera', verao: 'verão', outono: 'outono', inverno: 'inverno' };
    // o que cada clima faz (vale no servidor: fazenda_clima_em, tick e colheita)
    const CLIMA = {
        sol: { nome: 'Sol', efeito: 'a colheita rende +1 item.' },
        nublado: { nome: 'Nublado', efeito: 'nenhum problema novo aparece nos canteiros.' },
        // no inverno a chuva cai como neve (mesmo efeito)
        chuva: {
            get nome() { return S && S.estacao === 'inverno' ? 'Neve' : 'Chuva'; },
            get efeito() { return S && S.estacao === 'inverno' ? 'a neve rega o que está crescendo, nenhum canteiro seca.' : 'rega o que está crescendo, nenhum canteiro seca.'; }
        },
        calor: { nome: 'Onda de calor', efeito: 'a terra seca mais rápido: planta madura com seca murcha na metade do tempo, regue!' },
        vento: { nome: 'Ventania', efeito: 'espalha pragas pelos canteiros (e a turbina gira forte).' },
        // fase 77: por cima da chuva e da ventania (o clima de baixo continua valendo)
        tempestade: {
            get nome() { return S && S.estacao === 'inverno' ? 'Nevasca' : 'Tempestade'; },
            efeito: 'chuva forte com raios: rega tudo, mas um raio pode dar sobrecarga num painel solar ou numa turbina.'
        },
        furacao: { nome: 'Furacão', efeito: 'vento fortíssimo: espalha pragas, pode arrancar plantações e derrubar painéis e turbinas.' }
    };
    const ORDEM_ESTACOES = ['primavera', 'verao', 'outono', 'inverno'];
    const naEstacao = (e) => (e === 'primavera' ? 'na ' : 'no ') + NOME_ESTACAO[e];   // "na primavera", "no verão"
    // fase 121: a planta na estação boa dela rende um quarto a mais (no mínimo +1), como fazenda_bonus_estacao
    const bonusEstacao = (k) => (k && k.estacao_boa && S && k.estacao_boa === S.estacao ? Math.max(1, Math.round(k.rendimento * 0.25)) : 0);
    const plantasDaEstacao = (e) => (S.culturas || []).filter((k) => k.tipo === 'cultura' && k.estacao_boa === e && !k.so_dia);
    function htmlEfeitosEstacao(e) {
        const lista = plantasDaEstacao(e).filter((k) => k.nivel_min <= S.jogador.nivel);
        return `<span class="det"><span class="txt">Rendem mais ${naEstacao(e)}: ${lista.length ? lista.map((k) => `${itemDe(k, 16)} ${esc(k.nome.toLowerCase())}`).join(', ') : 'as plantas dos próximos níveis'}.</span></span>
            ${e === 'inverno' ? `<span class="det"><span class="txt">❄️ No frio, os bichos comem <b>1 ração a mais</b> por refeição.</span></span>` : ''}`;
    }
    const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const climaAgora = () => S && S.clima && (S.clima.agora || S.clima.hoje);
    // fase 77: o que aparece (a tempestade ou o furacão, enquanto durar; senão o clima de baixo)
    const climaVisto = () => {
        const e = S && S.clima && S.clima.extremo;
        return e && CLIMA[e] && (!S.clima.extremo_ate || Date.parse(S.clima.extremo_ate) > agora()) ? e : climaAgora();
    };
    // quanto falta para a estação e começar (0 = já é ela); 42 h cada, sempre na mesma ordem
    function faltaParaEstacao(e) {
        if (!S || !S.estacao_fim || e === S.estacao) return 0;
        const passos = (ORDEM_ESTACOES.indexOf(e) - ORDEM_ESTACOES.indexOf(S.estacao) + 4) % 4;
        return Date.parse(S.estacao_fim) - agora() + (passos - 1) * 42 * 3600e3;
    }
    const iconeClima = (c) => (c === 'nublado' ? 'nuvem' : CLIMA[c] ? c : 'sol');
    const daEstacao = (k) => !k.estacao || !S || k.estacao === S.estacao;
    let noiteMostrada = null, climaMostrado = null;   // para redesenhar o clima do topo quando vira o dia ou a noite (ou acaba a tempestade)
    function desenharClima() {
        if (!el.clima) return;
        if (S && S.estacao) cena.definirEstacao(S.estacao);
        const c = climaVisto();
        climaMostrado = c;
        el.clima.hidden = !CLIMA[c];
        if (!CLIMA[c]) return;
        el.clima.classList.toggle('extremo', c === 'tempestade' || c === 'furacao');
        const dia = A.faseDoDia(agora());
        noiteMostrada = dia.noite;
        // de noite "sol" vira céu limpo (só a lua); os outros climas aparecem ao lado dela
        const ceuLimpo = dia.noite && c === 'sol';
        el.clima.innerHTML = (dia.noite ? ico('lua', 22) : '') + (ceuLimpo ? '' : ico(iconeClima(c), 22)) +
            `<span>${dia.noite ? 'Noite · ' : ''}${ceuLimpo ? 'céu limpo' : CLIMA[c].nome}</span>`;
        const prox = CLIMA[S.clima.proximo || S.clima.amanha];
        const ate = c !== climaAgora() ? S.clima.extremo_ate : S.clima.ate;
        el.clima.title = `${dia.noite ? `Noite até ${hora(dia.fim)}. ` : `Dia até ${hora(dia.fim)}. `}${CLIMA[c].nome}${ate ? ' até ' + hora(ate) : ''}: ${CLIMA[c].efeito}${prox ? ' Depois: ' + prox.nome.toLowerCase() + '.' : ''} Toque para ver a tela do clima.`;
        cena.definirClima(visita ? null : c);   // (fase 77: a tempestade e o furacão também)
    }
    function descreverClima() {
        const c = climaVisto();
        if (!CLIMA[c]) return;
        const prox = S.clima.proximo || S.clima.amanha;
        const fimEst = S.estacao_fim ? Date.parse(S.estacao_fim) - agora() : 0;
        const dia = A.faseDoDia(agora());
        mostrarStatus((dia.noite
            ? `${ico('lua', 18)} <b>Noite</b> até ${hora(dia.fim)}: o painel solar descansa e as luzes acendem. `
            : `${ico('sol', 18)} <b>Dia</b> até ${hora(dia.fim)}. `) +
            `${ico(iconeClima(c), 18)} <b>${CLIMA[c].nome}</b>${S.clima.ate ? ' até ' + hora(S.clima.ate) : ''}: ${CLIMA[c].efeito}` +
            (CLIMA[prox] ? ` Depois: ${ico(iconeClima(prox), 16)} ${CLIMA[prox].nome.toLowerCase()}.` : '') +
            (S.estacao ? ` É ${NOME_ESTACAO[S.estacao]}${fimEst > 0 && S.estacao_proxima ? `, vira ${NOME_ESTACAO[S.estacao_proxima]} em ${fmtTempo(fimEst)}` : ''}.` : ''));
    }

    /* ---------- Fase 77: a tela do clima ----------
       O clima de agora, as próximas 24 h e as chances de cada clima na estação (fazenda_clima_info, igual
       para todo mundo), o que cada um faz e a tempestade e o furacão. Os ⚡/h são os de fazenda_gera_em. */
    const GERA_CLIMA = { sol: [12, 8], calor: [14, 5], nublado: [5, 10], chuva: [3, 14], vento: [10, 30], tempestade: [2, 20], furacao: [3, 40] };
    const PLANTA_CLIMA = {
        sol: '+1 item em cada colheita.',
        nublado: 'nenhum problema novo aparece nos canteiros.',
        chuva: 'rega tudo: nenhum canteiro seca.',
        calor: 'a terra seca mais rápido (metade dos problemas vira seca).',
        vento: 'espalha pragas (metade dos problemas vira praga).',
        tempestade: 'rega tudo como a chuva, mas cai raio nos geradores.',
        furacao: 'espalha pragas, arranca plantações e derruba geradores.'
    };
    let climaInfo = null, climaInfoEm = 0;
    async function carregarClimaInfo() {
        try {
            climaInfo = await rpc('fazenda_clima_info', {});
            climaInfoEm = Date.now();
            if (painelAtual === 'clima') abrirPainel('clima', true);
        } catch (e) { /* sem a previsão longa, a tela mostra o resto */ }
    }
    const regrasExtremo = () => (climaInfo && climaInfo.regras) || { tempestade: 4, furacao: 6, chance: 250, nivel: 5, conserto_pct: 20, eletricista_min: [60, 40, 25, 15, 10] };
    const pctTexto = (v) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString('pt-BR') + '%';
    function htmlClima() {
        const c = climaVisto(), base = climaAgora(), dia = A.faseDoDia(agora()), r = regrasExtremo();
        const extremo = c === 'tempestade' || c === 'furacao', ate = extremo ? S.clima.extremo_ate : S.clima.ate;
        const fimEst = S.estacao_fim ? Date.parse(S.estacao_fim) - agora() : 0;
        const tab = climaInfo && climaInfo.tabela && climaInfo.tabela[S.estacao];
        // quanto do dia cada clima ocupa nesta estação (a tempestade sai da chuva; o furacão, da ventania)
        const pct = (k) => !tab ? null : k === 'tempestade' ? (tab.chuva || 0) / r.tempestade : k === 'furacao' ? (tab.vento || 0) / r.furacao
            : k === 'chuva' ? (tab.chuva || 0) * (1 - 1 / r.tempestade) : k === 'vento' ? (tab.vento || 0) * (1 - 1 / r.furacao) : tab[k] || 0;
        const lista = ((climaInfo && climaInfo.lista) || []).filter((p, i, l) => !l[i + 1] || Date.parse(l[i + 1].de) > agora());
        const faixa = lista.length ? `<h3 class="secao-titulo">Próximas 24 horas</h3><div class="clima-faixa">${lista.map((p, i) => {
            const k = CLIMA[p.extremo] ? p.extremo : p.clima;
            return `<div class="${p.extremo ? 'extremo' : ''}"><small>${i === 0 ? 'agora' : hora(p.de)}</small>${ico(iconeClima(k), 26)}<span>${CLIMA[k] ? esc(CLIMA[k].nome) : esc(k)}</span></div>`;
        }).join('')}</div>` : '<p class="det">Buscando a previsão das próximas horas…</p>';
        const cartao = (k) => {
            const [sol, tur] = GERA_CLIMA[k], v = pct(k);
            return `<div class="item${k === c ? ' selecionada' : ''}"><span class="ico">${ico(iconeClima(k), 34)}</span>
                <span><span class="nome">${esc(CLIMA[k].nome)}${k === c ? ' <small>(agora)</small>' : ''}</span>
                    <span class="det"><span class="txt">Canteiros: ${PLANTA_CLIMA[k]}</span></span>
                    <span class="det"><span>${A.htmlItem('painel_solar', 16)} ${sol} ⚡/h de dia</span><span>${A.htmlItem('turbina', 16)} ${tur} ⚡/h</span>${v != null ? `<span>${pctTexto(v)} do dia ${naEstacao(S.estacao)}</span>` : ''}</span></span>
            </div>`;
        };
        const parados = (S.construcoes || []).filter((k) => k.sobrecarga_em).length, eletr = meuAjudante('eletricista');
        const minE = (n) => r.eletricista_min[Math.min(n, 5) - 1];
        const ini = Math.max(0, ORDEM_ESTACOES.indexOf(S.estacao));
        const estacoes = ORDEM_ESTACOES.slice(ini).concat(ORDEM_ESTACOES.slice(0, ini)).map((e) => {
            const t = climaInfo && climaInfo.tabela && climaInfo.tabela[e], falta = faltaParaEstacao(e);
            const semente = (S.culturas || []).find((k) => k.estacao === e && k.tipo === 'cultura');
            return `<div class="item${e === S.estacao ? ' selecionada' : ''}"><span class="ico">${semente ? itemDe(semente, 34) : ico('sol', 30)}</span>
                <span><span class="nome">${NOME_ESTACAO[e][0].toUpperCase() + NOME_ESTACAO[e].slice(1)}${e === S.estacao ? ` <small>(agora${fimEst > 0 ? `, acaba em ${fmtTempo(fimEst)}` : ''})</small>` : ` <small>(em ${fmtTempo(falta)})</small>`}</span>
                    <span class="det">${t ? Object.entries(t).sort((a, b) => b[1] - a[1]).map(([k, p]) => `<span>${ico(iconeClima(k), 14)} ${p}%</span>`).join('') : ''}</span>
                    ${semente ? `<span class="det"><span>Semente da estação: ${esc(semente.nome.toLowerCase())}</span></span>` : ''}
                    ${htmlEfeitosEstacao(e)}</span>
            </div>`;
        }).join('');
        return `<div class="clima-agora${extremo ? ' extremo' : ''}">${ico(iconeClima(c), 56)}<div>
                <b>${esc(CLIMA[c].nome)}</b><small>${ate ? `até ${hora(ate)}` : ''}${extremo ? ` · por cima ${base === 'vento' ? 'da ventania' : S.estacao === 'inverno' ? 'da neve' : 'da chuva'}` : ''}</small>
                <p>${CLIMA[c].efeito[0].toUpperCase() + CLIMA[c].efeito.slice(1)}</p></div></div>
            <p class="det"><span class="txt">${dia.noite ? `${ico('lua', 14)} <b>Noite</b> até ${hora(dia.fim)}: o painel solar não gera e as luzes acendem.` : `${ico('sol', 14)} <b>Dia</b> até ${hora(dia.fim)}.`}
                Dia e noite se revezam a cada 2 horas. É ${NOME_ESTACAO[S.estacao]}${fimEst > 0 && S.estacao_proxima ? `; vira ${NOME_ESTACAO[S.estacao_proxima]} em ${fmtTempo(fimEst)}` : ''}.</span></p>
            ${faixa}
            <h3 class="secao-titulo">Tempestade e furacão</h3>
            <div class="oficina-conta">
                <span>${ico('tempestade', 16)} <b>Tempestade</b>: 1 a cada ${r.tempestade} chuvas vira tempestade (no inverno, nevasca).</span>
                <span>${ico('furacao', 16)} <b>Furacão</b>: 1 a cada ${r.furacao} ventanias vira furacão.</span>
            </div>
            <ul class="clima-regras">
                <li><b>O que pode acontecer:</b> um painel solar ou uma turbina para de gerar (é raro: 1 em ${r.chance}). No furacão, um canteiro pode ser arrancado; a estufa elétrica protege os de perto.</li>
                <li><b>Como arrumar:</b> toque no gerador parado (custa ${r.conserto_pct}% do preço) ou deixe com o <b>eletricista</b>, que arruma sozinho${eletr ? ` (o seu leva ${minE(eletr.nivel)} min)` : ''}.</li>
                ${S.jogador.nivel < r.nivel ? `<li>Até o nível ${r.nivel - 1}, nada estraga.</li>` : ''}
            </ul>
            ${parados ? `<p class="aviso">${ico('raio', 14)} Agora: ${parados === 1 ? '1 gerador em sobrecarga' : `${parados} geradores em sobrecarga`}. Toque nele na fazenda para consertar.</p>` : ''}
            <h3 class="secao-titulo">O que cada clima faz</h3>
            <div class="lista">${['sol', 'nublado', 'chuva', 'calor', 'vento', 'tempestade', 'furacao'].map(cartao).join('')}</div>
            <p class="det"><span class="txt"><b>Calmaria</b>: em alguns pedaços sem chuva e sem ventania o vento para, e a turbina cai para 3 ⚡/h. O reator dá 700 ⚡/h com qualquer tempo (500 na onda de calor).</span></p>
            <h3 class="secao-titulo">Estações (42 horas cada)</h3>
            <div class="lista">${estacoes}</div>
            <div class="rodape-painel"><span></span><button type="button" class="botao verde" data-fechar>Entendi</button></div>`;
    }

    // fase 77: gerador em sobrecarga (o raio ou o furacão): parado até o conserto
    let consertoAlvo = null;
    const custoConserto = (c) => Math.ceil(((tipoItem(c.tipo) || {}).custo || 0) * regrasExtremo().conserto_pct / 100);
    function htmlConserto() {
        const c = consertoAlvo && (S.construcoes || []).find((k) => k.x === consertoAlvo.x && k.y === consertoAlvo.y);
        if (!c || !c.sobrecarga_em) return `<p class="vazio-msg">Esse gerador já está funcionando.</p><div class="rodape-painel"><span></span><button type="button" class="botao verde" data-fechar>Ok</button></div>`;
        const it = tipoItem(c.tipo) || { nome: c.tipo }, custo = custoConserto(c), eletr = meuAjudante('eletricista');
        const fem = it.efeito === 'eolica', min = eletr && regrasExtremo().eletricista_min[Math.min(eletr.nivel, 5) - 1];
        return `<div class="visita-topo">${A.htmlItem(c.tipo, 56)}<div><b>${esc(it.nome)}</b><small>em sobrecarga desde ${hora(c.sobrecarga_em)}</small></div></div>
            <p class="fala">${ico('tempestade', 16)} Um raio (ou o vento do furacão) deu sobrecarga: ${fem ? 'a turbina' : 'o painel'} parou de gerar energia até ser consertad${fem ? 'a' : 'o'}.</p>
            <p class="det"><span class="txt">${eletr ? `O <b>eletricista</b> (nível ${eletr.nivel}) conserta sozinho ${min} min depois do raio, lá pelas ${hora(Date.parse(c.sobrecarga_em) + min * 60000)}.` : 'Com o <b>eletricista</b> (Loja → Ajudantes), os geradores se consertam sozinhos.'}</span></p>
            <div class="rodape-painel">
                <button type="button" class="botao creme" data-fechar>Agora não</button>
                <button type="button" class="botao verde" data-consertar${S.jogador.moedas >= custo ? '' : ' disabled'}>Consertar por ${moeda(custo)}</button>
            </div>`;
    }
    function consertar() {
        const c = consertoAlvo && (S.construcoes || []).find((k) => k.x === consertoAlvo.x && k.y === consertoAlvo.y);
        fecharPainel();
        if (!c || !c.sobrecarga_em) return;
        const nome = esc(((tipoItem(c.tipo) || {}).nome || c.tipo));
        enfileirar([], async () => {
            const r = await rpc('fazenda_consertar', { p_token: token, p_x: c.x, p_y: c.y });
            som.tocar('moeda');
            toast(`${A.htmlItem(c.tipo, 20)} ${nome} ${(tipoItem(c.tipo) || {}).efeito === 'eolica' ? 'consertada' : 'consertado'}: voltou a gerar energia (−${r.pagou} ${ico('moeda', 14)}).`);
            aplicarEstado(r.estado);
        });
    }
    // fase 77: o que a tempestade e o furacão fizeram (o servidor manda uma vez só)
    function avisarClima(estado) {
        const ev = estado.clima_eventos || [];
        if (!ev.length) return;
        const no = (id) => (id === 'turbina' ? 'na sua turbina' : 'no seu painel solar'), o = (id) => (id === 'turbina' ? 'a sua turbina' : 'o seu painel solar');
        const sobre = ev.filter((e) => e.evento === 'sobrecarga'), arr = ev.filter((e) => e.evento === 'arrancou'), cons = ev.filter((e) => e.evento === 'consertou');
        if (sobre.length) {
            som.tocar('erro');
            const raio = sobre.filter((e) => e.clima !== 'furacao').length, um = sobre[0];
            toast(`${ico(raio ? 'tempestade' : 'furacao', 18)} ${sobre.length === 1 ? (raio ? `Um raio caiu ${no(um.item)}` : `O furacão derrubou ${o(um.item)}`) : `${raio ? 'Os raios e o vento' : 'O furacão'} deram sobrecarga em ${sobre.length} geradores`}: ${sobre.length === 1 ? 'parou' : 'pararam'} de gerar energia. ${meuAjudante('eletricista') ? 'O eletricista já vai consertar (ou toque para consertar agora).' : 'Toque no gerador para consertar.'}`, undefined, 'importante');
        }
        if (arr.length) {
            const k = culturas[arr[0].item];
            toast(`${ico('furacao', 18)} O furacão arrancou ${arr.length === 1 ? `a plantação de ${esc(k ? k.nome.toLowerCase() : 'um canteiro')}` : `${arr.length} plantações`}: o canteiro ficou arado, pronto para plantar de novo. A estufa elétrica protege os canteiros em volta dela.`, undefined, 'importante');
        }
        if (cons.length) toast(`${ico('raio', 16)} O eletricista consertou ${cons.length === 1 ? o(cons[0].item) : `${cons.length} geradores`}: ${cons.length === 1 ? 'voltou' : 'voltaram'} a gerar energia.`);
    }

    /* ---------- Energia (nível 16+) ----------
       Geradores enchem as baterias; máquinas elétricas gastam ao trabalhar. O servidor
       manda a carga e quanto entra por hora; aqui só se adianta o que entrou desde então. */
    let energiaEm = 0;
    const eletrico = (c) => (tipoItem(c.tipo) || {}).categoria === 'energia';
    const temEletrico = () => !visita && !!S && !!S.energia && (S.construcoes || []).some(eletrico);
    // fase 48: a calmaria (sem vento a turbina cai para 3 ⚡/h): agora até quando, ou a próxima
    function textoVento() {
        const v = S && S.energia && S.energia.vento;
        if (!v || !(S.construcoes || []).some((c) => c.tipo === 'turbina')) return '';
        if (v.calmo) return ` <b>Calmaria</b> até ${hora(v.muda_em)}: sem vento, a turbina gera só 3 ⚡/h.`;
        return v.proxima ? ` Próxima calmaria às ${hora(v.proxima)}.` : '';
    }
    function cargaAgora() {
        const en = S && S.energia;
        if (!en) return 0;
        // (pode cair: à noite, sem sol, os alarmes gastam 5 ⚡ por hora cada e as luzes 1 cada)
        return Math.max(0, Math.min(en.capacidade, Number(en.carga) + Number(en.por_hora) * Math.max(0, agora() - energiaEm) / 3600000));
    }
    function desenharEnergia() {
        if (!el.energia) return;
        const mostra = temEletrico();
        el.energia.hidden = !mostra;
        cena.definirLuzes(!mostra || cargaAgora() >= 1);   // fase 81: bateria zerada, as luzes das casas e os lampiões apagam
        if (!mostra) return;
        const c = Math.floor(cargaAgora()), cap = S.energia.capacidade;
        cena.definirEnergia(cap ? c / cap : 0);
        const conta = S.energia.conta;   // fase 75: o saldo da conta (▲ sobra, ▼ falta)
        const sinal = conta && conta.gasta > 0 ? `<i class="saldo-energia ${conta.saldo >= 0 ? 'sobra' : 'falta'}" style="font-style:normal;font-size:10px;margin-left:2px;color:${conta.saldo >= 0 ? '#3e8948' : '#c34b35'}">${conta.saldo >= 0 ? '▲' : '▼'}</i>` : '';
        el.energia.innerHTML = `${ico('raio', 16)}<b>${c}</b><small>/${cap}</small>${sinal}`;
        el.energia.classList.toggle('vazia', c < 5);
        el.energia.title = `Energia: ${c} de ${cap} ⚡${conta ? ` · gera ${conta.gera}/h, gasta até ${conta.gasta}/h` : ''}`;
    }
    function descreverEnergia() {
        if (!temEletrico()) return;
        if (!painelAtual) abrirPainel('energia');
        const ph = Math.round(Number(S.energia.por_hora));
        const temSol = (S.construcoes || []).some((c) => c.tipo === 'painel_solar');
        const dia = A.faseDoDia(agora());
        mostrarStatus(`${ico('raio', 18)} <b>Energia</b>: ${Math.floor(cargaAgora())} de ${S.energia.capacidade} ⚡. ` +
            (ph > 0 ? `Entrando ${ph} ⚡/h agora.` : ph < 0 ? `Saindo ${-ph} ⚡/h agora (cada alarme gasta 5 ⚡/h e, de noite, cada luz de casa e lampião 1 ⚡/h)${temSol && dia.noite ? `; o painel solar volta a gerar às ${hora(dia.fim)}` : ''}.` : `Nada entrando agora${temSol && dia.noite ? ` (é noite no jogo: o painel solar volta a gerar às ${hora(dia.fim)})` : ''}.`) +
            textoVento() +
            ' Baterias guardam mais; as máquinas elétricas gastam ao trabalhar.');
    }
    // Energia e máquinas: o que você tem, quanto gera e gasta, e o que vem nos próximos níveis
    function htmlEnergia() {
        const itens = (S.itens || []).filter((i) => i.categoria === 'energia').sort((a, b) => a.nivel_min - b.nivel_min);
        const tenho = (id) => (S.construcoes || []).filter((c) => c.tipo === id).length;
        const gera = new Set(['solar', 'eolica', 'biomassa', 'hidro', 'reator']), guarda = new Set(['bateria']);
        const linha = (i) => {
            const n = tenho(i.id), trava = i.nivel_min > S.jogador.nivel;
            return `<div class="item${trava ? ' travado' : ''}">
                <span class="ico">${trava ? ico('cadeado', 26) : A.htmlItem(i.id, 40)}</span>
                <span><span class="nome">${esc(i.nome)}${n ? ` <small>(você tem ${n})</small>` : ''}</span>
                    <span class="det"><span>${esc(i.descricao || '')}</span></span>
                    <span class="det"><span>Nível ${i.nivel_min} · ${moeda(i.custo)}${i.limite ? ` · até ${i.limite}` : ''}</span></span></span>
            </div>`;
        };
        const grupo = (titulo, lista) => lista.length ? `<h3 class="secao-titulo">${titulo}</h3><div class="lista">${lista.map(linha).join('')}</div>` : '';
        const en = S.energia || {}, carga = Math.floor(cargaAgora()), cap = en.capacidade || 50;
        return `
            ${temEletrico() ? htmlContaEnergia(en.conta) : ''}
            ${(S.construcoes || []).some((k) => k.sobrecarga_em) ? `<p class="aviso">${ico('tempestade', 14)} ${(S.construcoes || []).filter((k) => k.sobrecarga_em).length} gerador(es) em sobrecarga por raio ou furacão: parados até o conserto. Toque neles na fazenda.</p>` : ''}
            ${temEletrico() ? `<p>${ico('raio', 16)} Agora: <b>${carga}</b> de ${cap} ⚡ · entrando <b>${Math.round(Number(en.por_hora) || 0)}</b> ⚡ por hora.${textoVento()}</p>
                <p class="det">Bateria cheia: o que sobrar do sol, do vento e do reator é vendido sozinho, 1 ${ico('moeda', 12)} a cada 5 ⚡.</p>
                <span class="estoque-barra"><i style="width:${Math.round(carga / cap * 100)}%"></i></span>
                ${precoEnergiaDiamantes() > 0 ? `<p class="det">Com pressa? ${botaoDiamante('energia', precoEnergiaDiamantes(), 'Encher agora')} O <b>eletricista</b> (Loja → Ajudantes) faz tudo gastar menos.</p>` : ''}` : ''}
            <p class="aviso">Do nível 16 em diante a fazenda vira indústria: <b>geradores</b> enchem as <b>baterias</b>, e as <b>máquinas elétricas</b> gastam essa energia para trabalhar sozinhas por você. Sem energia elas só param; o resto da fazenda continua igual.</p>
            ${grupo('Geram energia', itens.filter((i) => gera.has(i.efeito)))}
            ${grupo('Guardam energia', itens.filter((i) => guarda.has(i.efeito)))}
            ${grupo('Trabalham por você (gastam energia)', itens.filter((i) => !gera.has(i.efeito) && !guarda.has(i.efeito)))}
            <div class="rodape-painel"><span></span><button type="button" class="botao verde" data-fechar>Entendi</button></div>`;
    }

    /* ---------- Fase 75: a conta da energia, como no Cities: Skylines ----------
       O servidor manda quanto a fazenda gera em média por hora e quanto gasta no máximo por hora, com tudo
       trabalhando sem parar (estado.energia.conta). */
    const NOME_GASTO = { oficinas: 'Oficinas na rede (puxar e entregar)', triturador: 'Triturador', robo_colheita: 'Robôs de colheita',
        bau: 'Baús', aspersor: 'Aspersores', estufa: 'Estufas', alarme: 'Alarmes (5 ⚡/h cada)', luzes: 'Luzes de noite (casas e lampiões)' };
    // fase 78: quantos geradores ainda cabem agora (o limite de cada um no seu nível)
    function dicaGeradores() {
        const sobra = ['painel_solar', 'turbina', 'gerador_bio', 'hidreletrica', 'reator'].map((id) => tipoItem(id)).filter((it) => it && it.nivel_min <= S.jogador.nivel && it.limite)
            .map((it) => [it, it.limite - quantosTem(it)]).filter(([, n]) => n > 0);
        return sobra.length ? `. Ainda cabem: ${sobra.map(([it, n]) => `${n} ${esc(it.nome.toLowerCase())}`).join(', ')}` : '';
    }
    function htmlContaEnergia(c) {
        if (!c) return '';
        const maior = Math.max(c.gera, c.gasta, 1), saldo = c.saldo;
        const barra = (v, cor) => `<span class="estoque-barra" style="--cor:${cor}"><i style="width:${Math.round(v / maior * 100)}%;background:${cor}"></i></span>`;
        const nome = (t) => NOME_GASTO[t] || ((tipoItem(t) || {}).nome || t);
        const lista = (l, sinal) => (l || []).map((k) => `<span>${esc(nome(k.tipo))}${k.n ? ` (${k.n})` : ''}: ${sinal}${k.h} ⚡/h</span>`).join('');
        return `<h3 class="secao-titulo">A conta da energia</h3>
            <p>Gera em média <b style="color:#3e8948">${c.gera} ⚡/h</b></p>${barra(c.gera, '#5fae4a')}
            <p class="det">${lista(c.gera_itens, '+') || '<span>Nenhum gerador ainda.</span>'}</p>
            <p>Gasta no máximo <b style="color:#c34b35">${c.gasta} ⚡/h</b>${c.desconto ? ` <small>(já com ${c.desconto}% de desconto${meuAjudante('eletricista') ? ', com o eletricista' : ''})</small>` : ''}</p>${barra(c.gasta, '#d9654a')}
            <p class="det">${lista(c.gasta_itens, '−') || '<span>Nada gastando ainda.</span>'}</p>
            <p class="${saldo >= 0 ? 'det' : 'aviso'}"><b>${saldo >= 0 ? `Sobram ${saldo} ⚡/h` : `Faltam ${-saldo} ⚡/h`}</b> com tudo trabalhando sem parar.
                ${saldo < 0 ? `Construa mais painéis, turbinas e geradores a biomassa (o limite deles sobe quase todo nível até o 29), a <b>usina hidrelétrica</b> (do nível 20) ou o reator (do 25; o 2º no 40)${dicaGeradores()}, ou contrate e evolua o <b>eletricista</b>.` : 'No dia a dia gasta menos: as máquinas só trabalham quando tem o que fazer.'}</p>`;
    }

    function alternarGerador(c) {
        const ligar = !c.iniciado_em;
        if (ligar && naCeleiro('milho') - reservaDe('milho') < 1) return toast(ERROS.sem_milho, 'erro');
        c.iniciado_em = ligar ? new Date(agora()).toISOString() : null;   // a fumaça aparece na hora
        som.tocar('construir');
        enfileirar([], async () => {
            const r = await rpc('fazenda_gerador', { p_token: token, p_x: c.x, p_y: c.y });
            aplicarEstado(r.estado);
            toast(r.ligado ? `${A.htmlItem(c.tipo, 20)} Gerador ligado: 1 milho a cada 30 min vira 25 ⚡.` : `${A.htmlItem(c.tipo, 20)} Gerador desligado.`);
            descreverConstrucao(c.x, c.y);
        });
    }
    // estufa elétrica: semente de outra estação só cresce no alcance dela
    const temEstufa = () => !!S && (S.construcoes || []).some((m) => (tipoItem(m.tipo) || {}).efeito === 'estufa');
    const naEstufa = (c) => !!c && (S.construcoes || []).some((m) => {
        const it = tipoItem(m.tipo);
        return it && it.efeito === 'estufa' && Math.abs(m.x - c.x) <= it.raio && Math.abs(m.y - c.y) <= it.raio;
    });
    // fase 115: a flor de um dia só (a Viih): só no 25/01 e enquanto restar das 25 do ano (fase 131)
    const diaDaFlor = (k) => !k.so_dia || (S && S.dia_especial === 'namorados' && (S.viih_restam || 0) > 0);
    // fase 131: quantos dias faltam para o próximo 25/01 (no horário de Brasília)
    function diasAte2501() {
        const [a, m, d] = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).split('-').map(Number);
        const hoje = Date.UTC(a, m - 1, d);
        let alvo = Date.UTC(a, 0, 25);
        if (alvo < hoje) alvo = Date.UTC(a + 1, 0, 25);
        return Math.round((alvo - hoje) / 86400000);
    }
    // fase 131: a Viih só aparece na loja no dia e quando faltam menos de 30 dias para o 25/01
    const naLojaAgora = (k) => !k.so_dia || (S && S.dia_especial === 'namorados') || diasAte2501() < 30;
    const podeEscolher = (k) => (daEstacao(k) || temEstufa()) && diaDaFlor(k);

    /* ---------- Convites: link ?convite=CODIGO; quem entra e quem chamou ganham moedas ----------
       O código chega pelo link e fica guardado até a pessoa criar a fazenda (o link some da
       barra de endereço). Os valores do prêmio vêm do servidor (estado.convites.premio). */
    let conviteDoLink = false;
    try {
        const url = new URL(location.href);
        const cod = (url.searchParams.get('convite') || '').trim().toUpperCase();
        if (/^[A-Z0-9]{6}$/.test(cod)) { store.set(LS.convite, cod); conviteDoLink = true; }
        if (url.searchParams.has('convite')) {
            url.searchParams.delete('convite');
            history.replaceState(null, '', url.pathname + url.search + url.hash);
        }
    } catch { /* ignora */ }
    // volta do Mercado Pago: fazenda.html?compra=ID (mais os parâmetros dele, que saem da barra de endereço)
    let compraDoLink = null;
    try {
        const url = new URL(location.href);
        const id = url.searchParams.get('compra') || '';
        if (/^[0-9a-f-]{36}$/i.test(id)) compraDoLink = id;
        if (url.searchParams.has('compra')) {
            ['compra', 'collection_id', 'collection_status', 'payment_id', 'status', 'external_reference', 'payment_type',
                'merchant_order_id', 'preference_id', 'site_id', 'processing_mode', 'merchant_account_id'].forEach((k) => url.searchParams.delete(k));
            history.replaceState(null, '', url.pathname + url.search + url.hash);
        }
    } catch { /* ignora */ }
    const linkConvite = () => (S && S.convites && S.convites.codigo
        ? `${location.origin}${location.pathname}?convite=${S.convites.codigo}` : '');
    const premioConvite = () => (S && S.convites && S.convites.premio) || { amigo: 200, dono: 300 };
    const textoConvite = () => `Vem jogar a Fazendinha Secreta comigo! 🌻 Entrando pelo meu link você ganha ${premioConvite().amigo} moedas de presente: ${linkConvite()}`;
    async function compartilharConvite() {
        const link = linkConvite();
        if (!link) return;
        if (navigator.share) {
            try {
                await navigator.share({ title: 'Fazendinha Secreta', text: textoConvite().replace(link, '').trim(), url: link });
                return;
            } catch (e) {
                if (e && e.name === 'AbortError') return;   // a pessoa fechou o menu de compartilhar
            }
        }
        copiarConvite();
    }
    async function copiarConvite() {
        if (await copiarTexto(textoConvite())) toast('Convite copiado! Cole no WhatsApp ou onde quiser.');
        else toast('Não deu para copiar. Segure no link para copiar.', 'erro');
    }
    // copia para a área de transferência; se o navegador negar o jeito novo, tenta o antigo
    async function copiarTexto(txt) {
        try {
            await navigator.clipboard.writeText(txt);
            return true;
        } catch {
            const t = document.createElement('textarea');
            t.value = txt;
            t.setAttribute('readonly', '');
            t.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
            document.body.appendChild(t);
            t.select();
            let ok = false;
            try { ok = document.execCommand('copy'); } catch { /* sem jeito */ }
            t.remove();
            return ok;
        }
    }
    function htmlConvite() {
        const link = linkConvite();
        if (!link) return '';
        const p = premioConvite(), total = S.convites.total || 0;
        return `<h3 class="secao-titulo">Convide amigos</h3>
            <p>Quem criar uma fazenda pelo seu link ganha <b>${p.amigo}</b> ${ico('moeda', 14)}, e você ganha <b>${p.dono}</b> ${ico('moeda', 14)}.</p>
            <div class="codigo-box convite-box"><code>${esc(link)}</code></div>
            <p class="convite-botoes">
                ${navigator.share ? '<button type="button" class="botao verde" data-convite-compartilhar>Compartilhar</button>'
                    : `<a class="botao verde" href="https://wa.me/?text=${encodeURIComponent(textoConvite())}" target="_blank" rel="noopener">Mandar no WhatsApp</a>`}
                <button type="button" class="botao creme" data-convite-copiar>Copiar convite</button>
            </p>
            <p class="det">${total ? `${total} amigo(s) já entraram pelo seu convite.` : 'Ninguém entrou pelo seu convite ainda: chama a galera!'}</p>`;
    }
    // amigos que entraram pelo seu link desde a última vez (o servidor manda uma vez só)
    function avisarConvites(estado) {
        const novos = (estado.convites && estado.convites.novos) || [];
        if (!novos.length) return;
        const com = novos.filter((n) => n.premiado), sem = novos.filter((n) => !n.premiado);
        const nomes = (l) => l.map((n) => esc(n.apelido)).join(', ');
        if (com.length) toast(`${ico('coracao', 16)} ${nomes(com)} entrou pelo seu convite: +${com.length * premioConvite().dono} ${ico('moeda', 14)}!`, 'festa', 'importante');
        if (sem.length) toast(`${ico('coracao', 16)} ${nomes(sem)} entrou pelo seu convite (os prêmios de hoje já acabaram, volta amanhã).`, undefined, 'importante');
    }
    // tela de entrada aberta por um convite: mostra de quem é e o presente
    async function mostrarFaixaConvite() {
        const cod = store.get(LS.convite);
        if (!cod || !el.conviteFaixa) return;
        try {
            const info = await rpc('fazenda_convite_info', { p_codigo: cod });
            if (!info) { store.del(LS.convite); return; }
            el.conviteFaixa.innerHTML = `${ico('coracao', 16)} <b>${esc(info.apelido)}</b> te convidou! Crie sua fazenda e ganhe <b>${info.moedas}</b> ${ico('moeda', 14)} de presente.`;
            el.conviteFaixa.hidden = false;
        } catch { /* sem faixa, sem problema */ }
    }

    /* ---------- O lago (terreno 3): o Bira enche o cesto, 1 peixe a cada 30 min ----------
       O servidor manda desde quando o cesto enche, o ritmo, o máximo e as chances. */
    function infoLago() {
        const l = S && S.lago;
        if (!l || !l.desde) return null;
        const passou = agora() - Date.parse(l.desde), passo = l.intervalo * 1000;
        const prontos = Math.max(0, Math.min(l.max, Math.floor(passou / passo)));
        return { ...l, prontos, proximo: prontos >= l.max ? 0 : (prontos + 1) * passo - passou };
    }
    function atualizarLago() {
        const i = !visita && infoLago();
        cena.definirLago(i ? { prontos: i.prontos, max: i.max } : null);
    }
    function descreverLago() {
        const i = infoLago();
        const peixinho = spr(A.cultura('lambari').item, 22);
        if (!i) return mostrarStatus(visita ? `${peixinho} O lago do vizinho.` : `${peixinho} O lago do Vale do sudeste: compre esse terreno e o Bira pesca para você.`);
        const chico = (i.peixes || []).find((p) => p.id === 'velho_chico');
        mostrarStatus(`${peixinho} <b>Bira, o pescador</b>: ` + (i.prontos
            ? `${i.prontos} peixe(s) no cesto${i.prontos >= i.max ? ' (cheio!)' : ''}. Toque para pegar.`
            : `o cesto está vazio; o próximo peixe sai em ${fmtTempo(i.proximo)}.`) +
            (chico ? ` Chance do lendário Peixe do Velho Chico: ${chico.chance}%.` : ''));
    }
    function pescar() {
        const i = infoLago();
        if (!i || !i.prontos) return descreverLago();
        cena.definirLago({ prontos: 0, max: i.max });   // o balão some na hora
        som.tocar('colher');
        enfileirar([], async () => {
            const r = await rpc('fazenda_pescar', { p_token: token });
            aplicarEstado(r.estado);
            const lista = Object.entries(r.peixes || {})
                .sort((a, b) => (culturas[b[0]] || {}).venda - (culturas[a[0]] || {}).venda)
                .map(([id, n]) => `${n} ${itemDe(culturas[id] || { id }, 18)}`).join(' ');
            toast(`O Bira tirou ${r.qtd} peixe(s): ${lista} +${r.xp} ${ico('xp', 14)}`, r.lendario ? 'festa' : undefined);
            if (r.lendario) {
                som.tocar('festa');
                abrirPainel('lendario');
            } else {
                descreverLago();
            }
        });
    }

    /* ---------- Anúncio premiado: assiste até o fim e tudo anda 30 minutos ----------
       API de anúncios para jogos H5 do AdSense (adBreak do tipo 'reward'): ela avisa quando
       tem anúncio pronto (beforeReward) e o botão aparece; o tempo só vem com o anúncio
       visto até o fim (adViewed). Com ANUNCIO.ligado false não aparece nada; no localhost dá
       para testar com um anúncio de mentira. */
    const ehLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
    let mostrarAnuncio = null;   // chamar mostra o vídeo (só existe quando tem anúncio pronto)
    let timerAnuncio = null;
    function iniciarAnuncios() {
        if (ANUNCIO.ligado) {
            window.adsbygoogle = window.adsbygoogle || [];
            window.adBreak = window.adConfig = (o) => { window.adsbygoogle.push(o); };
            const sc = document.createElement('script');
            sc.async = true;
            sc.crossOrigin = 'anonymous';
            sc.dataset.adClient = ANUNCIO.cliente;
            if (ANUNCIO.teste) sc.dataset.adbreakTest = 'on';
            sc.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(ANUNCIO.cliente);
            document.head.appendChild(sc);
            window.adConfig({ preloadAdBreaks: 'on', sound: 'on' });
            prepararAnuncio();
        } else if (ehLocal) {
            mostrarAnuncio = simularAnuncio;
        }
        atualizarBotaoAnuncio();
    }
    function prepararAnuncio() {
        clearTimeout(timerAnuncio);
        if (!ANUNCIO.ligado || mostrarAnuncio) return;
        window.adBreak({
            type: 'reward',
            name: 'adiantar_30min',
            beforeAd: () => som.pausar(true),
            afterAd: () => som.pausar(false),
            beforeReward: (mostrar) => { mostrarAnuncio = mostrar; atualizarBotaoAnuncio(); },
            adDismissed: () => toast('Anúncio fechado antes do fim: sem os 30 minutos desta vez.'),
            adViewed: ganharRecompensa,
            adBreakDone: (info) => {
                mostrarAnuncio = null;
                atualizarBotaoAnuncio();
                // depois de um anúncio já prepara o próximo; sem anúncio agora, tenta daqui a 1 min
                const st = info && info.breakStatus;
                timerAnuncio = setTimeout(prepararAnuncio, st === 'viewed' || st === 'dismissed' ? 2000 : 60000);
            }
        });
    }
    // tem algo em andamento para os 30 minutos valerem alguma coisa?
    function algoEmAndamento() {
        return (S.canteiros || []).some((c) => info(c).fase === 'crescendo')
            || (S.animais || []).some((a) => infoAnimal(a).estado === 'produzindo')
            || (S.construcoes || []).some((c) => {
                const o = infoOficina(c), p = infoProducao(c);
                return (o && o.estado === 'trabalhando') || (p && p.falta > 0);
            });
    }
    function atualizarBotaoAnuncio() {
        if (!el.anuncio) return;
        el.anuncio.hidden = !(mostrarAnuncio && S && !visita && !constr.ativo && algoEmAndamento());
    }
    function assistirAnuncio() {
        if (!mostrarAnuncio) return;
        const mostrar = mostrarAnuncio;
        mostrarAnuncio = null;     // um toque, um anúncio
        el.anuncio.hidden = true;
        mostrar();
    }
    function ganharRecompensa() {
        enfileirar([], async () => {
            const r = await rpc('fazenda_anuncio', { p_token: token });
            aplicarEstado(r.estado);
            const partes = [r.canteiros && `${r.canteiros} canteiro(s)`, r.animais && `${r.animais} animal(is)`, r.oficinas && `${r.oficinas} oficina(s)`].filter(Boolean);
            som.tocar('colher');
            toast(`${ico('brilho', 14)} Tudo adiantou 30 minutos${partes.length ? ': ' + partes.join(', ') : ''}!`, 'festa');
        });
    }
    // só no localhost: um "anúncio" de 5 segundos para testar o caminho todo
    function simularAnuncio() {
        const tela = document.createElement('div');
        tela.className = 'anuncio-teste';
        tela.innerHTML = `<div class="caixa"><p><b>Anúncio de teste</b></p><p>No site de verdade, aqui passa o vídeo do Google.</p>
            <p class="anuncio-conta">5</p><button type="button" class="botao creme" data-pular>Fechar sem assistir</button></div>`;
        document.body.appendChild(tela);
        som.pausar(true);
        let n = 5;
        const fim = (viu) => {
            clearInterval(iv);
            tela.remove();
            som.pausar(false);
            if (viu) ganharRecompensa();
            else toast('Anúncio fechado antes do fim: sem os 30 minutos desta vez.');
            setTimeout(() => { mostrarAnuncio = simularAnuncio; atualizarBotaoAnuncio(); }, 1000);
        };
        const iv = setInterval(() => {
            n -= 1;
            tela.querySelector('.anuncio-conta').textContent = n;
            if (n <= 0) fim(true);
        }, 1000);
        tela.querySelector('[data-pular]').addEventListener('click', () => fim(false));
    }

    /* ---------- Avisos no celular ----------
       Com a fazenda aberta ou minimizada, avisa quando algo fica pronto
       (plantação, animais, oficinas, amoreira). Liga e desliga no Perfil. */
    const podeAvisar = () => 'Notification' in window;
    const avisosLigados = () => podeAvisar() && store.get(LS.avisos) === '1' && Notification.permission === 'granted';
    let timerAvisos = null;
    const jaAvisado = new Set();
    // tudo que fica (ou já ficou) pronto, com a hora exata; a chave muda a cada novo ciclo
    function proximosEventos() {
        const ev = [];
        for (const c of S.canteiros || []) {
            const i = info(c);
            if (i.fase === 'crescendo' || i.fase === 'maduro') ev.push({ quando: i.maduro, chave: 'c' + c.posicao + c.plantado_em, texto: `${i.k.nome} pronto para colher` });
        }
        const lg = !visita && infoLago();
        if (lg) ev.push({ quando: Date.parse(lg.desde) + lg.max * lg.intervalo * 1000, chave: 'lago' + lg.desde, texto: 'o cesto de peixes do Bira está cheio' });
        for (const a of S.animais || []) {
            const t = tipoAnimal(a.tipo);
            if (t && a.alimentado_em) ev.push({ quando: Date.parse(a.alimentado_em) + t.tempo_seg * 1000, chave: 'a' + a.id + a.alimentado_em, texto: `${t.nome} com ${((culturas[t.produto] || {}).nome || 'produto').toLowerCase()} pronto` });
        }
        for (const c of S.construcoes || []) {
            const it = tipoItem(c.tipo);
            if (!it || !it.produz) continue;
            if (it.entradas && c.iniciado_em) {
                const o = infoOficina(c);
                const fim = o.termina || Date.parse(c.iniciado_em) + segOficina(it) * 1000;
                ev.push({ quando: fim, chave: 'o' + c.x + ',' + c.y + c.iniciado_em + ':' + c.estoque, texto: `${it.nome} terminou o estoque` });
            }
            if (!it.entradas && c.colhido_em) ev.push({ quando: Date.parse(c.colhido_em) + it.produz_seg * 1000, chave: 'p' + c.x + ',' + c.y + c.colhido_em, texto: `${it.nome} com frutas prontas` });
        }
        return ev.filter((e) => !jaAvisado.has(e.chave)).sort((a, b) => a.quando - b.quando);
    }
    function agendarAvisos() {
        clearTimeout(timerAvisos);
        if (!S || visita || !avisosLigados()) return;
        const lista = proximosEventos();
        // com a tela à vista, o que já está pronto você está vendo: não vira aviso
        if (!document.hidden) lista.filter((e) => e.quando <= agora()).forEach((e) => jaAvisado.add(e.chave));
        const prox = lista.find((e) => !jaAvisado.has(e.chave));
        if (!prox) return;
        const espera = Math.min(Math.max(1000, prox.quando - agora() + 1500), 2147483000);
        timerAvisos = setTimeout(() => {
            const prontos = proximosEventos().filter((e) => e.quando <= agora() + 1000);
            prontos.forEach((e) => jaAvisado.add(e.chave));
            if (prontos.length && document.hidden) notificar(prontos);
            agendarAvisos();
        }, espera);
    }
    async function notificar(lista, titulo) {
        titulo = titulo || (lista.length === 1 ? 'Fazendinha: tem coisa pronta!' : `Fazendinha: ${lista.length} coisas prontas!`);
        const opcoes = { body: lista.slice(0, 3).map((e) => e.texto).join(' · '), icon: 'assets/fazenda/app/icone-192.png', tag: 'fazenda', renotify: true };
        try {
            const reg = 'serviceWorker' in navigator && await Promise.race([navigator.serviceWorker.ready, new Promise((ok) => setTimeout(() => ok(null), 1500))]);
            if (reg) await reg.showNotification(titulo, opcoes);
            else new Notification(titulo, opcoes);
        } catch { /* sem aviso, sem problema */ }
    }
    function htmlAvisos() {
        if (!podeAvisar()) return '<h3 class="secao-titulo">Avisos</h3><p class="aviso">Este navegador não mostra avisos.</p>';
        const negado = Notification.permission === 'denied';
        return `<h3 class="secao-titulo">Avisos no celular</h3>
            <p>Avisa quando a plantação, os animais ou as oficinas ficam prontos, mesmo com a fazenda minimizada.</p>
            <p>${negado ? '<span class="aviso">Os avisos estão bloqueados nas configurações do navegador.</span>'
                : `<button type="button" class="botao ${avisosLigados() ? 'creme' : 'verde'}" data-avisos>${avisosLigados() ? 'Desligar avisos' : 'Ligar avisos'}</button>`}</p>`;
    }

    /* ---------- Caminho dos níveis: o que cada nível libera ----------
       Os níveis de cada coisa vêm do servidor (nivel_min / nivel); as duas
       contas abaixo precisam bater com fazenda_presente_nivel e
       fazenda_limite_canteiros no SQL. */
    const NIVEL_MAX = 60;   // fase 106: do 46 ao 60, a ilha (fase 61: o litoral e o alto-mar vão do 31 ao 45)
    const presenteNivel = (n) => (n > 10 ? 100 : 50) * n;   // do 10 em diante sobe devagar, e o presente dobra
    const limiteCanteirosNivel = (n) => Math.min(6 + (n - 1) * 2, 94);   // fase 69: +2 por nível até o 45 (parava no 25)
    // Colher dá o XP cheio da planta, mas o mesmo canteiro no máximo 1 vez a cada 8 min (igual a
    // fazenda_aplicar: canteiros.xp_em). Vender dá 1 XP a cada 25 moedas, só dos produtos.
    const XP_PAUSA = 8 * 60000, XP_VENDA = 25;
    const xpDaColheita = (c, k) => (!c || !c.xp_em || agora() - Date.parse(c.xp_em) >= XP_PAUSA ? k.xp : 0);
    const xpVendaDe = (k) => (k.tipo === 'produto' ? 1 : 0);   // (fase 60: raro não vende para o jogo)
    const ORDEM_TIPO = { Terreno: 0, Ilha: 0, Mar: 1, Melhoria: 1, Ajudante: 1, Oficina: 1, 'Máquina': 1, Energia: 1, Animal: 2, Cercado: 2, 'Árvore': 2, Semente: 3, Casa: 4, Enfeite: 5 };
    function liberaNoNivel(n) {
        if (!S) return [];
        const r = [];
        for (const z of zonasVenda()) if (z.nivel === n) r.push({ html: spr(39, 24), nome: z.lago ? `${z.nome} (com lago)` : z.nome, tipo: 'Terreno' });
        for (const a of S.animais_tipos || []) if (a.nivel_min === n) r.push({ html: spr(A.ANIMAL[a.id], 24), nome: a.nome, tipo: 'Animal' });
        for (const t of S.ajudantes_tipos || []) if (t.nivel_min === n) r.push({ html: retratoAjudante(t.id, 24), nome: `${t.nome} (${t.papel.toLowerCase()})`, tipo: 'Ajudante' });
        for (const m of S.melhorias_tipos || []) m.niveis.forEach((k, ix) => {   // fase 62 (fase 70: e as da fazenda, que não apareciam)
            if (k.nivel !== n) return;
            r.push(m.mar ? { html: iconeMar(m.id, 24), nome: k.nome, tipo: 'Mar' }
                : { html: A.htmlItem(m.id === 'adubo' ? 'canteiro' : 'laranjeira', 24), nome: `${m.nome}${m.niveis.length > 1 ? ' ' + (ix + 1) : ''}`, tipo: 'Melhoria' });
        });
        if (n >= 46) {   // fase 106: a obra da ilha desse nível
            const o = ((S.jogador.ilha || {}).partes || []).find((x) => x.nivel === n);
            r.push({ html: itemDe(culturas.leme_dourado || { id: 'leme_dourado' }, 24), nome: o ? `Ilha: ${o.nome}` : `Obra ${n - 45} da ilha`, tipo: 'Ilha' });
        }
        for (const k of S.culturas) if (k.tipo === 'cultura' && k.nivel_min === n) r.push({ html: itemDe(k, 24), nome: k.estacao ? `${k.nome} (${NOME_ESTACAO[k.estacao]})` : k.nome, tipo: 'Semente' });
        for (const i of S.itens || []) {
            if (i.nivel_min !== n) continue;
            const tipo = i.categoria === 'maquina' ? 'Máquina' : i.categoria === 'energia' ? 'Energia' : i.categoria === 'oficina' ? 'Oficina' : i.categoria === 'construcao' ? 'Casa' : i.categoria === 'bichos' ? 'Cercado' : i.categoria === 'pomar' ? 'Árvore' : i.categoria === 'praia' ? 'Praia' : 'Enfeite';
            r.push({ html: A.htmlItem(i.id, 24), nome: i.nome, tipo });
        }
        return r.sort((a, b) => ORDEM_TIPO[a.tipo] - ORDEM_TIPO[b.tipo]);
    }
    // extras de todo nível: canteiros a mais, o presente de moedas e 5 diamantes (10 no começo)
    function extrasDoNivel(n) {
        const mais = n > 1 ? limiteCanteirosNivel(n) - limiteCanteirosNivel(n - 1) : limiteCanteirosNivel(1);
        return { canteiros: mais, moedas: n > 1 ? presenteNivel(n) : 0, diamantes: n > 1 ? 5 : 10 };
    }
    const chipsHtml = (lista) => lista.map((x) => `<span class="chip" title="${esc(x.tipo)}">${x.html}<span>${esc(x.nome)}</span></span>`).join('');
    let nivelComemorar = null;   // { de, ate } da última subida de nível

    // canteiros que ainda dá para colocar (o limite cresce com o nível e os terrenos)
    const canteirosLivres = () => (S ? Math.max(0, S.jogador.max_canteiros - S.canteiros.length) : 0);
    /* ---------- Leitura de um canteiro ---------- */
    function canteiro(p) {
        const fonte = visita || S;
        return fonte && fonte.canteiros.find((c) => c.posicao === p);
    }

    function info(c) {
        if (!c) return { fase: 'bloqueado' };
        if (c.estado !== 'plantado') return { fase: c.estado };
        const k = culturas[c.cultura];
        if (!k) return { fase: 'arado' };   // semente que o jogo ainda não conhece (catálogo atrasado): não quebra a tela
        const inicio = Date.parse(c.plantado_em);
        const maduro = inicio + k.tempo_seg * 1000;
        const toldo = c.y >= 45 && (((visita ? visita.ilha_obras : ilhaDe().obras) || 0) >= 10);   // fase 130: o toldo da praça (10ª obra)
        const murcho = maduro + (c.seco ? Math.max(k.tempo_seg, 1800) : Math.max(k.tempo_seg * 2, 3600)) * 1000 * (toldo ? 2 : 1);   // fase 121: com seca, murcha na metade do tempo
        const t = agora();
        const probs = ['erva', 'praga', 'seco'].filter((p) => c[p]);
        const base = { k, probs, maduro, murcho };
        if (t >= murcho) return { ...base, fase: 'murcho' };
        if (t >= maduro) return { ...base, fase: 'maduro', resta: murcho - t };
        return { ...base, fase: 'crescendo', prog: (t - inicio) / (maduro - inicio), resta: maduro - t };
    }

    // Ação do "clique esperto" em um canteiro
    function acaoPara(c) {
        const i = info(c);
        switch (i.fase) {
            case 'vazio': return 'arar';
            case 'arado': return 'plantar';
            case 'murcho': return 'arar';
            case 'crescendo':
            case 'maduro':
                if (i.probs.length) return i.probs[0];
                return i.fase === 'maduro' ? 'colher' : null;
            default: return null;
        }
    }

    // Visitando: o que dá pra fazer no canteiro do vizinho
    const limitePegar = (k) => Math.floor(k.rendimento * 0.5);
    // canteiro do vizinho no alcance de um alarme antiladrão?
    function protegidoAlarme(c) {
        if (!visita) return false;
        return (visita.construcoes || []).some((m) => {
            const it = tipoItem(m.tipo);
            return it && it.efeito === 'alarme' && Math.abs(m.x - c.x) <= it.raio && Math.abs(m.y - c.y) <= it.raio;
        });
    }
    function podePegar(c, i) {
        return i.fase === 'maduro' && !c.ja_peguei && c.roubado < limitePegar(i.k) && !protegidoAlarme(c);
    }
    // fase 66: a luva do Perks passa pelo alarme (1 luva por canteiro protegido); fase 103: leva a muda inteira
    const luvas = () => (S ? livreFeira('luva_perks') : 0);
    const podeLuva = (c, i) => i.fase === 'maduro' && !c.ja_peguei && c.roubado < i.k.rendimento && protegidoAlarme(c) && luvas() > 0;
    // fase 83: a semente que você planta na fazenda abandonada (a sua de sempre, se der; senão a mais barata que dá)
    function sementeVizinho() {
        const ok = (k) => k && k.tipo === 'cultura' && k.nivel_min <= S.jogador.nivel && daEstacao(k) && k.custo <= S.jogador.moedas;
        if (ok(culturas[semente])) return culturas[semente];
        return (S.culturas || []).filter(ok).sort((a, b) => a.custo - b.custo)[0] || null;
    }
    const podeLimpar = () => !!visita && 'limpos_hoje' in visita && visita.limpos_hoje < 2;   // fase 83: 2 por dia em cada fazenda
    function acaoVisita(c) {
        const i = info(c);
        if (i.fase === 'murcho' && visita && visita.pode_salvar !== false && 'pode_salvar' in visita) return 'salvar';   // fase 48
        if (i.fase === 'murcho' && podeLimpar()) return 'limpar';   // fase 83
        if ((i.fase === 'crescendo' || i.fase === 'maduro') && i.probs.length) return 'ajudar';
        if (podePegar(c, i)) return 'pegar';
        if (podeLuva(c, i)) return 'pegar_luva';
        if (visita && 'abandonada' in visita) {   // fase 83: a roça do vizinho
            if (i.fase === 'vazio') return 'arar';
            if (i.fase === 'arado' && visita.abandonada && sementeVizinho()) return 'plantar:' + sementeVizinho().id;
        }
        return null;
    }

    const PROB_NOME = { erva: 'erva daninha', praga: 'praga', seco: 'terra seca' };
    const probsHtml = (probs) => probs.map((x) => ico(x, 14)).join('');

    /* ---------- Cena ---------- */
    // Fazenda de enfeite que aparece atrás da tela de entrada
    const DEMO = [
        { solo: 'arado', planta: 6, maduro: true }, { solo: 'arado', planta: 29, progresso: 0.6 },
        { solo: 'arado', planta: 42, maduro: true }, { solo: 'arado', planta: 52, progresso: 0.2, probs: ['erva'] },
        { solo: 'arado', planta: 66, maduro: true }, { solo: 'arado' },
        { solo: 'arado', planta: 17, progresso: 0.5 }, { solo: 'vazio' }
    ];

    const DEMO_CANTEIROS = Array.from({ length: 18 }, (_, p) => ({ posicao: p, x: 9 + (p % 6), y: 4 + Math.floor(p / 6) }));

    function visualCanteiro(p) {
        if (!S) return DEMO[p] || { solo: 'vazio' };
        const c = canteiro(p);
        const i = info(c);
        const pendente = pendentesPos.has(p);
        if (i.fase === 'bloqueado') return null;
        if (i.fase === 'vazio' || i.fase === 'arado') return { solo: i.fase, pendente };
        const arte = A.cultura(i.k.id);
        const v = { solo: 'arado', seco: c.seco && i.fase !== 'murcho', adubado: !!c.adubado && i.fase !== 'murcho', pendente };
        if (i.fase === 'murcho') {
            v.planta = arte.murcho;
        } else {
            v.probs = i.probs;
            if (i.fase === 'maduro') { v.planta = arte.fases[2]; v.maduro = true; }
            else { v.planta = i.prog < 0.5 ? arte.fases[0] : arte.fases[1]; v.progresso = i.prog; }
        }
        if (visita && i.fase === 'maduro') {
            if (podePegar(c, i)) v.pegar = true;
            else { v.cinza = true; v.check = !!c.ja_peguei; v.alarme = !c.ja_peguei && protegidoAlarme(c); }
        }
        return v;
    }

    /* ---------- Animais e construções ---------- */
    const tipoAnimal = (id) => S && S.animais_tipos && S.animais_tipos.find((t) => t.id === id);
    const ITEM_CANTEIRO = { id: 'canteiro', nome: 'Canteiro', categoria: 'plantacao', custo: 0, nivel_min: 1, largura: 1, altura: 1 };
    const tipoItem = (id) => (id === 'canteiro' ? ITEM_CANTEIRO : S && S.itens && S.itens.find((t) => t.id === id));
    // fase 90: só passa do nível quem tem na fazenda tudo o que conta dos níveis até ele (oficinas, cercados, máquinas, energia, pomar)
    const CONTA_NIVEL = ['oficina', 'bichos', 'maquina', 'energia', 'pomar'];
    const contaNivel = (i) => !!i && CONTA_NIVEL.includes(i.categoria) && i.id !== 'cano';
    const nomesFaltam = (t) => ((t && t.faltam) || []).map((id) => (tipoItem(id) || { nome: id }).nome);
    const curtoFaltam = (t) => { const n = nomesFaltam(t); return n.slice(0, 2).join(', ') + (n.length > 2 ? ` +${n.length - 2}` : ''); };
    const meusAnimais = () => (visita ? visita.animais : S && S.animais) || [];
    const naCeleiro = (item) => (S && S.celeiro[item]) || 0;

    /* ---------- Ajudantes: pessoas contratadas que trabalham sozinhas ---------- */
    const tipoAjudante = (id) => S && (S.ajudantes_tipos || []).find((t) => t.id === id);
    const meuAjudante = (id) => S && (S.ajudantes || []).find((h) => h.tipo === id);
    // fase 74: até o nível 5 (o 4 pede o nível 35 do jogador e o 5, o 42: igual a fazenda_contratar)
    const NIVEL_MAX_AJUDANTE = 5, EVOLUIR_NIVEL = { 4: 35, 5: 42 };
    const RITMO = [0, 12, 30, 90, 150, 240];
    const DESCONTO_ELETRICISTA = ['', '−20%', '−35%', '−50%', '−60%', '−67%'];   // igual a fazenda_energia_preco
    // fase 54: cuidador de bicho (no máximo 5 de cada, então o ritmo não importa): quanto ele adianta
    // a espécie dele no tempo de produção (igual a fazenda_cuidador_adianta)
    const ADIANTA_CUIDADOR = ['', '−10%', '−20%', '−30%', '−40%', '−50%'];
    // o que o nível do ajudante faz, em texto
    const efeitoAjudante = (t, nivel) => t.funcao === 'energia' ? DESCONTO_ELETRICISTA[nivel] + ' de energia'
        : t.funcao === 'animal' ? ADIANTA_CUIDADOR[nivel] + ' no tempo dos bichos'
        : RITMO[nivel] + ' por hora';
    // fase 91: cada demissão daquele ajudante deixa contratar e evoluir ele 50% mais caro (igual a fazenda_ajudante_mult)
    const multAjudante = (id) => 1.5 ** (((S && S.social && S.social.demitidos) || {})[id] || 0);
    const custoAjudante = (t, nivel) => Math.round(t.custo * [1, 4, 8, 16, 32][nivel || 0] * multAjudante(t.id));   // contratar e evoluir até o 5 (fase 72: eram 2x e 4x; fase 74: 4 e 5)

    /* ---------- Fase 59: a tela do ajudante ----------
       O que ele fez hoje e ontem (estado.ajudantes[].hoje/ontem), a barra de energia (a cheia dura 8 h de
       trabalho; vazia, ele descansa 2 h sozinho) e o botão de mandar descansar (1 h). */
    let ajudanteAberto = null;
    const FEITO_AJUDANTE = {
        colheu: ['colheu', 'canteiro'], frutas: ['colheu', 'árvore do pomar', 'árvores do pomar'],
        arou: ['arou', 'canteiro'], adubou: ['adubou', 'canteiro'], plantou: ['plantou', 'canteiro'],
        erva: ['tirou', 'erva daninha', 'ervas daninhas'], praga: ['tirou', 'praga'], seco: ['regou', 'canteiro seco', 'canteiros secos'],
        coletou: ['coletou', 'vez dos bichos', 'vezes dos bichos'], alimentou: ['deu ração', 'vez', 'vezes'],
        levou: ['levou ao celeiro', 'produto'], encheu: ['encheu', 'receita']
    };
    const descansando = (h) => !!h.descanso_ate && Date.parse(h.descanso_ate) > agora();
    function listaFeito(feito) {
        const itens = Object.entries(feito || {}).filter(([, n]) => n > 0).map(([k, n]) => {
            const [verbo, um, varios] = FEITO_AJUDANTE[k] || [k, 'vez', 'vezes'];
            return `<li>${esc(verbo)} <b>${n}</b> ${esc(n === 1 ? um : varios || um + 's')}</li>`;
        });
        return itens.length ? `<ul class="feito-ajudante">${itens.join('')}</ul>` : '<p class="det">Nada ainda.</p>';
    }
    function htmlAjudante(t, h) {
        const estrelas = [1, 2, 3, 4, 5].map((n) => (n <= h.nivel ? '★' : '☆')).join('');
        const topo = `<div class="perfil-avatar">${retratoAjudante(t.id, 64)}<div>
                <p><b>${esc(t.papel)}</b> · <span class="estrelas">${estrelas}</span> nível ${h.nivel} · ${efeitoAjudante(t, h.nivel)}</p>
                <p class="det"><span class="txt">${esc(t.descricao)}</span></p></div></div>`;
        if (t.funcao === 'energia') {
            return topo + '<p class="aviso">O Faísca não faz tarefas: ele deixa tudo o que é elétrico gastar menos, o tempo todo. Por isso não cansa.</p>';
        }
        const e = Math.max(0, Math.min(100, Number(h.energia) || 0));
        const horas = Math.round((e / 100) * 8 * 10) / 10;
        const parado = descansando(h);
        const camas = S.camas || { total: 1, ocupadas: 0 }, livres = Math.max(0, camas.total - camas.ocupadas);
        const onde = h.descanso_casa === false ? 'na sombra, porque não tinha cama livre' : 'numa cama da casinha';
        const status = parado
            ? `${ico('lua', 14)} <b>Descansando</b> ${onde} até ${hora(h.descanso_ate)} (${h.descanso_motivo === 'mandado' ? 'você mandou' : 'cansou depois de muito trabalho'}). Volta com a energia cheia.`
            : `Energia para mais ${String(horas).replace('.', ',')} h de trabalho sem parar. Quando acabar, ele descansa sozinho: 2 h numa cama livre ou 4 h na sombra.`;
        const linhaCamas = `<p class="det"><span class="txt"><b>Camas:</b> ${camas.ocupadas} de ${camas.total} ocupada${camas.ocupadas === 1 ? '' : 's'}. A casa da fazenda tem 1; cada casinha vermelha dá mais 1 e cada azul mais 2 (Construir → Casas).</span></p>`;
        return topo + `
            <h3 class="secao-titulo">Energia</h3>
            <div class="barra-energia${parado ? ' parado' : e < 20 ? ' pouca' : ''}" title="${Math.round(e)}%"><i style="width:${parado ? 0 : e}%"></i></div>
            <p class="det"><span class="txt">${status}</span></p>
            ${linhaCamas}
            <h3 class="secao-titulo">Hoje ele</h3>${listaFeito(h.hoje)}
            <h3 class="secao-titulo">Ontem</h3>${listaFeito(h.ontem)}
            <div class="rodape-painel">
                <button type="button" class="botao pequeno creme" data-demitir="${esc(t.id)}">Demitir</button>
                ${parado ? '<span class="preco">Descansando</span>'
                    : e >= 75 ? `<span class="preco" title="Só dá para mandar descansar com menos de 75% de energia">Bem disposto (${Math.round(e)}%)</span>`
                    : livres ? `<button type="button" class="botao creme" data-ajudante-descansar="${esc(t.id)}">${ico('lua', 16)} Mandar descansar (1 h)</button>`
                    : '<span class="preco">Sem cama livre</span>'}
            </div>
            ${t.funcao === 'colher' ? htmlMurchasJuca() : ''}
            <p class="aviso">Descansar recupera a energia toda. Descansando, ele não trabalha nem junta tarefas para depois. Só dá para mandar descansar com <b>menos de 75%</b> de energia, e precisa de uma cama livre: mais casinhas, mais ajudantes descansando ao mesmo tempo. Ele dorme na casa (tocar nela mostra quem está lá).</p>`;
    }
    /* ---- fase 97: a tela dos funcionários (👷 no menu): todos os ajudantes num lugar só, com o estado de
       cada um e os botões de contratar, evoluir, mandar descansar, demitir e ver os detalhes ---- */
    const totalFeito = (feito) => Object.values(feito || {}).reduce((a, n) => a + (Number(n) || 0), 0);
    function htmlFuncionarios() {
        const tipos = S.ajudantes_tipos || [];
        if (!tipos.length) return '<p class="vazio-msg">Os ajudantes chegam em breve.</p>';
        const camas = S.camas || { total: 1, ocupadas: 0 }, livres = Math.max(0, camas.total - camas.ocupadas);
        const meus = tipos.filter((t) => meuAjudante(t.id)).length;
        let html = `<p class="fala">Seus funcionários num lugar só: ${meus ? `<b>${meus}</b> trabalhando para você` : 'ninguém contratado ainda'}. Camas: <b>${camas.ocupadas} de ${camas.total}</b> ocupadas${livres ? ` (${livres} livre${livres === 1 ? '' : 's'})` : ''}.</p>`;
        if (lojaD() && meus) html += `<p class="det">${ativoAte(S.jogador.cafe_ate) ? `<b>Café servido:</b> todos em dobro até ${hora(S.jogador.cafe_ate)}. ` : `Café: todos em dobro por ${lojaD().cafe.horas} h. `}${botaoDiamante('cafe', lojaD().cafe.preco, ativoAte(S.jogador.cafe_ate) ? `+${lojaD().cafe.horas} horas` : 'Servir café')}</p>`;
        html += '<div class="lista funcionarios">' + tipos.map((t) => {
            const h = meuAjudante(t.id), nivel = h ? h.nivel : 0;
            const travado = !h && t.nivel_min > S.jogador.nivel;
            if (travado) {
                return `<div class="item travada"><span class="ico">${ico('cadeado', 28)}</span><span><span class="nome">${esc(t.nome)} <small class="qtd">${esc(t.papel)}</small></span>
                    <span class="det"><span>Libera no nível ${t.nivel_min}.</span></span></span></div>`;
            }
            const precisa = nivel && EVOLUIR_NIVEL[nivel + 1] > S.jogador.nivel ? EVOLUIR_NIVEL[nivel + 1] : 0;
            const preco = nivel < NIVEL_MAX_AJUDANTE && !precisa ? custoAjudante(t, nivel) : null;
            const botaoSubir = nivel >= NIVEL_MAX_AJUDANTE ? '<span class="chip">Nível máximo</span>'
                : precisa ? `<span class="chip">Evolui no nível ${precisa}</span>`
                : `<button type="button" class="botao pequeno verde" data-contratar="${esc(t.id)}"${S.jogador.moedas >= preco ? '' : ' disabled'}>${nivel ? 'Evoluir' : 'Contratar'} · ${moeda(curto(preco))}</button>`;
            if (!h) {
                return `<div class="item"><span class="ico">${retratoAjudante(t.id, 44)}</span><span>
                    <span class="nome">${esc(t.nome)} <small class="qtd">${esc(t.papel)}</small></span>
                    <span class="det"><span>${esc(t.descricao)}</span></span>
                    <span class="det"><span>Começa com ${efeitoAjudante(t, 1)}.</span></span>
                    <span class="botoes-func">${botaoSubir}</span></span></div>`;
            }
            const estrelas = [1, 2, 3, 4, 5].map((n) => (n <= nivel ? '★' : '☆')).join('');
            const eletrico = t.funcao === 'energia';
            const e = Math.max(0, Math.min(100, Number(h.energia) || 0)), parado = !eletrico && descansando(h);
            const estado = eletrico ? 'Sempre ligado: não cansa.'
                : parado ? `${ico('lua', 12)} Descansando até ${hora(h.descanso_ate)}`
                : `Trabalhando · energia ${Math.round(e)}%${e < 20 ? ' (quase cansado)' : ''}`;
            const hoje = eletrico ? '' : ` · hoje: ${totalFeito(h.hoje)} tarefa${totalFeito(h.hoje) === 1 ? '' : 's'}`;
            const descansar = eletrico ? ''
                : parado ? ''
                : e >= 75 ? `<button type="button" class="botao pequeno creme" disabled title="Só com menos de 75% de energia">${ico('lua', 12)} Descansar</button>`
                : livres ? `<button type="button" class="botao pequeno creme" data-ajudante-descansar="${esc(t.id)}">${ico('lua', 12)} Descansar 1 h</button>`
                : `<button type="button" class="botao pequeno creme" disabled title="Sem cama livre: construa casinhas">${ico('lua', 12)} Sem cama</button>`;
            return `<div class="item${parado ? ' descansando' : ''}"><span class="ico">${retratoAjudante(t.id, 44)}</span><span>
                <span class="nome">${esc(t.nome)} <small class="qtd">${esc(t.papel)}</small></span>
                <span class="det"><span class="estrelas">${estrelas}</span><span>nível ${nivel} · ${efeitoAjudante(t, nivel)}</span></span>
                ${eletrico ? '' : `<div class="barra-energia mini${parado ? ' parado' : e < 20 ? ' pouca' : ''}" title="${Math.round(e)}%"><i style="width:${parado ? 0 : e}%"></i></div>`}
                <span class="det"><span>${estado}${hoje}</span></span>
                <span class="botoes-func">${botaoSubir}${descansar}<button type="button" class="botao pequeno creme" data-ajudante-ver="${esc(t.id)}">Ver</button><button type="button" class="botao pequeno vermelho" data-demitir="${esc(t.id)}">Demitir</button></span>
            </span></div>`;
        }).join('') + '</div>';
        return html + `<p class="aviso">Descansar recupera a energia toda e precisa de uma cama livre (cada casinha dá camas). Demitir não devolve as moedas e deixa contratar aquele ajudante de novo 50% mais caro.</p>`;
    }
    /* ---- fase 66: por que a planta murchou (o servidor registra o motivo de cada uma) ---- */
    const DICA_MURCHA = {
        seca: 'Com seca (sem regar), a planta madura murcha na metade do tempo: regue (ou ponha um irrigador perto). A chuva só rega o que ainda cresce.',   // fase 121
        sem_colhedor: 'Contrate o Juca, o colhedor (Loja → Ajudantes, nível 10): ele colhe sozinho antes de murchar.',
        descansando: 'Construa casinhas (Construir → Casas): com cama livre ele descansa só 2 h, em vez de 4 h na sombra.',
        fechada: 'O Juca guarda no máximo 8 h de trabalho: volte antes disso ou plante o que demora mais para murchar.',
        nao_deu_conta: 'Evolua o Juca (Loja → Ajudantes) ou sirva o café dos ajudantes (diamantes): ele colhe mais por hora.'
    };
    function textoMurcha(motivo, d, n) {
        const plantas = n == null ? 'A planta murchou' : n > 1 ? `${n} plantas murcharam` : '1 planta murchou';
        d = d || {};
        if (motivo === 'sem_colhedor') return `${plantas} porque você ainda não tem colhedor.`;
        if (motivo === 'descansando') return `${plantas} enquanto o Juca dormia ${d.como === 'sombra' ? `na sombra (${d.horas || 4} h: não tinha cama livre)` : d.como === 'mandado' ? '(você mandou descansar)' : `na cama (${d.horas || 2} h)`}.`;
        if (motivo === 'fechada') return `${plantas} com a fazenda fechada há mais de 8 h: o Juca só cobre 8 horas.`;
        return `${plantas} porque o Juca não deu conta: no nível ${d.nivel || 1} ele colhe ${d.ritmo || 12} por hora, e tinha mais canteiro maduro que isso.`;
    }
    function htmlMurchas(lista) {
        return '<div class="lista">' + lista.map((m) => `<div class="item"><span class="ico">${ico(m.motivo === 'descansando' ? 'lua' : m.motivo === 'sem_colhedor' ? 'ajuda' : 'sino', 28)}</span>
            <span><span class="nome">${textoMurcha(m.motivo, m.detalhe, m.qtd)}</span><span class="det"><span class="txt">${DICA_MURCHA[m.motivo] || ''}</span></span></span></div>`).join('') + '</div>';
    }
    function htmlMurchasJuca() {
        const dia = (S.murchas && S.murchas.dia) || {}, total = Object.values(dia).reduce((a, b) => a + b, 0);
        return `<h3 class="secao-titulo">Nas últimas 24 h</h3>` + (total
            ? htmlMurchas(Object.entries(dia).map(([motivo, qtd]) => ({ motivo, qtd })))
            : '<p class="det">Nenhuma planta murchou sem ele colher. Bom trabalho, Juca!</p>');
    }
    let murchasNovas = [];
    /* ---- fase 67: novidades. A cada atualização do jogo entra uma no começo da lista: quem abre o jogo
       vê uma vez o resumo do que mudou desde a última vez (o que já viu fica guardado no aparelho).
       Quem acabou de criar a fazenda não vê as antigas. Dá para reler em Ajuda → Novidades. ---- */
    const NOVIDADES = [
        { id: '2026-11-13-namorados-2501', data: '13/11', titulo: 'O Dia dos Namorados da Fazendinha agora é 25/01', itens: [
            'A festa mudou de data: agora é todo <b>25 de janeiro</b>. Nesse dia caem pétalas pela fazenda, de noite o <b>farol da ilha</b> desenha um coração no mar e o céu do alto-mar ganha uma <b>constelação</b>.',
            'A flor <b>Viih</b> ganhou os números do 25/01: cresce em <b>25 min 01 s</b>, a semente custa <b>2501</b>, dá <b>25 de XP</b> e cada um planta até <b>25 por ano</b>. No celeiro, cada Viih continua virando <b>1 diamante</b> (ou venda na feira por 25001 de ouro).',
            'A Viih aparece na loja quando faltar menos de 30 dias para o 25/01, com a contagem dos dias.'] },
        { id: '2026-11-08-obras-efeitos', data: '08/11', titulo: 'As obras da ilha agora fazem alguma coisa', itens: [
            'Cada obra da ilha ganhou um efeito, escrito no cartão dela (Ilha → Obras): o <b>trapiche</b> faz o Capitão pagar +20%; o <b>armazém</b> e o <b>mercado</b>, os produtos da ilha venderem +10% cada; a <b>muralha</b> segura o furacão na ilha; a <b>taverna</b> deixa os ajudantes 25% mais rápidos; o <b>portão</b> não deixa ninguém pegar da ilha.',
            'O <b>farol</b> dá +50% de chance de peixe raro no alto-mar; a <b>cabana do vigia</b> espanta metade das pragas da ilha; com o <b>toldo</b>, a planta da ilha demora o dobro para murchar; a <b>âncora</b> põe +1 diamante no baú do X; a <b>sereia</b> dá +1 na colheita da ilha.',
            'Os <b>canhões de festa</b>: toque neles 1 vez por dia para uma chuva de confete e um presente. A <b>casa do cartógrafo</b> põe uma seta na próxima pista do mapa do tesouro, e as pistas dão o dobro de moedas.'] },
        { id: '2026-11-08-sem-guardar', data: '08/11', titulo: 'O Guardar saiu do Construir (por enquanto)', itens: [
            'Para o jogo parar de travar, o botão <b>Guardar</b> do Construir saiu por enquanto: guardar e colocar de novo muitas vezes estava pesando o servidor. O que você já guardou continua no depósito (📦 na barra) e sai <b>de graça</b> quando você coloca.',
            'Para mudar algo de lugar, use <b>Mover</b> (ou segure o item por 3 s).'] },
        { id: '2026-11-08-iara-pedruu', data: '08/11', titulo: 'A Dona Iara, o selo do Pedruu e a vaquinha do Google Play', itens: [
            'A <b>Dona Iara</b>, a cuidadora dos papagaios, ganhou o desenho dela: chapéu de palha com flor, o papagaio no ombro e as penas na mão.',
            'Homenagem ao <b>Pedruu</b>, o primeiro a fazer live da Fazendinha: o selo <span class="selo-nome selo-live">🎥 1ª live</span> ao lado do nome, no ranking, no chat e na visita. Valeu, Pedruu!',
            '<b>Vaquinha: Fazendinha no Google Play.</b> Na Loja → Diamantes tem a barra da meta: toda compra de diamantes ajuda a pagar a conta do Google para o jogo virar app na loja. Quem comprar ganha o selo <span class="selo-nome selo-apoiador">🌱 Apoiador</span>, para sempre.'] },
        { id: '2026-11-08-junto', data: '08/11', titulo: 'Jogando junto e colher já no pomar e nos bichos', itens: [
            'No <b>alto-mar</b>, quem está pescando na mesma hora aparece lá no fundo, no navio dele: dá para ver a boia afundar e o peixe pulando quando ele pega.',
            'Na <b>visita</b>, se o dono estiver jogando, você vê ele andando pela fazenda (com o nome em cima) e ele vê você chegando pela porteira. Na faixa da visita aparece se ele está online.',
            'No <b>pomar</b>, toque num pé que ainda não está pronto: dá para colher já com diamante. Nos <b>bichos</b> também: o que está produzindo fica pronto na hora (um ou todos de uma vez). 1 diamante a cada 4 h que faltam.'] },
        { id: '2026-11-08-barquinho', data: '08/11', titulo: 'Os ajudantes vão de barquinho', itens: [
            'Quando um ajudante vai trabalhar do outro lado do mar, ele não some mais: anda até a praia, entra num <b>barquinho a remo</b> e atravessa até a ilha (ou volta para a fazenda).'] },
        { id: '2026-11-08-juvenal-fabrica', data: '08/11', titulo: 'Seu Juvenal, a fábrica na ilha e o navio dos vizinhos', itens: [
            'O <b>Seu Juvenal</b>, o tratador das tartarugas, ganhou o desenho dele: anda pela ilha de chapéu de palha, com a concha e o cesto de abacaxis.',
            'Do nível 46, dá para ter uma <b>2ª fábrica automática</b>, na ilha: a rede de canos encostada nela leva e traz do celeiro e automatiza as oficinas de lá (uma na fazenda e uma na ilha).',
            'Visitando um vizinho, agora você vê o <b>navio</b> dele no píer, com a pintura e as peças que ele colocou.'] },
        { id: '2026-11-08-cuidadores-ilha', data: '08/11', titulo: 'Cuidadores na ilha e a caverna com mais explorações', itens: [
            'Chegaram dois cuidadores para os bichos da ilha: <b>Seu Juvenal</b> (tartarugas, nível 47) e <b>Dona Iara</b> (papagaios, nível 52). Eles dão a ração e juntam as conchas e as penas. Contrate na Loja → Ajudantes.',
            'Na <b>caverna</b>, depois da exploração de graça do dia, dá para explorar até <b>mais 2 vezes</b> por <b>10 diamantes</b> cada. E agora aparece quanto falta para a de graça voltar (à meia-noite).'] },
        { id: '2026-11-07-raros', data: '07/11', titulo: 'Materiais raros sem limite', itens: [
            'Na Loja → Diamantes, os <b>materiais raros</b> não têm mais o limite de 2 por semana: compre quantos quiser. Em troca, cada um custa 3x mais (pérola negra 15 💎, madeira nobre 30 💎, âncora 90 💎).'] },
        { id: '2026-11-07-xp-equilibrio', data: '07/11', titulo: 'O XP mais equilibrado', itens: [
            'O XP que vinha em porcentagem do nível estava forte demais nos níveis altos. Agora:',
            '<b>Ajudar vizinho</b>: cada ajuda vale 0,15% do seu nível, e o XP de ajuda do dia vai até <b>1/4 de nível</b>. Depois disso, a ajuda continua dando as moedas.',
            '<b>Pacote de XP</b> (diamantes): <b>5%</b> do nível. <b>Calendário dourado</b>: o XP de 10% virou <b>5%</b>.',
            'As missões, as obras da ilha e o XP das colheitas continuam iguais.'] },
        { id: '2026-11-07-estacoes', data: '07/11', titulo: 'As estações e o clima valendo mais', itens: [
            'Cada planta tem a <b>sua estação</b>: colhida nela, rende <b>um quarto a mais</b> (no mínimo +1). Na Loja aparece "rende +1 agora!" e, no Clima, o que rende mais em cada estação.',
            '<b>Seca</b>: planta madura com seca (sem regar) <b>murcha na metade do tempo</b>. A chuva rega o que ainda está crescendo; a madura com seca precisa de rega na mão (ou de um irrigador perto).',
            '<b>Inverno</b>: no frio, os bichos comem <b>1 ração a mais</b> por refeição. Guarde ração antes!',
            'Continua valendo: sol dá +1 na colheita, calor seca, ventania espalha pragas e nublado não traz problema novo.'] },
        { id: '2026-11-07-bau-animado', data: '07/11', titulo: 'O baú se abre na sua frente', itens: [
            'O baú enterrado do X e o baú do Capitão agora se abrem na tela: o baú cai, treme, abre com um clarão e os prêmios saem voando. Toque para pegar!'] },
        { id: '2026-11-07-estatua-chico', data: '07/11', titulo: 'A estátua nova do Velho Chico', itens: [
            'A estátua do <b>Velho Chico, Pescador de Betinhas</b> ganhou um desenho novo: o pescador dourado com a vara, o peixe fisgado e o cesto, no pedestal de pedra. Quem já tem a estátua vê a nova na hora.'] },
        { id: '2026-11-07-tesouro', data: '07/11', titulo: 'O mapa do tesouro e a caverna da Caveira Dourada', itens: [
            'Todo dia na ilha tem uma <b>caça ao tesouro</b>: siga as 3 pistas (a <b>pedra da caveira</b>, a <b>garrafa com o bilhete</b> e a <b>pá fincada</b>). Cada uma dá um pedaço do mapa e moedas (às vezes diamantes). Com o mapa inteiro, o <b>X</b> aparece e o baú do dia é seu.',
            'A <b>caverna da Caveira Dourada</b>, no morro, abre com a 15ª obra. Uma vez por dia, escolha um túnel: um tesouro (moedas de ouro, cristal, esmeralda, rubi, cálice, coroa, ídolo ou a rara <b>Caveira Dourada</b>) e 3 diamantes.',
            'Ache os 8 tesouros para a conquista <b>Tesouro da Caveira Dourada</b>: 500 mil moedas e 150 diamantes.'] },
        { id: '2026-11-07-capitao', data: '07/11', titulo: 'O Capitão do cais', itens: [
            'No trapiche da ilha, bem do lado do cais, mora o <b>Capitão</b>. Todo dia ele pede <b>3 entregas</b> com o que a ilha dá (rapadura pirata, tempero das Índias, ração de marinheiro, abacaxi, concha...). Toque nele quando o balão com o baú aparecer.',
            'Cada entrega paga bem em moedas e XP, e a 3ª vale <b>5 diamantes</b>. Entregou as 3? Ganha o <b>baú do Capitão</b>: 10 diamantes e um material raro do píer.',
            'A rapadura, o tempero e a ração de marinheiro ganharam desenhos novos.'] },
        { id: '2026-11-07-bichos-ilha', data: '07/11', titulo: 'A tartaruga e o papagaio da ilha', itens: [
            'Dois bichos novos, só na ilha: a <b>tartaruga</b> (nível 47), que mora no tanque com laguinho, come abacaxi e traz <b>conchas</b> da praia; e o <b>papagaio</b> (52), que mora no viveiro com poleiro, come banana e solta <b>penas de arara</b>.',
            'Os cercados da ilha têm a cerca nova, de postes e tábuas. Construa em Construir → Bichos, nos terrenos da ilha.',
            'Na praia, as ondas e a espuma voltaram do lado do píer.'] },
        { id: '2026-11-07-namorados', data: '07/11', titulo: 'O Dia dos Namorados da Fazendinha (25/01)', itens: [
            'Todo <b>25 de janeiro</b> é o Dia dos Namorados deste universo: pétalas caem pela fazenda o dia inteiro, de noite o <b>farol da ilha</b> desenha um coração no mar e o céu do alto-mar ganha uma <b>constelação</b>.',
            'Só nesse dia dá para plantar a flor <b>Viih</b> (até 25 por ano; cresce em 25 min 01 s). No celeiro, cada Viih que você colheu vira <b>1 diamante</b>; na feira, vende por ouro.'] },
        { id: '2026-11-07-niveis', data: '07/11', titulo: 'Ninguém cai de nível e o "Mais níveis" do jeito que você vê', itens: [
            'Quem tinha caído de nível quando chegaram o ipê e as oficinas navais voltou para o nível que já tinha. Daqui para frente, o nível que você alcançou não cai mais, e o que está guardado no depósito conta para passar de nível.',
            'No evento, <b>Mais níveis</b> agora conta o nível que aparece no jogo (o XP comprado com diamantes continua fora). Conta nova conta do nível 10 em diante.'] },
        { id: '2026-11-07-cachorro', data: '07/11', titulo: 'Um cachorro na ilha', itens: [
            'Chegando na <b>Ilha da Caveira Dourada</b>, um cachorro quer morar com você: escolha entre <b>10</b> (shiba, pastor-alemão, pug, dálmata, golden, beagle, yorkshire, buldogue francês, corgi e o <b>Churros</b>) e dê o nome.',
            'O <b>Churros</b>, o corgi marrom, é homenagem ao cachorro do 1º do ranking: ele vem com esse nome.',
            'O bônus vale na ilha: os canteiros de lá rendem <b>+1</b> na colheita e o baú do dia vem com <b>+50% de moedas</b> (e diamante em 1 de cada 3). Ele passeia pela rua da vila: toque nele.',
            'O pesqueiro e o navio oceânico agora ficam fundeados mais longe do píer, sem tampar a praia.'] },
        { id: '2026-11-07-bandeiras', data: '07/11', titulo: 'Bandeiras novas e velas coloridas', itens: [
            'Na pintura do barco (Melhorias do mar), <b>9 bandeiras novas</b>: âncora, lua, peixe, caveira dourada, arco-íris, listrada, fazendinha, coroa e raio.',
            'A bandeira agora fica <b>do tamanho do barco</b>: no pesqueiro e no navio oceânico ela é maior, com mais detalhe, e tremula no mastro.',
            'Dá para pintar as <b>velas</b> também (do barco de pesca em diante), nas mesmas cores do casco. Vela dourada pede 1 pérola negra.',
            'De noite, no alto-mar, não aparece mais o quadrado escuro em volta do barco.'] },
        { id: '2026-11-06-guardar-navio', data: '06/11', titulo: 'Guardar para o navio', itens: [
            'No <b>celeiro</b>, o que o navio e a ilha vão pedir (tora, tábua naval, cravo, vela, carta náutica, marlim, pérola negra e os raros do mercador) tem o botão <b>Guardar para o navio</b>.',
            'O guardado não vai no "Vender tudo", nem na feira, nem nas oficinas (a serraria não gasta a tora guardada). O que ainda vai chegar também fica guardado, até juntar o que falta.',
            'A melhoria do navio e a obra da ilha usam o guardado, e o que elas gastam sai dele. Para vender de novo, é só tocar em <b>Soltar</b>.'] },
        { id: '2026-11-04-ilha-pirata', data: '04/11', titulo: 'O que só tem na ilha', itens: [
            'Na <b>Ilha da Caveira Dourada</b>, sementes que só crescem lá: <b>abacaxi</b> (nível 46), <b>cana-roxa</b> (50) e <b>especiarias</b> (54).',
            'A <b>bananeira</b> (48) no pomar da ilha, e quatro <b>oficinas piratas</b>, só lá: o <b>engenho pirata</b> (rapadura, 49), a <b>casa das especiarias</b> (tempero das Índias, 51), o <b>forno de bordo</b> (biscoito de bordo, 53) e a <b>despensa do navio</b> (ração de marinheiro, 55, que vale quase 17 mil).',
            'Elas não travam o nível: dá para subir sem ter. Na fazenda, o jogo avisa que é da ilha.'] },
        { id: '2026-11-04-bichos-chico', data: '04/11', titulo: 'Bichos, o Velho Chico mais valioso e a beleza até 70%', itens: [
            'Os <b>bichos</b>: a vaca, a ovelha, a galinha e o pato voltaram a ser os do começo do jogo, e a <b>búfala</b>, o <b>porco</b>, a <b>cabra</b> e o <b>coelho</b> ganharam desenho novo (no mapa e nos ícones).',
            'O <b>Peixe do Velho Chico</b> vale mais a cada nível: 2.500 até o nível 10 e <b>+6,2% a cada nível</b>, até <b>50 mil no nível 60</b>.',
            'A <b>beleza da fazenda</b> volta a dar até <b>70% de bônus nas vendas</b> para todo mundo: +1% a cada 5 de beleza (o caixote dá +10 por fora).',
            'A pescaria do alto-mar ficou sem a barra: quando a boia afundar, é só tocar na hora para fisgar.'] },
        { id: '2026-11-03-ilha', data: '03/11', titulo: 'Zarpar para a Ilha da Caveira Dourada', itens: [
            'O jogo agora vai até o <b>nível 60</b>. No <b>nível 46</b>, com o <b>kit de expedição</b> no barco, aparece o botão <b>Ilha</b> (e o <b>Zarpar</b> no alto-mar e no píer): o navio sai do píer, atravessa o mar e chega na <b>Ilha da Caveira Dourada</b>, do outro lado. O botão vira <b>Fazenda</b> para voltar.',
            'A ilha tem a <b>selva só dela</b>: palmeiras de coco, bananeiras, árvores de copa larga com flores e cipó, samambaias e helicônias, com a areia branquinha e a água rasa turquesa em volta.',
            'A ilha é uma <b>fazenda nova</b>: compre os 3 terrenos dela (<b>Praia do Cais</b> no 46, <b>Mata da Caveira</b> no 51 e <b>Enseada do Farol</b> no 56) e plante, ponha cercados, oficinas e enfeites como em casa. Cada terreno dá +12 canteiros.',
            'Na <b>vila do porto</b>, <b>uma obra por nível do 46 ao 60</b>: cais, trapiche, armazém, muralha, taverna, portão, farol, cabana do vigia, mercado pirata, toldo, âncora gigante, canhões de festa, estátua da sereia, casa do cartógrafo e, por último, a bandeira no alto do morro da Caveira Dourada. Toque na placa da próxima obra: cada uma pede moedas e materiais do barco, dá XP e aparece no lugar dela.',
            'Com o <b>cais</b> pronto, todo dia aparece um <b>X</b> num lugar diferente dos seus terrenos da ilha: toque nele e cave o baú enterrado (moedas de 60 mil para cima, às vezes diamantes e, de vez em quando, um raro).',
            'Conquistas novas nos níveis 50, 55 e 60 e na ilha completa, com diamantes.'] },
        { id: '2026-11-03-bichos', data: '03/11', titulo: 'Bichos redesenhados e o passo dos bonecos', itens: [
            'Os <b>bichos</b> foram redesenhados, maiores e com mais detalhe, e mexem as pernas quando andam: a vaca com as manchas e o úbere, a búfala com os chifres curvos, a ovelha fofinha, o porco com o rabinho enrolado, a cabra com a barbicha, a galinha com a crista, o pato e o coelho de orelha comprida.',
            'O <b>fazendeiro</b>, os <b>ajudantes</b>, os <b>banhistas</b> e as <b>visitas da porteira</b> agora <b>andam de verdade</b>, nas <b>4 direções</b>: de frente, de costas (a nuca e o cabelo) e de lado (de perfil), com as pernas dando o passo, o corpo subindo um pouquinho e o braço balançando.'] },
        { id: '2026-11-03-pesca', data: '03/11', titulo: 'Pescaria nova no alto-mar', itens: [
            'Agora a pescaria é uma <b>briga com o peixe</b>: quando a boia afundar, toque para fisgar e aparece a barra. <b>Segure (ou toque no ritmo)</b> para subir a zona verde e mantenha o peixe dentro dela até encher a barra de captura. Peixe grande foge mais rápido; vara melhor dá zona maior.',
            'O <b>peixe do mar vale no mínimo 5 mil</b>: sardinha 5.000, cavala 5.600, robalo 6.200, garoupa 7.000, dourado 8.000 e atum 9.500. Os pratos de peixe das oficinas valem o triplo dos ingredientes (sardinha em lata 60.780, sashimi 28.542 e caldeirada 39.690).',
            'No mar você pesca da popa do seu <b>navio novo</b> (o mesmo do píer). A forja agora faz cravos com 4 toras + 2 óleos.'] },
        { id: '2026-11-03-oficinas-jeito', data: '03/11', titulo: 'Oficinas com cara do que fazem, oficina dupla e janelas acesas', itens: [
            'Cada oficina mostra o que fabrica: a padaria tem forno de barro aceso, a forja tem bigorna e fogo, a adega tem barris e parreira, a queijaria tem as rodas de queijo, a peixaria tem peixe no varal, a tecelagem tem rolos de pano, a cafeteria tem sacos de café, e por aí vai.',
            '<b>Duas oficinas iguais lado a lado</b> (na mesma fileira, encostadas) viram <b>uma oficina dupla</b>: maior, com frontão, placa grande, portão duplo e quatro janelas. Cada uma continua funcionando do mesmo jeito.',
            'As <b>barracas da feira</b> foram redesenhadas: toldo listrado de cada cor, balcão de tábua e caixotes de fruta.',
            'De noite, as <b>janelas acendem</b> (casa, celeiro, casinhas e oficinas). A casa e as casinhas precisam de energia, como os lampiões.'] },
        { id: '2026-11-03-casas', data: '03/11', titulo: 'Casas novas, com mais detalhe', itens: [
            'A <b>casa da fazenda</b>, o <b>celeiro</b>, as casinhas e as <b>43 oficinas</b> foram redesenhados à mão, com mais detalhe: telhas, tábuas e pedras, janelas com floreira, venezianas, chaminé, varandinha, lampião e degrau de pedra.',
            'Cada oficina tem a sua cor e uma <b>placa com o produto</b> dela; as de comida ganharam toldo listrado. O celeiro tem o cata-vento de galo, o palheiro com feno e a porta grande com o X.',
            'No <b>inverno</b>, neve em cima dos telhados.'] },
        { id: '2026-11-03-navio', data: '03/11', titulo: 'O barco vira navio', itens: [
            'O barco atracado no píer agora é desenhado com tudo: convés de tábuas, costado com friso, portinholas, mastros, velas, cordame e a sua bandeira. Ele <b>cresce</b> a cada nível (bote, traineira, barco de pesca, pesqueiro e o <b>navio oceânico</b> de dois mastros) e mostra as peças que você comprou.',
            'O barco agora é <b>montado com materiais</b>: o <b>ipê-amarelo</b> (pomar, 32) dá toras; a <b>serraria naval</b> (33) faz tábuas, a <b>forja</b> (36) faz cravos, a <b>velaria</b> (39) faz velas e a <b>cartografia</b> (42) faz cartas náuticas.',
            'O píer ficou caprichado: pilares com musgo, frades de amarração, barris, caixas e a corda segurando o navio.',
            'Com o navio oceânico e o kit de expedição, no nível 46 ele zarpa para a primeira ilha (na próxima parte).'] },
        { id: '2026-11-03-musicas4', data: '03/11', titulo: 'As 4 músicas em sequência', itens: [
            'Agora são <b>4 músicas</b>, tocando uma atrás da outra, de dia e de noite. Depois da última, volta para a primeira.',
            'No <b>rádio</b> da feira: música anterior, próxima, ou toque numa da lista para ouvir.'] },
        { id: '2026-11-03-praia', data: '03/11', titulo: 'A praia ganhou vida', itens: [
            'De dia, cada <b>cadeira</b> e <b>guarda-sol</b> tem o seu banhista: ele chega andando, senta, vai <b>nadar</b> no mar, volta, vai <b>comprar</b> na barraca de coco ou de milho, senta comendo e depois vai embora. Daí vem outra pessoa.',
            'Também tem gente só <b>passeando</b> pela areia, parando na barraca ou dando um mergulho.',
            'Quanto mais coisa você põe na praia (cadeiras, guarda-sóis, barracas, enfeites), mais gente aparece. Praia com pouca opção fica vazia.'] },
        { id: '2026-11-03-novo', data: '03/11', titulo: 'Selo de Novo na Loja e no Construir', itens: [
            'Quando você sobe de nível (ou chega coisa nova numa atualização), o que liberou aparece com o selo <b>Novo</b> na Loja (sementes, animais e ajudantes) e no Construir.',
            'Os botões da Loja e do Construir e as abas mostram quantas novidades tem para ver. Abriu, viu: o selo some na próxima vez.'] },
        { id: '2026-11-03-luva', data: '03/11', titulo: 'A luva do Perks leva a muda inteira', itens: [
            'Visitando um vizinho, a <b>luva do Perks</b> passa pelo alarme e agora leva a <b>muda inteira</b>: tudo o que o dono colheria (a cerca não segura), e o canteiro dele fica arado.',
            'Sem luva, pegar continua igual: 2 ou 3 por canteiro, até a metade.'] },
        { id: '2026-11-03-radio', data: '03/11', titulo: 'Músicas novas e o rádio da feira', itens: [
            '<b>Três músicas novas</b>: duas para o dia e uma para a noite. Quando o céu escurece ou clareia, a música troca sozinha.',
            'Tem um <b>rádio</b> na feira, embaixo das barracas (todo mundo tem). Toque nele para abaixar ou aumentar o volume e pular para a próxima música do dia ou da noite.'] },
        { id: '2026-11-03-oficinas', data: '03/11', titulo: 'Tela das oficinas', itens: [
            'Nova tela <b>Oficinas</b> (no menu): todas as suas oficinas, separadas por tipo, com o que cada uma está fazendo, o tempo que falta, o estoque e <b>por que parou</b>.',
            '<b>Pegar tudo</b> leva os produtos prontos de todas para o celeiro, e <b>Encher todas</b> reparte os ingredientes do celeiro entre elas (as que dão mais lucro primeiro).',
            'Dá para melhorar o nível de cada tipo, encher uma por uma, ver os detalhes ou ir até ela na fazenda.'] },
        { id: '2026-11-03-chao', data: '03/11', titulo: 'O chão novo', itens: [
            'O <b>chão</b> da fazenda ganhou textura nova em pixel art: vários tons de grama, tufos com a ponta clara, campinhos de flores na primavera, capim seco no verão, folhas caídas no outono e neve com sombras no inverno.',
            'Os <b>caminhos de terra</b> agora têm borda arredondada, com a grama invadindo a beirada e pedrinhas no meio. O galinheiro e a feira também.'] },
        { id: '2026-11-03-gerente', data: '03/11', titulo: 'Modo gerente e a mata nova', itens: [
            'Novo <b>Modo gerente</b> (no menu): todos os seus canteiros numa grade, cada um com a <b>barra de progresso</b> e o tempo que falta. Filtre os prontos, os que estão crescendo e os que precisam de você, e colha, cuide, are ou plante em lote dali mesmo.',
            'Toque num canteiro da grade e a câmera vai até ele.',
            'A <b>mata</b> em volta da fazenda ganhou árvores novas, em pixel art bem mais detalhada, com sombra no chão: cerejeiras floridas na primavera, folhas laranja no outono e pinheiros com neve no inverno. É o começo da textura nova do jogo.'] },
        { id: '2026-11-01-ameaca', data: '01/11', titulo: 'Invasão: os ETs ficam mais fortes', itens: [
            'Na <b>Invasão de Varginha</b>, quanto mais pontos você tem, <b>mais vida</b> os ETs e o chefão têm para você: a cada 1.000 pontos, +50%.',
            'O selo <b>ETs ×2</b> (×3, ×4…) no alto da sala mostra a sua ameaça. O bônus de derrubar um ET sobe junto.',
            'Quem está começando continua com os ETs fracos: cada um tem a sua ameaça.'] },
        { id: '2026-11-01-et-dourado', data: '01/11', titulo: 'Invasão: ET dourado e mais chefões', itens: [
            'Na <b>Invasão de Varginha</b>, o <b>ET chefão</b> agora desce a cada <b>20 minutos</b> (antes era de hora em hora).',
            'De vez em quando aparece um <b>ET dourado</b> só para você, num lugar diferente da tela. Toque nele em 15 segundos e ganhe <b>+50 pontos</b>.',
            'Se não tocar, os seus toques e as armas automáticas <b>param de valer</b> até você tocar nele. É para barrar quem usa robô de clique: quem joga de verdade nem sente.'] },
        { id: '2026-10-31-ajustes', data: '31/10', titulo: 'Ajustes: botões, som e ícones', itens: [
            'No <b>Construir</b>, os botões Mover, Guardar, Vender e <b>Pronto</b> cabem na tela do celular (o Pronto ficava cortado).',
            'A <b>música para</b> quando você sai do jogo (outro aplicativo, celular bloqueado ou outra aba) e volta quando você volta.',
            'Os ícones da Invasão, dos Itens, dos Funcionários, do depósito e das armas ganharam desenho em <b>pixel art</b>, como o resto do jogo.'] },
        { id: '2026-10-31-praia', data: '31/10', titulo: '🏖️ A praia com vendedores', itens: [
            'A <b>praia ganhou movimento</b>: de dia aparecem <b>banhistas</b> nos guarda-sóis e nas cadeiras, e fregueses nas barracas.',
            'A <b>barraca de coco</b> agora <b>vende</b> o coco do seu celeiro para eles, a 140 cada (no celeiro vale 70), e tem o <b>carrinho de milho</b> novo (Construir → Praia), que vende o milho cozido a 50 (no celeiro, 12).',
            'Quanto mais conforto na areia, mais vendem: cada barraca vende 6 por hora, mais 2 por guarda-sol e 1 por cadeira, castelo ou coqueiro da praia (até +20). O caixa junta até 8 h: <b>toque na barraca para recolher</b>.'] },
        { id: '2026-10-31-funcionarios', data: '31/10', titulo: '👷 Funcionários num lugar só', itens: [
            'No menu tem <b>👷 Funcionários</b>: todos os ajudantes numa tela, com o nível, a energia, se está trabalhando ou descansando e quanto já fez hoje.',
            'Dali dá para <b>contratar, evoluir, mandar descansar, demitir</b> e ver os detalhes de cada um, sem ir na Loja.'] },
        { id: '2026-10-31-itens', data: '31/10', titulo: '🎒 Itens especiais e a pérola negra', itens: [
            'No menu tem <b>🎒 Itens</b>: os seus itens raros num lugar só. Os que dá para usar (os prêmios do evento da semana e a pérola negra) têm o botão <b>Usar</b>, e os materiais mostram para que servem.',
            'A <b>pérola negra</b> agora também dá para usar: liga <b>12 h de +50% na colheita</b>. Ela continua servindo nas melhorias e na pintura do barco.'] },
        { id: '2026-10-31-deposito', data: '31/10', titulo: 'Depósito no Construir e trocar o nome', itens: [
            'No <b>Construir</b>, o <b>Guardar</b> agora guarda de verdade: o item sai inteiro da fazenda e vai para o <b>depósito</b> (ideia do Francisco). Ele aparece com 📦 e o número na barra (e na aba <b>Guardados</b>); colocar de novo é <b>de graça</b>. Para reorganizar a fazenda: guarde o que quer mudar e vá colocando com calma.',
            'O que o Guardar fazia antes virou o botão <b>Vender</b>: tira o item e devolve metade do que você pagou.',
            'No <b>Perfil</b>, dá para <b>trocar o nome</b> por 30 diamantes.'] },
        { id: '2026-10-31-menu', data: '31/10', titulo: 'Menu que rola e XP com letra', itens: [
            'No celular, o <b>menu (☰) rola</b>: dá para chegar até Ajuda, Som e Sair, que ficavam escondidos atrás da barra de baixo.',
            'O <b>XP</b> no alto da tela também ficou curto: 1.315.314/1.346.711 virou <b>1,31M/1,34M</b>.'] },
        { id: '2026-10-31-invasao', data: '31/10', titulo: '👽 Invasão de Varginha: domingo, das 15h à meia-noite', itens: [
            'Em homenagem ao ET de Varginha, a nave pousou na fazenda! No <b>domingo (1/11), das 15h à meia-noite</b>, abre a <b>sala da invasão</b> (botão 👽 Invasão no menu): todo mundo que entrar se vê lá dentro, com a nave lá em cima e os ETs descendo.',
            '<b>Toque nos ETs</b>: o seu fazendeiro atira e cada acerto vale pontos. De hora em hora desce um <b>ET chefão</b>, que vale muito mais.',
            'Com moedas, compre <b>armas</b>: forcado elétrico (mais dano por toque), espantalho-robô, trator-canhão e drone pulverizador (atiram sozinhos). O preço sobe a cada nível.',
            '<b>Todo mundo que pontuar ganha</b>: o 1º leva <b>40 diamantes e 4 milhões de moedas</b>, o 2º 30 e 3 milhões, e cada lugar seguinte leva 3/4 do anterior, até 1 diamante. A sala abre no nível 10.',
            'E os números grandes ficaram curtos: no alto da tela e no perfil, 1.000 vira <b>1k</b> e 1.000.000 vira <b>1M</b> (tocando, aparece o número inteiro).'] },
        { id: '2026-10-30-musica', data: '30/10', titulo: 'Música sem pausa', itens: [
            'As duas músicas da fazenda agora tocam <b>em loop sem parar</b>: acabou a pausa no fim e o silêncio antes de recomeçar. A volta para o começo cai no ritmo, sem dar para perceber a emenda.'] },
        { id: '2026-10-30-fabrica', data: '30/10', titulo: 'A fábrica automática trabalhando', itens: [
            'A <b>fábrica automática</b> é um pedaço do celeiro em qualquer lugar: encoste um cano nela e a rede pega e guarda no celeiro por ela, sem precisar levar o cano até o celeiro.',
            'Agora dá para <b>ver os itens</b> saindo da fábrica para as oficinas e voltando para ela pelo cano (antes, com a rede ligada só pela fábrica, eles não apareciam).',
            'E ela se mexe: as luzinhas correm, a telinha mostra o item que está passando, sai mais fumaça e uma faísca na porta quando um item entra ou sai.'] },
        { id: '2026-10-25-premios', data: '25/10', titulo: 'Os prêmios do evento agora têm uso', itens: [
            'No celeiro, os prêmios do evento da semana ganharam o botão <b>Usar</b>: o prêmio é gasto e liga um bônus. <b>Troféu de ouro</b>: 24 h de XP em dobro e plantas 2x mais rápidas. <b>Troféu de prata</b>: 24 h de XP em dobro. <b>Troféu de bronze</b>: 12 h de XP em dobro.',
            '<b>Ampulheta dourada</b>: 24 h de plantas 2x mais rápidas (o que plantar nasce com metade do tempo pronto). <b>Cofrinho de ouro</b>: 24 h de +50% nas vendas do celeiro (menos no que veio da feira). <b>Balança de ouro</b>: 24 h de +50% na colheita. <b>Sacola de ouro</b>: 24 h de ajudantes em dobro.',
            'Usar outro igual com o bônus ligado soma o tempo, e bônus diferentes valem juntos. O que está ligado aparece no alto do celeiro. Se preferir, ainda dá para vender o prêmio na feira.'] },
        { id: '2026-10-24-feira-celular', data: '24/10', titulo: 'A feira cabe no celular', itens: [
            'Na feira, os anúncios com preço alto ou com nome de vendedor comprido saíam da tela no celular e o botão <b>Comprar</b> ficava cortado. Agora tudo cabe, e os preços grandes aparecem com ponto (240.000).',
            'O mesmo acerto vale para o valor total do celeiro e para a tela do evento da semana.'] },
        { id: '2026-10-24-vender-qtd', data: '24/10', titulo: 'Escolha quanto vender no celeiro', itens: [
            'No celeiro, o botão <b>Vender</b> de cada item agora pergunta <b>quantos</b>: digite o número, use o − e o +, arraste a barra ou toque em 1, 10, Metade ou Tudo. O valor em moedas aparece antes de vender.',
            'Começa em tudo, então para vender tudo é só confirmar. O "Vender tudo" lá embaixo continua igual.'] },
        { id: '2026-10-24-lotes', data: '24/10', titulo: 'Plantar tudo com mais de 100 canteiros', itens: [
            'Quem tem <b>mais de 100 canteiros</b> não conseguia plantar, arar ou colher tudo de uma vez: os canteiros piscavam e vinha "Ação inválida". Agora o jogo manda em partes, uma depois da outra, e faz todos.',
            'O mesmo vale para pegar ou ajudar em muitos canteiros do vizinho e para cuidar de mais de 20 bichos de uma vez.'] },
        { id: '2026-10-24-motivo', data: '24/10', titulo: 'O jogo diz por que não deu', itens: [
            'Ao plantar, arar ou ajudar vários canteiros de uma vez, se algum não der, aparece o <b>motivo</b> (por exemplo: "Are o canteiro antes de plantar", "Moedas insuficientes" ou "Sem energia") e em quantos canteiros. Antes os canteiros só piscavam e nada acontecia.',
            'Na fazenda do vizinho, se a erva, a praga ou a seca já tiverem sido cuidadas pelos ajudantes ou pelas máquinas dele, o jogo avisa e atualiza a fazenda na hora.',
            'Quando aparecer "Algo deu errado", agora vem um <b>código</b> no fim. Mande o print para o dono do jogo que ele descobre a causa.'] },
        { id: '2026-10-20-demitir', data: '20/10', titulo: 'Dá para demitir o ajudante', itens: [
            'Na tela do ajudante (Loja → Ajudantes → Ver), o botão <b>Demitir</b>: o ajudante sai da fazenda com os níveis que tinha, e as moedas pagas não voltam.',
            'Cada demissão deixa contratar e evoluir aquele ajudante <b>50% mais caro</b>, e soma: 1,5x, depois 2,25x... Os outros ajudantes não mudam.'] },
        { id: '2026-10-20-regra-nivel', data: '20/10', titulo: 'Regra nova: para subir de nível, tenha tudo dos seus níveis', itens: [
            'Votada no grupo: o XP não é mais a única coisa. Para passar de um nível, é preciso ter na fazenda <b>tudo o que conta daquele nível e dos de baixo</b>: as oficinas, os cercados, as máquinas, a energia e as árvores do pomar. Enfeites, caminhos e casas não contam.',
            '<b>Ninguém caiu de nível</b> e nada saiu da fazenda: você continua no seu nível, e o XP continua contando. Só passa para o próximo depois de ter o que falta.',
            'A barra de XP mostra o que falta, e na hora de construir o que falta aparece com um <b>!</b>.'] },
        { id: '2026-10-20-leve', data: '20/10', titulo: 'O jogo mais leve', itens: [
            'Cada ação agora manda bem menos coisa para o servidor e de volta (a loja e as sementes só vêm quando mudam), para o jogo não travar quando tem muita gente jogando.',
            'As conquistas aparecem em até 1 minuto depois de feitas.'] },
        { id: '2026-10-19-sem-travar', data: '19/10', titulo: 'O jogo sem travar e o XP por canteiro', itens: [
            'O jogo estava travando com todo mundo ajudando os vizinhos. O <b>Ajudar tudo</b> agora vai numa chamada só (eram até 8), e o servidor não precisa mais montar a conta da energia na hora.',
            'Acabou o limite de 30 ajudas por vizinho: a fazenda inteira dá XP. Em cada canteiro, <b>colher, arar e plantar dão XP 1 vez por dia</b>; de novo no mesmo canteiro, a ajuda vale para o dono, mas sem XP.',
            'Continua: até juntar o XP de 1 nível inteiro no dia ajudando, vale cheio; depois, cada ajuda vale 1/4.'] },
        { id: '2026-10-19-freio', data: '19/10', titulo: 'Ajudar os vizinhos: com limite de novo', itens: [
            'A ajuda sem limite deixou subir dezenas de níveis numa noite só. Agora: cada vizinho dá XP em até <b>30 ajudas por dia</b> (depois, a ajuda continua valendo para o dono).',
            'Até juntar o XP de <b>1 nível inteiro</b> no dia ajudando, vale cheio; depois disso, cada ajuda vale <b>1/4</b>. A faixa da visita mostra quanto você já juntou.',
            'A sequência vai até <b>+50%</b> (+5% por vizinho), a fazenda abandonada dá <b>+25%</b> e plantar lá vale 2 ajudas.'] },
        { id: '2026-10-19-raros', data: '19/10', titulo: 'Loja de raros e vales do calendário', itens: [
            'Na Loja → Diamantes, a <b>loja de raros</b>: madeira nobre, corda naval, pedra de cantaria, ferro forjado, âncora, leme dourado, pérola negra e luva do Perks, por diamantes. Até 2 compras por semana.',
            'O <b>café</b> e o <b>XP em dobro</b> do calendário agora viram <b>vales</b>: ficam guardados e você liga quando quiser (no calendário ou na Loja → Diamantes). Usar com ele já ligado soma o tempo.'] },
        { id: '2026-10-19-vizinhos', data: '19/10', titulo: 'Ajudar os vizinhos sem limite', itens: [
            'Ajudar os vizinhos agora dá XP <b>sem limite</b>: cada ajuda vale 0,30% do seu nível, e o XP em dobro soma por cima.',
            '<b>Sequência:</b> cada vizinho diferente que você ajuda em até 10 minutos dá +10% de XP, até +100%. A faixa da visita mostra a sua sequência.',
            'Dá para <b>coletar o produto pronto dos bichos</b> do vizinho (vai para o celeiro dele), e a <b>ração sai do seu celeiro</b>.',
            'Na roça do vizinho: <b>limpar</b> 2 murchas por dia, <b>colher para o dono</b> e <b>arar</b> os vazios. Na fazenda <b>abandonada</b> (dono sumido há mais de 3 dias), tudo vale <b>+50% de XP</b> e dá para <b>plantar com o seu dinheiro</b> (5 ajudas por canteiro). Quando o dono volta, ele vê o que você fez.',
            'O <b>alarme sem energia</b> avisa: um raio vermelho pisca em cima dele, o jogo avisa quando a bateria zera e, ao voltar, conta quanto tempo ele ficou desligado.',
            'O <b>Perks</b> agora aparece bem mais vezes.'] },
        { id: '2026-10-19-melhorias', data: '19/10', titulo: 'Oficina nível 2 e 3 e melhorias de diamante', itens: [
            'Toque numa <b>oficina</b>: dá para subir ela para o <b>nível 2</b> (100 mil) e o <b>nível 3</b> (400 mil). A receita fica 15% e 30% mais rápida, em todas as oficinas daquele tipo.',
            'Na Loja → Melhorias, as novas <b>de diamante</b>: turno de 12 h dos ajudantes (150), cesto do Bira com 24 peixes (80), cesto do Seu Nonato +50% (80), fila de 15 receitas nas oficinas (100) e a 5ª e a 6ª barraca da feira (100 e 150).'] },
        { id: '2026-10-18-luzes', data: '18/10', titulo: 'Alarmes e luzes gastam energia', itens: [
            'Para quem já tem energia elétrica na fazenda: cada <b>alarme</b> agora gasta <b>5 ⚡ por hora</b> (era 1).',
            '<b>De noite</b>, cada luz gasta <b>1 ⚡ por hora</b>: a casa da fazenda, cada casinha e cada lampião. Se a bateria zerar, as luzes apagam e voltam quando a energia voltar.',
            'Quem ainda não tem energia elétrica (antes do nível 16) continua como sempre: alarmes e luzes de graça.'] },
        { id: '2026-10-18-oficinas', data: '18/10', titulo: 'Oficinas rendendo mais que o triplo', itens: [
            'Tudo que sai das <b>oficinas</b> agora vale <b>3,2 vezes</b> o que entra nele (antes era 1,7x). Exemplos: o queijo foi de 240 para <b>450</b>, o vinho de 470 para <b>880</b> e a moqueca de 840 para <b>1.585</b>.',
            'Quem faz produto com outro produto (roupa com fio e tecido, bombom com chocolate e açúcar) ganha em cada etapa: a roupa foi de 1.890 para <b>6.785</b>.',
            'As plantas, as frutas, o leite, os ovos e os peixes continuam com o mesmo preço.'] },
        { id: '2026-10-18-moedas', data: '18/10', titulo: 'Diamante vira moeda e baús mais baratos', itens: [
            'Na Loja → Diamantes, dá para <b>trocar 10 diamantes por moedas</b>: são 2.000 moedas por nível seu (no nível 30, 60 mil). Quanto mais alto, maior o pacote.',
            'Os <b>baús da sorte</b> ficaram pela <b>metade do preço</b>: madeira 25 mil, prata 125 mil e ouro 500 mil. A chance de diamante e de item raro é a mesma de antes.',
            'O <b>reator nuclear</b> ganhou desenho novo: torre de resfriamento soltando vapor e a cúpula com a janela verde brilhando (sem aquele quadrado).',
            'Ninguém mais fica preso tremendo na beira da água: ajudantes, bichos, o fazendeiro e as visitas <b>entram na água</b> e ficam pela metade, como os patos (no lago, nos laguinhos e no mar).',
            'O <b>bebedouro</b> dos cercados de vaca e ovelha aparece inteiro.'] },
        { id: '2026-10-18-leve', data: '18/10', titulo: 'Arrastar o mapa sem travar', itens: [
            'O jogo agora desenha <b>só o pedaço da fazenda que aparece na tela</b>, e não a fazenda inteira a cada quadro. Nas fazendas grandes, arrastar o mapa ficou até <b>2 a 3 vezes mais leve</b>, principalmente no celular.'] },
        { id: '2026-10-18-pergunta', data: '18/10', titulo: 'Sem janelinha do navegador', itens: [
            'Quando o jogo pergunta antes de gastar (melhorias, baús, diamantes, píer, luvas do Perks…), a pergunta aparece <b>dentro do jogo</b>, e não mais na janelinha do navegador.'] },
        { id: '2026-10-18-clima2', data: '18/10', titulo: 'Tela do clima mais fácil', itens: [
            'A parte de <b>tempestade e furacão</b>, na tela do clima, ficou mais curta: o que pode estragar e como arrumar, em duas linhas.'] },
        { id: '2026-10-18-usina', data: '18/10', titulo: 'A usina vai em qualquer lugar', itens: [
            'A <b>Pequena central hidrelétrica</b> vem com o <b>próprio tanque d\'água</b>: dá para pôr em qualquer lugar da fazenda, sem rio nem lago. Agora o desenho mostra o tanque embaixo da roda.'] },
        { id: '2026-10-18-abas', data: '18/10', titulo: 'Abas fixas na loja', itens: [
            'As <b>abas</b> da loja, da feira e dos outros painéis ficam <b>presas lá em cima</b> enquanto você rola a lista: dá para trocar de aba sem subir tudo de novo.',
            'Na Loja → Terrenos, os 10 terrenos ficam numa <b>lista só</b>; os 3 da direita aparecem marcados como "à direita da fazenda".'] },
        { id: '2026-10-18-direita', data: '18/10', titulo: 'Terrenos à direita, mais energia e mais dinheiro', itens: [
            'Do nível 29 em diante dá para comprar <b>3 terrenos novos à direita</b>: a Serra do leste (nível 29), o Planalto do leste (33) e o Cerrado do leste (38). Não precisa ter o litoral antes. Cada um dá +10 canteiros e mais espaço para construir. Toque na placa no mapa ou vá na Loja → Terrenos.',
            '<b>Mais energia antes do 29</b>: o limite de painéis solares e turbinas sobe 1 por nível do 17 ao 29, os geradores a biomassa vão até 6 e chegou a <b>Pequena central hidrelétrica</b> (nível 20): 120 ⚡/h sem parar, de dia e de noite.',
            '<b>Mais dinheiro até o nível 29</b>: tudo vendido no celeiro rende <b>+50%</b>. Do 30 ao 34 a ajuda vai diminuindo.',
            'Na feira, agora dá para fazer <b>50 compras por dia</b> (eram 40).',
            'Conquista nova: <b>Compra milionária</b>, para quem pagar 1 milhão de moedas numa compra só.'] },
        { id: '2026-10-18-agua3', data: '18/10', titulo: 'Ninguém mais no canto da água', itens: [
            'Os ajudantes, as visitas e o fazendeiro contornam o lago <b>por fora das pedras</b>: nada de ficar parado no canto, em cima da borda ou com meio corpo na água.',
            'Na praia, a <b>beira do mar</b> mexe de verdade: quando a onda volta aparece a areia molhada, e não sobra mais aquela linha azul reta.',
            'Os peixes só nadam dentro da água (nada passando por cima das estacas do píer).',
            'O servidor ficou mais paciente: nos horários cheios, a fazenda não dá mais erro ao abrir ou ao fazer uma ação.'] },
        { id: '2026-10-18-clima', data: '18/10', titulo: 'A tela do clima, a tempestade e o furacão', itens: [
            'Toque no <b>clima</b>, lá em cima: abre a <b>tela do clima</b>, com as próximas 24 horas, o que cada clima faz nos canteiros e na energia e quanto do dia cada um ocupa em cada estação.',
            'De vez em quando a chuva vira <b>tempestade</b> com raios (no inverno, nevasca) e a ventania vira <b>furacão</b>. Na tempestade a turbina dá 20 ⚡/h; no furacão, 40.',
            'Em cada tempestade ou furacão, cada <b>painel solar</b> e cada <b>turbina</b> tem 1 chance em 250 de entrar em <b>sobrecarga</b>: solta fumaça e para de gerar até o conserto. Toque nele para consertar (20% do preço) ou deixe com o <b>eletricista</b>, que conserta sozinho.',
            'No furacão, cada canteiro plantado também tem 1 chance em 250 de ser arrancado. A <b>estufa elétrica</b> protege os canteiros em volta dela. Até o nível 4, nada estraga.'] },
        { id: '2026-10-18-visitas', data: '18/10', titulo: 'Visita a cada 10 minutos', itens: [
            'Chega uma <b>visita na porteira</b> a cada <b>10 minutos</b> (antes era a cada 3 horas). Cada pedido é menor que o de antes, mas no dia rende mais.',
            'Os pedidos <b>crescem com o seu nível</b>: mais quantidade e, do nível 15 em diante, também produtos das oficinas, dos bichos e do pomar.',
            'Do nível 5 em diante, às vezes a visita pede algo que <b>o seu nível ainda não faz</b>: compre na feira ou toque em <b>Pedir no chat</b> para alguém te ajudar. Esse pedido paga o <b>dobro do celeiro e 3x o XP</b>.',
            'O mercador e o Perks continuam como antes: raros (o Perks mais ou menos a cada 4 dias, o mercador a cada 12) e esperando até 3 horas na porteira.'] },
        { id: '2026-10-18-agua2', data: '18/10', titulo: 'A água refeita', itens: [
            'A água do lago, do laguinho dos patos e do <b>mar</b> foi refeita: brilhinhos que acendem e apagam, <b>peixes nadando</b> de um lado para o outro, a espuma da onda indo e voltando na areia e, de vez em quando, um peixe pulando.',
            'Os <b>patos</b> nadando ficam com metade do corpo dentro da água; fora dela, aparecem inteiros.',
            'O laguinho dos patos ficou menor, com chão em volta: o cuidador anda à direita e embaixo dele.'] },
        { id: '2026-10-18-energia', data: '18/10', titulo: 'A conta da energia e o reator forte', itens: [
            'No painel da <b>energia</b> (toque no ⚡ lá em cima) aparece a conta, como no Cities: Skylines: quanto a fazenda <b>gera</b> em média por hora e quanto <b>gasta no máximo</b>, com tudo trabalhando. Ao lado do ⚡, um ▲ verde quando sobra e um ▼ vermelho quando falta.',
            'O <b>reator</b> agora dá <b>700 ⚡/h</b> (500 na onda de calor; eram 120), e no <b>nível 40</b> libera o 2º reator. Com tudo no máximo, a fazenda fica no positivo até sem o eletricista.',
            'A radiação do reator é sorteada a cada <b>30 minutos</b>: mais bichos radioativos dando produto de 2 em 2 minutos.'] },
        { id: '2026-10-18-agua', data: '18/10', titulo: 'Vender rápido e água de verdade', itens: [
            '<b>Vender produtos</b> agora vai tudo de uma vez: o jogo não fica mais parado alguns segundos.',
            'Ninguém mais anda em cima da água: o fazendeiro, os ajudantes e as visitas contornam o lago e o laguinho dos patos (os patos continuam nadando).',
            'A água do lago e do laguinho dos patos <b>mexe</b>: ondinhas, brilhos e, de vez em quando, um peixe pulando.',
            'Os <b>baús da sorte</b> não dão mais moedas: só itens, diamantes e, bem raramente, um item raro.'] },
        { id: '2026-10-17-conteudo2', data: '17/10', titulo: 'Cabra, búfala, peixes do mar e ajudantes 5 estrelas', itens: [
            '<b>Cabra</b> (nível 33) e <b>búfala</b> (38), com o capril e o curral delas e as cuidadoras <b>Dona Zefa</b> e <b>Seu Badu</b>. A <b>queijaria de búfala</b> (40) faz mussarela.',
            'Os peixes do mar viram receita: <b>enlatados</b> (33, sardinha em lata), <b>sushi</b> (39, sashimi) e <b>caldeirada</b> (42).',
            '<b>Ajudantes nos níveis 4 e 5</b>: o 4 libera no nível 35 e o 5 no 42. Trabalham 150 e 240 tarefas por hora; o eletricista economiza 60% e 67%; os cuidadores deixam os bichos 40% e 50% mais rápidos.',
            'Melhorias novas: <b>adubo 4</b> (36), <b>pomar fértil 3</b> (39) e <b>mais pés 3</b> (41).'] },
        { id: '2026-10-17-viagens', data: '17/10', titulo: 'Itens pelo cano', itens: [
            'Depois de mudar uma oficina ou um baú de lugar, os itens não aparecem mais voando por cima da fazenda: só passam pelo cano.'] },
        { id: '2026-10-17-tocar-mover', data: '17/10', titulo: 'Mudar de lugar com um toque', itens: [
            'No <b>Construir</b>, toque numa oficina, casa, máquina ou enfeite que já está na fazenda para pegar e mudar de lugar, mesmo com outro item escolhido na barra (antes aparecia "não cabe aqui"). Se o lugar novo não couber, ele continua na mão até você escolher outro.'] },
        { id: '2026-10-17-mover', data: '17/10', titulo: 'Mover ficou mais leve', itens: [
            'Mover oficinas e outros itens de lugar não trava mais o jogo, mesmo movendo várias coisas seguidas: o item vai para o lugar novo na hora e os canos já mostram a ligação nova.'] },
        { id: '2026-10-17-conteudo', data: '17/10', titulo: 'Árvores, praia e o baú da sorte', itens: [
            'Do <b>nível 31 ao 45</b> tem árvore nova a cada 3 níveis: <b>coqueiro</b> (31), <b>cajueiro</b> (34), <b>açaizeiro</b> (37), <b>cupuaçuzeiro</b> (40) e <b>castanheira</b> (43). Cada uma tem a sua oficina no nível seguinte: cocada, cajuína, açaí na tigela, creme de cupuaçu e paçoca.',
            '<b>Sementes de estação</b> novas: maracujá (verão, 33), mexerica (inverno, 36), caqui (outono, 39) e lichia (primavera, 42). Fora da estação, só na estufa.',
            '<b>Praia</b> (Construir → Praia): guarda-sol, cadeira, castelo de areia, barraca de coco e coqueiro, só na areia do Litoral.',
            '<b>Baú da sorte</b> (Loja → Baús): madeira por 50 mil, prata por 250 mil e ouro por 1 milhão. Vem de tudo, até item raro, mas é sorte: quase sempre volta menos do que custou.'] },
        { id: '2026-10-17-numeros', data: '17/10', titulo: 'Preços novos e diamantes rendendo mais', itens: [
            'Do <b>nível 20 em diante</b> as moedas estavam sobrando: o que libera do 20 para cima (construções, oficinas, árvores do pomar e os terrenos 6 e 7) ficou <b>2,5 vezes mais caro</b>, e as <b>melhorias</b> e <b>evoluir ajudante</b>, 2 vezes. As sementes continuam com o mesmo preço.',
            'Guardar uma construção devolve a metade do que <b>você pagou</b> por ela.',
            '<b>Triturador</b>: agora custa 40 mil e gasta 15 ⚡ por receita, e dá +50% (uma receita sim, outra não, sai 1 produto a mais) em vez do dobro.',
            'O que os <b>ajudantes, robôs e baús colhem dá metade do XP</b> (antes não dava nada). <b>Missões</b> e <b>visitas</b> dão bem mais XP no fim do jogo, e a mascate aduba mais canteiros.',
            '<b>Alface</b> cresce em 5 min. Adega e vinícola ficaram em 2 h, geleia em 1 h e queijo em 1 h 30.',
            '<b>Diamantes</b>: 1 enche 150 ⚡, o café dos ajudantes dura 4 h, salvar murchas custa 1 a cada 25 plantas e colher agora custa 1 a cada 4 h que faltam.',
            '<b>Conquistas dão diamantes</b>: os níveis 10, 15, 20, 25, 30, 35 e 40 dão o número do nível; o 45, 100; o Velho Chico, 20; o marlim, 50. Quem já tinha ganhou agora.'] },
        { id: '2026-10-17-leve', data: '17/10', titulo: 'Servidor mais leve', itens: [
            'O aviso de <b>servidor sobrecarregado</b> deve aparecer bem menos: o trabalho dos ajudantes, dos robôs e dos baús ficou de 2 a 5 vezes mais rápido no servidor, principalmente quando você volta depois de horas fora.',
            'Nada muda no que eles fazem: colhem, plantam e cuidam igual a antes.',
            'O placar do evento atualiza de minuto em minuto, e o chat busca mensagens novas de 10 em 10 segundos.',
            'A virada da semana do evento (sexta às 22h) não trava mais o jogo de ninguém.'] },
        { id: '2026-10-17-seguranca', data: '17/10', titulo: 'Jogo mais justo e seguro', itens: [
            'Fechamos brechas que davam diamantes, itens e XP de graça para quem mexia no jogo por fora. Quem joga normal não perde nada.',
            '<b>Evento da semana</b>: o XP comprado com diamantes não conta mais no ranking, o convite conta quando o amigo chega ao <b>nível 10</b> e, na barraca, a mesma pessoa do outro lado vale no máximo 25% do total.',
            '<b>Fazenda completa</b> (do 20 em diante): o XP de arar e plantar agora vem junto na colheita (+2).',
            '<b>Calendário</b>: as moedas ficaram bem maiores (crescem com o presente do nível) e a trilha dourada troca a luva do Perks por peças do píer.',
            'A <b>doceira</b> volta a pedir os produtos novos das oficinas, tem <b>conquista nova nos níveis 15, 30, 35 e 40</b> (quem já passou ganha na hora) e o caminho dos níveis mostra também as melhorias da fazenda.'] },
        { id: '2026-10-17-calendario', data: '17/10', titulo: 'Calendário de prêmios e mais canteiros', itens: [
            'No menu tem o <b>Calendário</b>: um prêmio por dia, 28 dias. Faltou um dia? Não perde: pega o seguinte. Os dias 7, 14, 21 e 28 dão diamantes.',
            'A <b>trilha dourada</b> (com diamantes) dá um prêmio a mais todo dia e, no dia 28, o <b>Fazendeiro de ouro</b>, que só sai lá.',
            'Agora você ganha <b>+2 canteiros a cada nível até o 45</b> (antes parava no 25).',
            'No caminho dos níveis, as melhorias do mar ganharam figuras de verdade: barco, vara, motor, sonar, caixa de gelo, rede e bússola.',
            'O <b>Faísca</b> saiu do meio da plantação: agora com um alicate na mão, ele fica no meio dos painéis solares, turbinas e baterias, mexendo neles. Sem nenhum deles, anda pela estradinha.'] },
        { id: '2026-10-17-luzes', data: '17/10', titulo: 'Luzes da noite', itens: [
            'Postes perto um do outro agora juntam a luz numa área só, sem encolher e sem ficar estourado.',
            'A luz dos canos ficou bem mais discreta: é só um sinal da rede.'] },
        { id: '2026-10-17-ordem', data: '17/10', titulo: 'Construir em ordem e a luz dos canos', itens: [
            'No <b>Construir</b>, as oficinas (e o resto) agora aparecem por nível: o que você já pode construir vem primeiro, e o que ainda está travado fica no fim.',
            'A luz dos <b>canos</b> mostra o que a rede está fazendo: a onda verde corre quando uma oficina da rede está trabalhando; ligada mas parada, fica só uma luzinha fraca.'] },
        { id: '2026-10-17-reator', data: '17/10', titulo: 'As ajudantes, o eletricista e o reator', itens: [
            'As <b>ajudantes</b> agora são cada uma de um jeito: a granjeira de chapéu de palha, a coelheira de lenço, a semeadora de avental, a pastora de lenço na cabeça e a operária de capacete.',
            'O <b>eletricista</b> solta faíscas: 1 raiozinho por nível.',
            'O <b>reator</b> pode deixar um bicho <b>radioativo</b> (1 em 200 por hora para cada bicho): por meia hora ele brilha verde e dá o produto a cada 2 minutos, direto no celeiro. No fim, 1 em 200 de ele não resistir.'] },
        { id: '2026-10-17-chat', data: '17/10', titulo: 'Chat de todos os jogadores', itens: [
            'No menu tem <b>Chat</b>: converse com todo mundo (as mensagens somem em 1 hora). Escreve do nível 5; ler, todo mundo lê.',
            '<b>Pedir item</b>: diga o que você procura, quantos e quanto paga cada. Quem tiver toca em <b>Vender</b> e o lote vai para a barraca dele, <b>separado para você por 2 horas</b>.',
            'Sem palavrão e sem link. Dá para silenciar alguém e visitar a fazenda de quem escreveu.'] },
        { id: '2026-10-17-praia', data: '17/10', titulo: 'A praia, as luzes da noite e as novidades', itens: [
            'A <b>praia</b> agora aparece no celular também: arraste até lá embaixo para ver a areia e o mar.',
            'Na areia não tem mais mata: são <b>coqueiros, dunas, pedras e conchas</b>. Enquanto a praia não é sua, uma duna fecha a passagem; a placa mostra onde comprar.',
            'As <b>luzes da noite</b> não fazem mais aquela sombra entre os lampiões, e os <b>canos</b> brilham redondinho.',
            'Toda atualização agora aparece aqui, uma vez, com o resumo do que mudou.'] },
        { id: '2026-10-17-perks', data: '17/10', titulo: 'O Perks, o relatório das murchas e os ajudantes', itens: [
            'O <b>Perks</b> (homenagem ao 1º do ranking) aparece na porteira de vez em quando, pede muita planta fácil e paga com a <b>Luva do Perks</b>: cada luva passa por 1 canteiro com alarme quando você visita um vizinho.',
            'Quando uma planta <b>murcha</b> sem ninguém colher, o jogo conta o porquê: sem colhedor, o Juca descansando, a fazenda fechada mais de 8 h ou canteiro demais para o nível dele.',
            '<b>Mandar descansar</b> só com menos de 75% de energia. O ajudante vai até a casa e sai zzz do telhado; toque na casa para ver quem dorme.',
            'A <b>fazendeira</b> e as <b>ajudantes</b> agora têm cabelo comprido.'] }
    ];
    let novidadesVer = null, novidadesChecadas = false;
    const paineisDepois = [];   // painéis que abrem sozinhos quando fechar o que está aberto (novidades, calendário)
    function checarNovidades(estado) {
        if (novidadesChecadas) return;
        novidadesChecadas = true;
        const visto = store.get(LS.novidades), nova = Date.now() - new Date(estado.criado_em || 0).getTime() < 86400e3;
        if (visto === null && nova) { store.set(LS.novidades, NOVIDADES[0].id); return; }   // fazenda nova: as antigas não interessam
        const ate = NOVIDADES.findIndex((n) => n.id === visto);
        const lista = ate === -1 ? NOVIDADES.slice(0, visto === null ? 2 : 1) : NOVIDADES.slice(0, ate);
        if (!lista.length) return;
        novidadesVer = lista;
        if (!painelAtual) abrirPainel('novidades');
        else paineisDepois.push('novidades');   // abre quando fechar o que está aberto (o relatório das murchas, o prêmio...)
    }
    const retratoAjudante = (id, px) => {
        const a = A.AJUDANTE_ARTE[id] || { p: 'factory', i: 120 };
        return (A.htmlAjudante && A.htmlAjudante(id, px)) || spr(a.i, px, a.p);   // fase 68: as moças, cada uma de um jeito
    };
    function areaAjudante(t) {
        if (t.funcao === 'energia') return 'energia';   // fase 69: o Faísca não mexe na roça: anda no meio dos painéis e turbinas (sem eles, na estradinha)
        return t.funcao === 'animal' ? t.alvo : 'campo';
    }
    /* ---- fase 66: quem dorme onde ----
       As camas: 1 na casa da fazenda, 1 em cada casinha vermelha e 2 em cada azul (igual a fazenda_camas).
       Quem descansa numa cama vai até a porta da casa e entra (da casa saem os zzz); quem descansa na
       sombra fica parado onde está. Tocar na casa diz quem está dormindo nela. */
    const DURACAO_DESCANSO = (h) => (h.descanso_motivo === 'mandado' ? 1 : h.descanso_casa === false ? 4 : 2) * 3600e3;
    function camasDaFazenda() {
        const casas = [{ chave: 'casa', nome: 'Casa da fazenda', x: A.MAPA.casa.x, y: A.MAPA.casa.y, camas: 1 }];
        for (const c of S.construcoes || []) {
            if (c.tipo === 'casa_vermelha' || c.tipo === 'casa_azul') {
                casas.push({ chave: c.x + ',' + c.y, nome: c.tipo === 'casa_azul' ? 'Casinha azul' : 'Casinha vermelha', x: c.x, y: c.y, camas: c.tipo === 'casa_azul' ? 2 : 1 });
            }
        }
        return casas;
    }
    function quemDormeOnde() {
        const camas = [];
        for (const c of camasDaFazenda()) for (let k = 0; k < c.camas; k++) camas.push(c);
        const ordem = (S.ajudantes_tipos || []).map((t) => t.id);
        const dormindo = (S.ajudantes || []).filter((h) => descansando(h) && h.descanso_casa !== false)
            .sort((a, b) => ordem.indexOf(a.tipo) - ordem.indexOf(b.tipo));
        const onde = new Map();
        dormindo.forEach((h, k) => { if (camas[k]) onde.set(h.tipo, camas[k]); });
        return onde;
    }
    function visualAjudantes() {
        if (!S || visita) return [];
        const onde = quemDormeOnde();
        return (S.ajudantes || []).map((h) => {
            const t = tipoAjudante(h.tipo);
            if (!t) return null;
            let dormir = null;
            if (descansando(h)) {
                const casa = onde.get(h.tipo), comecou = Date.parse(h.descanso_ate) - DURACAO_DESCANSO(h);
                dormir = casa ? { casa: casa.chave, x: casa.x + 1, y: casa.y + 2, telhadoX: casa.x + 1, telhadoY: casa.y, ja: comecou < agora() - 30000 }
                    : { sombra: true };
            }
            return { id: 'h:' + h.tipo, tipo: h.tipo, area: areaAjudante(t), dormir, nivel: h.nivel };
        }).filter(Boolean);
    }
    function descreverCasa(chave) {
        const casa = camasDaFazenda().find((c) => c.chave === chave);
        if (!casa) return false;
        const quem = [...quemDormeOnde().entries()].filter(([, c]) => c.chave === chave).map(([tipo]) => {
            const t = tipoAjudante(tipo), h = meuAjudante(tipo);
            return `${retratoAjudante(tipo, 18)} <b>${esc(t ? t.nome : tipo)}</b> dormindo até ${hora(h.descanso_ate)}`;
        });
        mostrarStatus(`${ico('lua', 16)} <b>${casa.nome}</b> (${casa.camas} cama${casa.camas > 1 ? 's' : ''}): ` + (quem.length ? quem.join(' · ') + '. Zzz…' : 'ninguém dormindo agora.'));
        return true;
    }
    function descreverAjudante(id) {
        const t = tipoAjudante(id), h = meuAjudante(id);
        if (!t || !h) return;
        mostrarStatus(`${retratoAjudante(id, 22)} <b>${esc(t.nome)}</b>, ${esc(t.papel.toLowerCase())} nível ${h.nivel}: ${esc(t.descricao)} (${efeitoAjudante(t, h.nivel)})`);
    }
    // o que os ajudantes fizeram desde a última olhada (vem uma vez só do servidor)
    function avisarAjudantes(estado) {
        const UNIDADE = { colher: ['fez', 'colheitas'], arar: ['arou ou adubou', 'canteiros'], plantar: ['plantou', 'canteiros'], cuidar: ['resolveu', 'problemas'], animal: ['fez', 'tarefas'],
            oficina: ['levou ou guardou', 'receitas'] };
        const partes = (estado.ajudantes || []).filter((h) => h.relatorio > 0).map((h) => {
            const t = (estado.ajudantes_tipos || []).find((x) => x.id === h.tipo);
            if (!t || !UNIDADE[t.funcao]) return '';
            const [verbo, coisa] = UNIDADE[t.funcao];
            return `${esc(t.nome)} ${verbo} ${h.relatorio} ${h.relatorio === 1 ? coisa.replace(/s$/, '') : coisa}`;
        }).filter(Boolean);
        if (partes.length) toast(`${retratoAjudante((estado.ajudantes.find((h) => h.relatorio > 0) || {}).tipo, 20)} Seus ajudantes trabalharam: ${partes.join(' · ')}`, undefined, 'importante');
    }

    // compara o estado antigo com o novo e manda cada ajudante até o que mudou por conta dele
    function trabalhoDosAjudantes(antes, novo) {
        if (!antes || visita || !(novo.ajudantes || []).length) return;
        const quem = (funcao, alvo) => (novo.ajudantes || []).find((h) => {
            const t = (novo.ajudantes_tipos || []).find((x) => x.id === h.tipo);
            return t && t.funcao === funcao && (!alvo || t.alvo === alvo);
        });
        const obras = {};
        const anotar = (h, alvo) => { if (h) (obras[h.tipo] = obras[h.tipo] || []).push(alvo); };
        const velhos = new Map((antes.canteiros || []).map((c) => [c.posicao, c]));
        for (const c of novo.canteiros || []) {
            const a = velhos.get(c.posicao);
            if (!a) continue;
            let f = null;
            if (a.estado === 'plantado' && c.estado !== 'plantado') f = info(a).fase === 'murcho' ? 'arar' : 'colher';
            else if (a.estado === 'vazio' && c.estado === 'arado') f = 'arar';
            else if (a.estado === 'arado' && c.estado === 'plantado') f = 'plantar';
            else if (c.estado === 'plantado' && a.estado === 'plantado' && ['erva', 'praga', 'seco'].some((p) => a[p] && !c[p])) f = 'cuidar';
            else if (c.adubado && !a.adubado) f = 'arar';
            if (f) anotar(quem(f), { x: c.x, y: c.y });
        }
        const bichos = new Map((antes.animais || []).map((b) => [b.id, b]));
        for (const b of novo.animais || []) {
            const a = bichos.get(b.id);
            if (a && a.alimentado_em !== b.alimentado_em) anotar(quem('animal', b.tipo), { animal: b.id });
        }
        for (const [tipo, alvos] of Object.entries(obras)) cena.ajudanteTrabalhou(tipo, alvos);
    }

    /* ---------- Avatar: chapéu e cores (fazenda_avatar); o desenho sai de A.htmlAvatar ---------- */
    let rascunhoAvatar = null;
    const precoAvatar = (tipo) => ((S.jogador.avatar_precos || {})[tipo]) || 0;
    const diamAvatar = (tipo) => ((S.jogador.avatar_diamantes || {})[tipo]) || 0;   // fase 43: os de diamante
    const exclusivoAvatar = (tipo) => tipo in (S.jogador.avatar_exclusivos || {});   // fase 69: só ganhando (calendário dourado)
    const temAvatar = (tipo) => (S.jogador.avatares || []).includes(tipo) || (!exclusivoAvatar(tipo) && !precoAvatar(tipo) && !diamAvatar(tipo));
    // o servidor ainda sem a fase 43 não vende os de diamante: eles nem aparecem
    const avatarAVenda = (id) => id in (S.jogador.avatar_precos || {}) || id in (S.jogador.avatar_diamantes || {}) || exclusivoAvatar(id) || !S.jogador.avatar_precos;
    const etiquetaAvatar = (id) => exclusivoAvatar(id) ? (temAvatar(id) ? 'seu' : `${ico('calendario', 11)} dourado`)
        : temAvatar(id) ? (precoAvatar(id) || diamAvatar(id) ? 'seu' : 'grátis')
        : diamAvatar(id) ? `${ico('diamante', 11)} ${diamAvatar(id)}` : `${ico('moeda', 11)} ${precoAvatar(id).toLocaleString('pt-BR')}`;
    function htmlEditorAvatar() {
        const a = rascunhoAvatar, tipo = A.AVATAR_TIPOS[a.tipo], cores = A.AVATAR_CORES;
        const bolinha = (cor) => `<span class="av-cor" style="background:${cor}"></span>`;
        const linha = (regiao) => {
            const r = tipo.regioes[regiao];
            const opcoes = [A.corOriginal(a.tipo, regiao), ...cores[regiao].map((t) => t[t.length === 2 ? 1 : 1])];
            return `<div class="av-linha"><span class="av-titulo">${r.nome || A.NOME_REGIAO[regiao]}</span><div class="av-opcoes">${opcoes.map((cor, i) =>
                `<button type="button" class="av-op${(a[regiao] | 0) === i ? ' ativa' : ''}" data-av="${regiao}:${i}" aria-label="${r.nome || A.NOME_REGIAO[regiao]} ${i ? i + 1 : 'original'}">${bolinha(cor)}</button>`).join('')}</div></div>`;
        };
        return `
            <div class="av-preview">${A.htmlAvatar(a, 112)}</div>
            <div class="av-linha"><span class="av-titulo">Personagem</span><div class="av-opcoes">${Object.entries(A.AVATAR_TIPOS).filter(([id]) => avatarAVenda(id)).map(([id, t]) =>
                `<button type="button" class="av-op chapeu${a.tipo === id ? ' ativa' : ''}" data-av="tipo:${id}">${A.htmlAvatar({ ...a, tipo: id }, 40)}<small>${t.nome}</small><small class="av-preco">${etiquetaAvatar(id)}</small></button>`).join('')}</div></div>
            ${['chapeu', 'cabelo', 'pele', 'roupa', 'calca'].filter((r) => tipo.regioes[r]).map(linha).join('')}
            <p class="det">A primeira bolinha de cada linha é a cor original do personagem. Seus vizinhos veem esse avatar no ranking e quando visitam a sua fazenda.</p>
            <div class="rodape-painel">
                <button type="button" class="botao creme" data-painel-ir="conta">Cancelar</button>
                ${temAvatar(a.tipo)
                    ? '<button type="button" class="botao verde" data-av-salvar>Salvar</button>'
                    : exclusivoAvatar(a.tipo)
                    ? `<button type="button" class="botao creme" data-painel-ir="calendario">${ico('calendario', 14)} Só no dia 28 do calendário dourado</button>`
                    : diamAvatar(a.tipo)
                    ? `<button type="button" class="botao verde" data-av-salvar${(S.jogador.diamantes || 0) >= diamAvatar(a.tipo) ? '' : ' disabled'}>Comprar ${esc(tipo.nome.toLowerCase())} por ${ico('diamante', 14)} ${diamAvatar(a.tipo)}</button>`
                    : `<button type="button" class="botao verde" data-av-salvar${S.jogador.moedas >= precoAvatar(a.tipo) ? '' : ' disabled'}>Comprar ${esc(tipo.nome.toLowerCase())} por ${ico('moeda', 14)} ${precoAvatar(a.tipo).toLocaleString('pt-BR')}</button>`}
            </div>`;
    }

    /* ---------- Fase 60: materiais raros do píer ----------
       Só servem no píer (nível 31, no litoral), mas já aparecem desde o nível 1: vêm do mercador (1 em
       cada 100 visitas) e dá para vender na feira, de k.venda (o mínimo) até o triplo. */
    const ehRaro = (k) => !!k && k.tipo === 'raro';
    // de onde vem cada raro (fase 62: a pérola, do alto-mar; fase 63: os prêmios do evento da semana)
    function origemRaro(id) {
        if (id === 'perola_negra') return `Do alto-mar: 1 em cada 200 peixes vem com uma. <b>Usar</b> liga ${textoPremio(id)}; também serve nas melhorias e na pintura do barco.`;
        if (id === 'leme_dourado') return 'Peça do píer e prêmio do evento da semana (para quem mais convidou).';
        if (PREMIO_EFEITO[id]) return `Prêmio do evento da semana. <b>Usar</b> liga ${textoPremio(id)}.`;   // fase 93
        if (ITENS_EVENTO.includes(id)) return 'Prêmio do evento da semana: só sai de lá.';
        return 'Material do píer (nível 31, no terreno do litoral).';
    }
    /* fase 96: a tela dos itens especiais (🎒 Itens): o que dá para usar, com o botão Usar, e os materiais
       raros, com para que servem e o atalho para a feira */
    const PARA_QUE = {
        madeira_nobre: 'Peça do píer e das melhorias do barco.', corda_naval: 'Peça do píer e das melhorias do barco.',
        pedra_cantaria: 'Peça do píer e das melhorias do barco.', ferro_forjado: 'Peça do píer e das melhorias do barco.',
        ancora: 'Peça do píer e das melhorias do barco.', leme_dourado: 'Peça do píer (vem do evento da semana).',
        luva_perks: 'Usa sozinha: visitando um vizinho, toque num canteiro com alarme e a luva leva a muda inteira.'
    };
    const itensUsaveis = () => (S ? S.culturas.filter((k) => PREMIO_EFEITO[k.id] && naCeleiro(k.id) > 0) : []);
    function htmlItens() {
        const usar = itensUsaveis();
        const outros = S.culturas.filter((k) => k.tipo === 'raro' && !PREMIO_EFEITO[k.id] && naCeleiro(k.id) > 0);
        const feira = (k) => `<button type="button" class="botao pequeno creme" data-raro-feira="${esc(k.id)}">Na feira</button>`;
        let html = `<p class="fala">Seus itens especiais num lugar só. <b>Usar</b> gasta 1 e liga o bônus na hora (se já estiver ligado, soma o tempo).</p>${htmlBonusLigados()}`;
        html += '<h3 class="secao-titulo">Para usar</h3>';
        html += usar.length ? '<div class="lista">' + usar.map((k) => `<div class="item raro">
                <span class="ico">${spr(A.cultura(k.id).item, 44)}</span>
                <span><span class="nome">${esc(k.nome)} × ${naCeleiro(k.id)}</span>
                    <span class="det"><span class="txt">Liga <b>${textoPremio(k.id)}</b>.${k.id === 'perola_negra' ? ' Também serve nas melhorias e na pintura do barco.' : ''}</span></span></span>
                <span class="botoes-raro"><button type="button" class="botao pequeno verde" data-usar-premio="${esc(k.id)}">Usar</button>${feira(k)}</span>
            </div>`).join('') + '</div>'
            : `<p class="det">Nenhum agora. Os troféus e as peças de ouro saem do <b>Evento da semana</b>, e a ${itemDe(culturas.perola_negra || { id: 'perola_negra' }, 16)} pérola negra vem do <b>alto-mar</b> (1 em cada 200 peixes).</p>`;
        if (outros.length) {
            html += '<h3 class="secao-titulo">Materiais raros</h3><div class="lista">' + outros.map((k) => `<div class="item raro">
                <span class="ico">${spr(A.cultura(k.id).item, 44)}</span>
                <span><span class="nome">${esc(k.nome)} × ${naCeleiro(k.id)}</span>
                    <span class="det"><span class="txt">${PARA_QUE[k.id] || 'Material raro.'} Na feira vale de ${moeda(numero(k.venda))} a ${moeda(numero(k.venda * 3))}.</span></span></span>
                ${feira(k)}
            </div>`).join('') + '</div>';
        }
        return html;
    }
    // fase 115: a Viih no celeiro: cada uma que você colheu vira 1 diamante; na feira, vende por ouro
    function htmlFlorCeleiro(k) {
        const livre = Math.max(0, naCeleiro(k.id) - reservaDe(k.id));
        return `<div class="item raro">
            <span class="ico">${spr(A.cultura(k.id).item, 44)}</span>
            <span>
                <span class="nome">${esc(k.nome)} × ${naCeleiro(k.id)} <small class="tag-raro">25/01</small></span>
                <span class="det"><span class="txt">A flor do Dia dos Namorados da Fazendinha. No celeiro, cada uma que você colheu vira 1 ${ico('diamante', 12)}; na feira, vende por ouro.</span></span>
            </span>
            <span class="botoes-raro"><button type="button" class="botao pequeno verde" data-flor-vender="${esc(k.id)}"${livre ? '' : ' disabled'}>Vender por ${ico('diamante', 12)} ${livre}</button>
                <button type="button" class="botao pequeno creme" data-raro-feira="${esc(k.id)}">Na feira</button></span>
        </div>`;
    }
    function htmlRaroCeleiro(k, pede) {
        return `<div class="item raro">
            <span class="ico">${spr(A.cultura(k.id).item, 44)}</span>
            <span>
                <span class="nome">${esc(k.nome)} × ${naCeleiro(k.id)} <small class="tag-raro">raro</small></span>
                <span class="det"><span class="txt">${origemRaro(k.id)} ${PREMIO_EFEITO[k.id] ? 'Ou venda' : 'Não vende no celeiro:'} na feira, de ${moeda(numero(k.venda))} a ${moeda(numero(k.venda * 3))} cada.</span></span>
                ${pede && !(ehPecaPier(k.id) && !(S.pier && S.pier.pronto)) ? htmlGuardarNavio(k, pede) : ''}
            </span>
            ${PREMIO_EFEITO[k.id] ? `<span class="botoes-raro"><button type="button" class="botao pequeno verde" data-usar-premio="${esc(k.id)}">Usar</button>
                <button type="button" class="botao pequeno creme" data-raro-feira="${esc(k.id)}">Na feira</button></span>`
                : `<button type="button" class="botao pequeno creme" data-raro-feira="${esc(k.id)}">Na feira</button>`}
        </div>`;
    }

    /* ---------- Fase 61: o píer, no litoral ----------
       Receita de 9 peças difíceis (estado.pier.receita): 5 do mercador, o peixe do Velho Chico (lago) e
       o leme dourado (ranking da semana). Peça que falta dá para comprar com diamantes, caro. O guardado
       conta; o peixe dá para guardar para o píer (reserva) para não ir no "Vender tudo". */
    const ONDE_PECA = {
        madeira_nobre: 'do mercador ou da feira', corda_naval: 'do mercador ou da feira', pedra_cantaria: 'do mercador ou da feira',
        ferro_forjado: 'do mercador ou da feira', ancora: 'do mercador ou da feira',
        velho_chico: 'do lago (bem raro) ou da feira', leme_dourado: 'do evento da semana (quem mais convidou) ou da feira',
        tora: 'do ipê-amarelo (pomar)', tabua_naval: 'da serraria naval', cravo: 'da forja', vela: 'da velaria', carta_nautica: 'da cartografia'   // fase 104
    };
    const ehPecaPier = (id) => !!(S && S.pier && S.pier.receita && S.pier.receita.itens && S.pier.receita.itens[id]);
    // no celeiro: guardar a peça para o píer (ou soltar), para ela não ir no "Vender tudo"
    function htmlGuardarPier(k) {
        const g = reservaDe(k.id);
        return g ? `<span class="det"><span class="txt">${g} guardado para o píer. <button type="button" class="link-botao" data-pier-soltar="${esc(k.id)}">Soltar</button></span></span>`
            : `<span class="det"><button type="button" class="botao pequeno creme" data-pier-guardar="${esc(k.id)}">Guardar para o píer</button></span>`;
    }
    /* fase 109: guardar para o navio. O que as próximas melhorias do navio (o próximo nível de cada uma) e a
       próxima obra da ilha pedem; no celeiro, esses itens têm "Guardar para o navio" (a mesma reserva da
       ração: fora do "Vender tudo", da feira e das oficinas). A melhoria e a obra usam o guardado. */
    function pedidoNavio() {
        const pede = {};
        const soma = (itens, onde) => Object.entries(itens || {}).forEach(([id, n]) => {
            const p = pede[id] || (pede[id] = { n: 0, navio: false, ilha: false });
            p.n += n; p[onde] = true;
        });
        if (S && S.pier && S.pier.pronto) {
            (S.melhorias_tipos || []).filter((m) => m.mar).forEach((m) => { const prox = m.niveis[melhoriaNivel(m.id)]; if (prox) soma(prox.itens, 'navio'); });
            const ob = ilhaDe().pode_ir && proximaObra();
            if (ob) soma(ob.itens, 'ilha');
        }
        return pede;
    }
    const paraOnde = (p) => (p.navio && p.ilha ? 'o navio e a ilha' : p.ilha ? 'a ilha' : 'o navio');
    function htmlGuardarNavio(k, p) {
        const g = reservaDe(k.id), tem = naCeleiro(k.id);
        return g ? `<span class="det"><span class="txt">${g} guardado para ${paraOnde(p)}${g > tem ? ` (o que chegar fica guardado até juntar ${g})` : ''}. <button type="button" class="link-botao" data-navio-soltar="${esc(k.id)}">Soltar</button></span></span>`
            : `<span class="det"><button type="button" class="botao pequeno creme" data-navio-guardar="${esc(k.id)}">Guardar ${Math.min(999, p.n)} para ${paraOnde(p)}</button></span>`;
    }
    function htmlPier() {
        const p = S.pier || {}, r = p.receita || { itens: {}, diamantes: {}, moedas: 0, nivel: 31 };
        if (p.pronto) {   // fase 62: o barco leva para o alto-mar
            const b = (S.mar && S.mar.barco) || { nome: 'Bote' };
            return `<p class="fala">O píer está pronto, com o seu barco (${esc(b.nome.toLowerCase())}) atracado do lado. Toque no barco, no mapa, ou aqui embaixo para ir para o <b>alto-mar</b>.</p>
                <div class="rodape-painel">
                    <button type="button" class="botao creme" data-mar-painel>Melhorias do mar</button>
                    <button type="button" class="botao verde" data-mar-ir>Ir para o alto-mar</button>
                    ${ilhaPode() ? '<button type="button" class="botao verde" data-ilha-ir>Zarpar para a ilha</button>' : ''}
                </div>
                ${htmlIlhaChamada()}
                <p class="aviso">No mar: toque na água para lançar, espere a boia <b>afundar de verdade</b> e toque de novo na hora para fisgar. Cada lançada usa 1 peixe do cardume, que enche sozinho com o tempo. Barco, vara e marinheiro melhoram do nível 32 ao 43.</p>`;
        }
        const linhas = Object.entries(r.itens).map(([id, n]) => {
            const k = culturas[id] || { id, nome: id }, tem = naCeleiro(id), falta = Math.max(0, n - tem);
            const guardado = reservaDe(id), podeGuardar = k.tipo !== 'raro' && tem > 0 && guardado < Math.min(tem, n);
            return `<div class="item${falta ? '' : ' meta-feita'}">
                <span class="ico">${spr(A.cultura(id).item, 36)}</span>
                <span>
                    <span class="nome">${esc(k.nome)} <small class="qtd">${Math.min(tem, n)} de ${n}</small></span>
                    <span class="det"><span class="txt">${falta ? `Falta ${falta}: ${esc(ONDE_PECA[id] || 'da feira')}.` : 'Pronto.'}${guardado ? ` ${guardado} guardado para o píer.` : ''}</span></span>
                </span>
                <span class="admin-botoes">
                    ${falta ? `<button type="button" class="botao pequeno creme" data-pier-comprar="${esc(id)}"${(S.jogador.diamantes || 0) >= (r.diamantes[id] || 0) ? '' : ' disabled'}>${ico('diamante', 14)} ${r.diamantes[id] || '?'}</button>` : ''}
                    ${podeGuardar ? `<button type="button" class="botao pequeno creme" data-pier-guardar="${esc(id)}">Guardar</button>` : ''}
                </span>
            </div>`;
        }).join('');
        const faltam = Object.entries(r.itens).some(([id, n]) => naCeleiro(id) < n);
        const nivelOk = S.jogador.nivel >= r.nivel, moedasOk = S.jogador.moedas >= r.moedas;
        return `<p class="fala">Aqui vai o píer: tábuas entrando pelo mar e um barco atracado. Precisa de peças difíceis de juntar, e de ${moeda(r.moedas)}.</p>
            <div class="lista">${linhas}</div>
            <div class="rodape-painel">
                <span class="preco">${ico('moeda', 16)} ${r.moedas.toLocaleString('pt-BR')}</span>
                <button type="button" class="botao verde" data-pier-construir${!faltam && nivelOk && moedasOk ? '' : ' disabled'}>Construir o píer</button>
            </div>
            <p class="aviso">${!nivelOk ? `O píer libera no nível ${r.nivel}. ` : ''}Peça que falta dá para comprar com ${ico('diamante', 12)} (só até completar). O peixe do Velho Chico você pode <b>guardar para o píer</b>: guardado, ele não vai no "Vender tudo" nem na feira. Os materiais raros não vendem no celeiro.</p>`;
    }

    /* ---------- Fase 62: o alto-mar ----------
       Tocar no barco do píer abre a cena do mar (fazenda-mar.js) por cima da fazenda, que para de
       desenhar. O servidor manda em estado.mar o barco, a vara e o marinheiro de agora, o cardume e o
       cesto do marinheiro (desde, intervalo e máximo: contados pelo tempo, como o cesto do Bira) e as
       chances dos peixes. Lançar e fisgar vão na fila das ações, uma por vez. */
    let mar = null, ultimoMarinheiro = null;
    const melhoriaMar = (id) => (S.melhorias_tipos || []).find((m) => m.id === id && m.mar);
    function contarMar(c, vazio) {
        if (!c) return { n: 0, max: 0, proximo: 0 };
        const passo = c.intervalo * 1000;
        const desde = c.desde ? Date.parse(c.desde) : vazio ? agora() : agora() - c.max * passo;   // sem data: o cardume cheio, o cesto vazio
        const passou = agora() - desde, n = Math.max(0, Math.min(c.max, Math.floor(passou / passo)));
        return { n, max: c.max, proximo: n >= c.max ? 0 : (n + 1) * passo - passou };
    }
    const cardumeMar = () => contarMar(S && S.mar && S.mar.cardume);
    const cestoMar = () => (S && S.mar && S.mar.cesto ? { ...contarMar(S.mar.cesto, true), ultimo: ultimoMarinheiro } : null);
    const minutos = (seg) => Math.round(seg / 60);
    function htmlTopoMar() {
        if (!S || !S.mar) return '';
        const m = S.mar, j = S.jogador, c = cardumeMar(), cesto = cestoMar(), peixe = spr(A.cultura('sardinha').item, 18);
        const pct = j.nivel >= NIVEL_MAX ? 100 : Math.floor(100 * (j.xp - j.xp_nivel) / Math.max(1, j.xp_proximo - j.xp_nivel));
        return `<button type="button" class="botao pequeno creme" data-mar-sair>← Fazenda</button>
            <span class="chip" title="O cardume enche sozinho: 1 peixe a cada ${minutos(m.cardume.intervalo)} min, até ${c.max}">${peixe} ${c.n}/${c.max}${c.n < c.max ? ` · +1 em ${fmtTempo(c.proximo)}` : ' · cheio'}</span>
            <button type="button" class="botao pequeno verde mar-direita" data-mar-melhorar>Melhorar</button>
            <span class="mar-linha">
                <span class="chip">${ico('xp', 14)} Nível ${j.nivel}${j.nivel < NIVEL_MAX ? ` · ${pct}%` : ''}</span>
                <span class="chip">${esc((m.barco || {}).nome || 'Bote')} · ${esc((m.vara || {}).nome || 'Vara de bambu')}</span>
                ${ilhaPode() ? `<button type="button" class="botao pequeno verde" data-mar-zarpar>${itemDe(culturas.leme_dourado || { id: 'leme_dourado' }, 16)} Zarpar para a ilha</button>`
                    : melhoriaNivel('expedicao') ? `<span class="chip" title="O kit de expedição está no barco: a ilha abre no nível 46">${itemDe(culturas.leme_dourado || { id: 'leme_dourado' }, 16)} Pronto para a ilha · nível 46</span>` : ''}
                ${cesto ? `<span class="chip" title="O Seu Nonato pesca sozinho: 1 peixe a cada ${minutos(m.cesto.intervalo)} min, até ${cesto.max}">${A.htmlTile(120, 18, 'factory')} ${cesto.n}/${cesto.max}</span>${cesto.n ? '<button type="button" class="botao pequeno creme" data-mar-recolher>Recolher</button>' : ''}` : ''}
            </span>`;
    }
    /* ---------- fase 94: a Invasão de Varginha (domingo, 1/11, das 15h à meia-noite) ----------
       O painel (fazenda_invasao: regras, você, o placar e o prêmio), a loja de armas e a sala (a cena
       em fazenda-invasao.js; o lote de toques vai a cada 2,5 s em fazenda_invasao_lote). */
    let invasao = null, invasaoCena = null, invasaoCarregando = false, invasaoTeste = false;   // invasaoTeste: a sala de teste dos admins
    const regrasInvasao = () => (invasao && invasao.regras) || null;
    function faseInvasao() {
        const R = regrasInvasao();
        if (!R) return null;
        const t = agora();
        return t < Date.parse(R.inicio) ? 'antes' : t < Date.parse(R.fim) ? 'durante' : 'depois';
    }
    function carregarInvasao(marcarVisto) {
        if (!S || invasaoCarregando) return Promise.resolve(null);
        invasaoCarregando = true;
        return rpc('fazenda_invasao', invasaoTeste ? { p_token: token, p_visto: !!marcarVisto, p_teste: true } : { p_token: token, p_visto: !!marcarVisto }).then((r) => {
            invasao = r;
            atualizarHudInvasao();
            if (painelAtual === 'invasao' || painelAtual === 'invasaoArmas') abrirPainel(painelAtual, true);
            // o prêmio esperando: o aviso "Você ganhou" (uma vez)
            if (r && r.premio && !r.premio.visto && !marcarVisto) {
                if (!painelAtual) abrirPainel('invasaoPremio'); else if (!paineisDepois.includes('invasaoPremio')) paineisDepois.push('invasaoPremio');
            }
            return r;
        }).catch(() => null).finally(() => { invasaoCarregando = false; });
    }
    function atualizarHudInvasao() {
        const b = $('hudInvasao'), c = $('hudInvasaoCont');
        if (!b) return;
        const f = faseInvasao();
        // fase 101: o dono sempre vê (é por ali que ele agenda); os outros, só com invasão agendada, rolando,
        // nas 12 h depois do fim ou com prêmio esperando
        b.hidden = !souDono() && (!f || (f === 'depois' && !(invasao.premio && !invasao.premio.visto) && agora() > Date.parse(invasao.regras.fim) + 12 * 3600e3));
        if (c) c.hidden = !(f === 'durante' || (invasao && invasao.premio && !invasao.premio.visto));
    }
    const souDono = () => !!(S && S.jogador && S.jogador.admin === 'dono');
    // fase 101: "domingo, 08/11, às 15:00"
    const quandoInvasao = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const horaInvasao = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
    // fase 101: a agenda (só o dono): as invasões que vêm e as da última semana, e o formulário para agendar
    function htmlAgendaInvasao() {
        const lista = (invasao && invasao.agenda) || [], t = agora();
        const hoje = new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
        const linhas = lista.map((a) => {
            const ini = Date.parse(a.inicio), fim = Date.parse(a.fim);
            const st = a.cancelada ? 'cancelada' : t < ini ? `começa em ${fmtTempo(ini - t)}` : t < fim ? '<b>rolando agora</b>' : `acabou · ${a.jogadores} pontuaram`;
            const pode = !a.cancelada && t < ini;
            return `<div class="item"><span class="ico">${ico('et', 22)}</span><span><span class="nome">${esc(a.nome)}</span>
                <span class="det"><span>${quandoInvasao(a.inicio)} até ${horaInvasao(a.fim)} · nível ${a.nivel_min}+</span><span>${st}</span></span></span>
                ${pode ? `<button type="button" class="botao pequeno creme" data-agenda-cancelar="${esc(a.id)}">Cancelar</button>` : ''}</div>`;
        }).join('');
        return `<div class="evento-cat"><b>${ico('calendario', 18)} Agenda de invasões (só você vê)</b>
            ${linhas ? `<div class="lista">${linhas}</div>` : '<p class="det">Nenhuma invasão agendada.</p>'}
            <div class="agenda-form">
                <label>Dia <input type="date" id="agData" value="${hoje}" min="${hoje}"></label>
                <label>Começa <input type="time" id="agIni" value="15:00"></label>
                <label>Acaba <input type="time" id="agFim" value="00:00"></label>
                <label>Nível mínimo <input type="number" id="agNivel" value="10" min="1" max="70"></label>
                <label class="largo">Nome <input type="text" id="agNome" value="Invasão de Varginha" maxlength="40"></label>
            </div>
            <p class="det">Se a hora de acabar for menor que a de começar, acaba no dia seguinte (15:00 até 00:00 = até a meia-noite). Cada invasão tem placar e prêmios próprios.</p>
            <p><button type="button" class="botao verde" data-agenda-salvar>${ico('et', 18)} Agendar invasão</button></p></div>`;
    }
    function agendarInvasao(botao) {
        const v = (id) => ($(id) && $(id).value || '').trim();
        const data = v('agData'), hi = v('agIni'), hf = v('agFim');
        if (!data || !hi || !hf) { toast('Escolha o dia e as horas.', 'erro'); return; }
        const ini = new Date(`${data}T${hi}:00-03:00`);
        let fim = new Date(`${data}T${hf}:00-03:00`);
        if (fim <= ini) fim = new Date(fim.getTime() + 86400e3);
        botao.disabled = true;
        enfileirar([], async () => {
            try {
                const r = await rpc('fazenda_invasao_agendar', { p_token: token, p_inicio: ini.toISOString(), p_fim: fim.toISOString(), p_nivel_min: Number(v('agNivel')) || 10, p_nome: v('agNome') });
                invasao = r; atualizarHudInvasao();
                toast(`${ico('et', 18)} Invasão agendada: ${quandoInvasao(ini.toISOString())} até ${horaInvasao(fim.toISOString())}!`);
                som.tocar('festa');
                if (painelAtual === 'invasao') abrirPainel('invasao', true);
            } catch (e) { toast(e.message, 'erro'); } finally { botao.disabled = false; }
        });
    }
    function cancelarInvasao(id, botao) {
        if (!confirm('Cancelar essa invasão?')) return;
        botao.disabled = true;
        enfileirar([], async () => {
            try {
                invasao = await rpc('fazenda_invasao_cancelar', { p_token: token, p_evento: id });
                atualizarHudInvasao(); toast('Invasão cancelada.');
                if (painelAtual === 'invasao') abrirPainel('invasao', true);
            } catch (e) { toast(e.message, 'erro'); botao.disabled = false; }
        });
    }
    // o prêmio de cada posição: o 1º leva o cheio e cada um seguinte 3/4 do anterior, até o mínimo
    function premioInvasao(pos) {
        const p = regrasInvasao().premio;
        return { diamantes: Math.max(p.min_diamantes, Math.round(p.diamantes * Math.pow(p.fator, pos - 1))),
                 moedas: Math.max(p.min_moedas, Math.round(p.moedas * Math.pow(p.fator, pos - 1))) };
    }
    const nomeArma = (id) => ((regrasInvasao().armas || []).find((a) => a.id === id) || { nome: id }).nome;
    const ICONE_ARMA = { forcado: ico('forcado', 30), espantalho: ico('espantalho', 30), trator: ico('trator', 34), drone: ico('drone', 32) };   // fase 98: pixel art
    function efeitoArma(a, n) {
        return a.tipo === 'toque' ? `+${a.efeito * n} de dano por toque` : `${numero(a.efeito * n)} de dano por segundo, sozinho`;
    }
    function htmlPlacarInvasao() {
        const sala = invasao && invasao.sala, top = (sala && sala.top) || [];
        if (!top.length) return '<p class="det">Ninguém pontuou ainda: quem acertar o primeiro ET já fica em 1º.</p>';
        const meu = S.jogador.id.slice(0, 8);
        return '<ol class="evento-top">' + top.map((t, i) => `<li${t.id === meu ? ' class="eu"' : ''}><span class="pos">${i + 1}º</span>${A.htmlAvatar(t.avatar, 20)}<b>${esc(t.apelido)}${t.id === meu ? ' (você)' : ''}</b><span class="val">${curto(t.pontos)} pts</span></li>`).join('') + '</ol>';
    }
    function htmlInvasao() {
        const R = regrasInvasao(), f = faseInvasao();
        if (!R) return '<p class="vazio-msg">Carregando a invasão…</p>';
        const eu = invasao.eu || {}, sala = invasao.sala || {}, nivelOk = (invasao.nivel || S.jogador.nivel) >= R.nivel_min;
        const quando = f === 'antes' ? `Começa em <b>${fmtTempo(Date.parse(R.inicio) - agora())}</b> (${quandoInvasao(R.inicio)}, até ${horaInvasao(R.fim)}).`
            : f === 'durante' ? `<b>A invasão começou!</b> Acaba em <b>${fmtTempo(Date.parse(R.fim) - agora())}</b> (às ${horaInvasao(R.fim)}).`
            : invasao.fechada ? '<b>A invasão acabou.</b> Os prêmios já foram entregues.' : '<b>A invasão acabou.</b> Os prêmios saem em instantes.';
        const premios = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => { const x = premioInvasao(p); return `<span class="chip">${p}º ${ico('diamante', 12)} ${x.diamantes} + ${ico('moeda', 12)} ${curto(x.moedas)}</span>`; }).join('');
        let html = `<p class="fala">Em 1996, Varginha viu um ET. Agora a nave voltou, e dessa vez veio para a <b>fazenda</b>! Entre na sala, onde todo mundo se vê, e <b>toque nos ETs</b>: o seu fazendeiro atira e cada acerto vale pontos. A cada 20 minutos desce um <b>ET chefão</b>, que vale muito mais. Quanto mais pontos você tem, <b>mais fortes</b> os ETs ficam para você (e o bônus de derrubar sobe junto). E de vez em quando aparece um <b>ET dourado</b> só para você: toque nele em 15 s (+50 pontos), senão os seus toques param de valer até você tocar.</p>
            <p>${quando}</p>`;
        if (souDono() && !R.teste) html = htmlAgendaInvasao() + html;   // fase 101: a agenda em cima, só para o dono
        if (S.jogador.admin && !R.teste) {
            html += `<div class="evento-cat"><b>🧪 Teste dos admins</b><p class="det">Uma sala separada, aberta o dia todo: o mesmo jogo, mas com placar próprio, armas de graça e sem prêmio. Só admins entram.</p>
                <p><button type="button" class="botao creme" data-invasao-teste>🧪 Testar a sala agora</button></p></div>`;
        }
        if (f === 'durante') {
            html += nivelOk
                ? `<p><button type="button" class="botao verde" data-invasao-entrar>${ico('et', 18)} Entrar na sala${sala.na_sala ? ` (${sala.na_sala} lá dentro)` : ''}</button></p>`
                : `<p class="aviso">A sala abre para quem está no nível ${R.nivel_min} ou mais.</p>`;
        }
        if (invasao.premio) {
            const p = invasao.premio;
            html += `<p class="evento-eu">Você ficou em <b>${p.posicao}º</b> com ${curto(p.pontos)} pontos e ganhou ${ico('diamante', 14)} <b>${p.diamantes}</b> e ${ico('moeda', 14)} <b>${numero(p.moedas)}</b>.</p>`;
        } else if (eu.pontos > 0) {
            html += `<p class="evento-eu">Você: <b>${eu.posicao}º</b> de ${sala.participantes || 1} · ${curto(eu.pontos)} pontos · ${eu.abates} ETs${eu.chefes ? ` e ${eu.chefes} chefão` : ''}</p>`;
        }
        html += `<h3 class="secao-titulo">Prêmios</h3>
            <div class="evento-premios">${premios}</div>
            <p>E continua descendo (cada lugar ganha 3/4 do anterior) até <b>${R.premio.min_diamantes} diamante</b> e ${numero(R.premio.min_moedas)} moedas: <b>todo mundo que pontuar ganha</b>. O top 4 leva a conquista Defensor de Varginha.</p>
            <h3 class="secao-titulo">Placar${sala.participantes ? ` <small class="qtd">${sala.participantes} jogando</small>` : ''}</h3>
            ${htmlPlacarInvasao()}
            <h3 class="secao-titulo">Armas</h3>
            <div class="lista">${(R.armas || []).map((a) => `<div class="item"><span class="ico invasao-arma">${ICONE_ARMA[a.id] || '⚡'}</span><span><span class="nome">${esc(a.nome)}</span>
                <span class="det"><span>${a.tipo === 'toque' ? `+${a.efeito} de dano por toque a cada nível` : `atira sozinho: ${a.efeito} de dano por segundo a cada nível`}</span><span>a partir de ${moeda(curto(a.preco))}, o preço sobe a cada nível</span></span></span></div>`).join('')}</div>
            <p class="aviso">Vale até ${R.toques_seg} toques por segundo (quem conta é o servidor: clicar mais rápido que isso não adianta). As armas que atiram sozinhas só funcionam com você na sala e tocando em algum ET a cada 2 minutos. As armas valem só nesta invasão.</p>`;
        return html;
    }
    function htmlInvasaoArmas() {
        const R = regrasInvasao(), eu = (invasao && invasao.eu) || {};
        if (!R) return '<p class="vazio-msg">Carregando…</p>';
        return `<p class="fala">Cada nível deixa a arma mais forte, e o próximo fica mais caro. Agora: <b>${eu.por_toque || 1}</b> de dano por toque${eu.por_seg ? ` e <b>${numero(eu.por_seg)}</b> por segundo sozinho${eu.auto_ligado ? '' : ' (toque num ET para ligar)'}` : ''}.</p>
            <div class="lista">${R.armas.map((a) => {
                const n = (eu.armas && eu.armas[a.id]) || 0, preco = eu.precos && eu.precos[a.id];
                return `<div class="item"><span class="ico invasao-arma">${ICONE_ARMA[a.id] || '⚡'}</span><span>
                    <span class="nome">${esc(a.nome)}${n ? ` · nível ${n}` : ''}</span>
                    <span class="det"><span>${n ? efeitoArma(a, n) : 'ainda não tem'}</span><span>próximo: ${efeitoArma(a, n + 1)}</span></span></span>
                    ${preco == null ? '<span class="chip">máximo</span>' : `<button type="button" class="botao pequeno verde" data-invasao-comprar="${esc(a.id)}"${S.jogador.moedas >= preco ? '' : ' disabled'}>${moeda(curto(preco))}</button>`}
                </div>`;
            }).join('')}</div>
            <div class="rodape-painel"><span class="preco">Suas moedas: ${moeda(curto(S.jogador.moedas))}</span><button type="button" class="botao verde" data-fechar>Voltar para a sala</button></div>`;
    }
    function htmlInvasaoPremio() {
        const p = invasao && invasao.premio;
        if (!p) return '<p class="vazio-msg">Sem prêmio por aqui.</p>';
        return `<p class="fala">A ${esc(p.nome || 'Invasão de Varginha')} acabou e a fazenda agradece: você ficou em <b>${p.posicao}º lugar</b> com ${curto(p.pontos)} pontos!</p>
            <div class="chips evento-premios"><span class="chip">${ico('diamante', 18)} ${p.diamantes} diamantes</span><span class="chip">${ico('moeda', 18)} ${numero(p.moedas)} moedas</span></div>
            ${p.posicao <= 4 ? '<p>E a conquista <b>Defensor de Varginha</b> já está no seu perfil.</p>' : ''}
            <div class="rodape-painel"><button type="button" class="botao creme" data-painel-ir="invasao">Ver o placar</button><button type="button" class="botao verde" data-fechar>Oba!</button></div>`;
    }
    function htmlTopoInvasao() {
        const R = regrasInvasao(), eu = (invasao && invasao.eu) || {}, sala = (invasao && invasao.sala) || {};
        const falta = R ? Date.parse(R.fim) - agora() : 0;
        return `<button type="button" class="botao pequeno creme" data-invasao-sair>← Fazenda</button>
            <span class="chip">${R && R.teste ? '🧪 TESTE · ' : ico('et', 14) + ' '}Acaba em ${fmtTempo(Math.max(0, falta))}</span>
            <button type="button" class="botao pequeno verde mar-direita" data-invasao-armas>Armas</button>
            <span class="mar-linha">
                <span class="chip">${ico('xp', 14)} ${curto(eu.pontos || 0)} pontos</span>
                ${eu.posicao ? `<span class="chip">${ico('medalha', 14)} ${eu.posicao}º de ${sala.participantes || 1}</span>` : ''}
                <span class="chip">${ico('funcionario', 14)} ${sala.na_sala || 1} na sala</span>
                ${Number(eu.mult) > 1 ? `<span class="chip chip-ameaca" title="Quanto mais pontos você tem, mais vida os ETs têm">${ico('et', 14)} ETs ×${String(Number(eu.mult)).replace('.', ',')}</span>` : ''}
                <button type="button" class="botao pequeno creme" data-invasao-placar>Placar</button>
            </span>`;
    }
    function abrirInvasao() {
        if (!S || visita || invasaoCena || mar) return;
        if (!window.FazendaInvasao) { toast('A sala ainda está carregando. Tente de novo.', 'erro'); return; }
        if (faseInvasao() !== 'durante') { abrirPainel('invasao'); return; }
        fecharPainel();
        if (constr.ativo) fecharConstrucao();
        cena.pausar(true);
        document.body.classList.add('no-mar');
        invasaoCena = window.FazendaInvasao.criar({
            regras: regrasInvasao,
            agora,
            avatar: () => S && S.jogador.avatar,
            meuId: () => S && S.jogador.id.slice(0, 8),
            eu: () => invasao && invasao.eu,
            sala: () => invasao && invasao.sala,
            htmlTopo: htmlTopoInvasao,
            painelAberto: () => !!painelAtual,
            som: (n) => som.tocar(n),
            lote: async (toques, ouro) => {   // fase 98: p_ouro sempre vai (0: não tocou no ET dourado)
                const r = await rpc('fazenda_invasao_lote', invasaoTeste ? { p_token: token, p_toques: toques, p_teste: true, p_ouro: ouro || 0 } : { p_token: token, p_toques: toques, p_ouro: ouro || 0 });
                // fase 99: a ameaça subiu (os seus pontos passaram de mais um milhar)
                const antes = Number(invasao && invasao.eu && invasao.eu.mult) || 1, agoraM = Number(r.eu && r.eu.mult) || 1;
                if (invasao && invasao.eu && agoraM > antes) { toast(`${ico('et', 18)} Os ETs ficaram mais fortes com você: vida ×${String(agoraM).replace('.', ',')}!`); som.tocar('et'); }
                if (invasao) { invasao.eu = r.eu; invasao.sala = r.sala; }
                return r;
            },
            erro: (e) => {
                if (e && (e.code === 'invasao_acabou' || e.code === 'invasao_nivel' || e.code === 'invasao_antes')) { toast(e.message, 'erro'); fecharInvasao(); carregarInvasao(); return; }
                if (e && e.code !== 'lento' && e.code !== 'rede') toast(e.message, 'erro');
            },
            armas: () => abrirPainel('invasaoArmas'),
            placar: () => { carregarInvasao(); abrirPainel('invasao'); },
            sair: fecharInvasao
        });
    }
    function fecharInvasao() {
        if (!invasaoCena) return;
        invasaoCena.fechar();
        invasaoCena = null;
        cena.pausar(false);
        document.body.classList.remove('no-mar');
        if (painelAtual === 'invasaoArmas') fecharPainel();
        if (invasaoTeste) { invasaoTeste = false; invasao = null; carregarInvasao(); }   // volta para a invasão de verdade
    }
    // o teste dos admins: carrega a invasão de teste e entra na sala
    async function testarInvasao() {
        if (!S || !S.jogador.admin || invasaoCena) return;
        invasaoTeste = true;
        const r = await carregarInvasao();
        if (!r) { invasaoTeste = false; toast('Não deu para abrir o teste. Rodou o fase94.sql novo?', 'erro'); return; }
        abrirInvasao();
    }
    function comprarArma(id, botao) {
        if (botao) botao.disabled = true;
        enfileirar([], async () => {
            try {
                const r = await rpc('fazenda_invasao_comprar', invasaoTeste ? { p_token: token, p_arma: id, p_teste: true } : { p_token: token, p_arma: id });
                S.jogador.moedas = r.moedas;
                if (invasao) invasao.eu = r.eu;
                desenharHud();
                som.tocar('construir');
                toast(`${ico(id, 18)} ${esc(nomeArma(id))} no nível ${r.nivel}!`);
                if (painelAtual === 'invasaoArmas') abrirPainel('invasaoArmas', true);
                if (invasaoCena) invasaoCena.atualizar();
            } catch (e) {
                toast(e.message, 'erro');
                if (botao) botao.disabled = false;
            }
        });
    }

    function abrirMar() {
        if (!S || visita || mar) return;
        if (!S.mar) { abrirPainel('pier'); return; }
        if (!window.FazendaMar) { toast('O alto-mar ainda está carregando. Tente de novo.', 'erro'); return; }
        fecharPainel();
        if (constr.ativo) fecharConstrucao();
        cena.pausar(true);
        document.body.classList.add('no-mar');
        mar = window.FazendaMar.criar({
            dados: () => S && S.mar,
            agora,
            avatar: () => S && S.jogador.avatar,
            sprite: (id) => A.cultura(id).item,
            pecas: pecasMar,   // fase 65: as peças aparecem no barco
            especial: () => (S && S.dia_especial) || null,   // fase 115: a constelação do 25/01
            navio: (info) => (cena.navioCanvas ? cena.navioCanvas(info) : null),   // fase 105: o navio desenhado também no mar
            cardume: cardumeMar,
            cesto: cestoMar,
            proximo: () => fmtTempo(cardumeMar().proximo),
            htmlTopo: htmlTopoMar,
            painelAberto: () => !!painelAtual,
            som: (n) => som.tocar(n),
            lancar: () => chamadaMar('fazenda_mar_lancar', (r) => { if (r.mar) S.mar = r.mar; }),
            fisgar: () => chamadaMar('fazenda_mar_fisgar', (r) => { if (r.estado) aplicarEstado(r.estado); else if (r.mar) S.mar = r.mar; }),
            textoPeixe: (r) => {
                const k = culturas[r.peixe] || { nome: r.peixe, venda: 0 };
                return `${r.qtd > 1 ? `${r.qtd}× ` : ''}${k.nome}! +${r.xp} XP · vale ${k.venda.toLocaleString('pt-BR')} moedas${r.qtd > 1 ? ' cada (porão!)' : ''}${r.perola ? ' · e veio uma pérola negra!' : ''}`;
            },
            pegou: (r) => {
                presencaPeixe = r.peixe; setTimeout(pingPresenca, 100);   // fase 126: quem está pescando junto vê o peixe pulando
                const k = culturas[r.peixe] || { id: r.peixe, nome: r.peixe };
                if (r.perola || r.peixe === 'marlim') {
                    som.tocar('festa');
                    toast(`${itemDe(k, 22)} <b>${esc(k.nome)}</b>!${r.perola ? ` E veio junto uma ${itemDe(culturas.perola_negra || { id: 'perola_negra' }, 22)} <b>pérola negra</b>: na feira ela vale de 50 a 150 mil.` : ' O lendário do alto-mar!'}`, 'festa');
                } else som.tocar('colher');
            },
            recolher: recolherMarinheiro,
            melhorar: () => abrirPainel('mar'),
            zarpar: () => { fecharMar(); abrirIlha(); },   // fase 106: o navio sai do mar e vai para a ilha
            sair: fecharMar
        });
        setTimeout(pingPresenca, 300);   // fase 126
    }
    function fecharMar() {
        if (!mar) return;
        mar.fechar();
        mar = null;
        cena.pausar(false);
        document.body.classList.remove('no-mar');
        if (painelAtual === 'mar') fecharPainel();
        setTimeout(pingPresenca, 300);   // fase 126
    }

    /* ---------- Fase 106: a Ilha da Caveira Dourada ----------
       Do nível 46, com o kit de expedição, o navio zarpa (do alto-mar, do píer ou do botão Ilha) e atravessa o
       mar até a ilha, que é um pedaço novo do mapa, ao sul (a cena desenha; cena.irPara leva a câmera junto).
       Lá dá para comprar os 3 terrenos da ilha (11 a 13) e plantar e construir como na fazenda; a vila do porto
       ganha as 15 obras, uma por nível do 46 ao 60 (tocar na placa da próxima abre as obras), e todo dia, com o
       cais pronto, tem um baú enterrado num X dos seus terrenos. O servidor manda em estado.jogador.ilha as
       obras feitas, se pode ir, o X de hoje e (do 45 em diante) a lista das obras. */
    const ilhaDe = () => (S && S.jogador && S.jogador.ilha) || { obras: 0 };
    const ilhaPode = () => !!(S && !visita && ilhaDe().pode_ir);
    const proximaObra = () => { const d = ilhaDe(); return (d.partes || [])[d.obras || 0] || null; };
    const naIlha = () => !!(cena.lugar && cena.lugar() === 'ilha');
    // o que a cena precisa saber da ilha (null: o mundo fica só com a fazenda)
    function atualizarIlha() {
        if (!cena.definirIlha) return;
        if (cena.definirCachorro) cena.definirCachorro(!visita && S && S.jogador.cachorro ? S.jogador.cachorro : null);   // fase 111
        if (cena.definirCapitao) cena.definirCapitao(!visita && S && S.capitao_faltam != null ? S.capitao_faltam : null);   // fase 117
        const d = ilhaDe();
        if (!S || visita || !(d.pode_ir || (S.jogador.ilha_terrenos || 0) > 0)) { cena.definirIlha(null); }
        else {
            const feitas = (d.partes || []).slice(0, d.obras || 0).map((o) => o.id);
            const p = proximaObra();
            cena.definirIlha({ feitas, proxima: p && S.jogador.nivel >= p.nivel ? p.id : null, x: d.x || null, caca: d.caca || null,   // (fase 118: as pistas)
                               canhoes: feitas.includes('canhoes') && !d.canhoes_hoje, cartografo: feitas.includes('cartografo') });   // fase 130
        }
        const b = el.btnIlha;
        if (b) {
            b.hidden = !ilhaPode();
            const em = b.querySelector('em');
            if (em) em.textContent = naIlha() ? 'Fazenda' : 'Ilha';
            b.title = naIlha() ? 'Voltar de navio para a fazenda' : 'Zarpar para a Ilha da Caveira Dourada';
        }
    }
    // no píer: o convite (ou o que falta) para a ilha
    function htmlIlhaChamada() {
        if (!S || !S.mar) return '';
        const d = ilhaDe();
        if (d.pode_ir) return `<p class="aviso">${itemDe(culturas.leme_dourado || { id: 'leme_dourado' }, 16)} A <b>Ilha da Caveira Dourada</b> está aberta: ${d.obras || 0} de 15 obras prontas${d.x ? ', e o baú de hoje está esperando num X da ilha' : ''}.</p>`;
        return `<p class="aviso">No nível 46, com o <b>kit de expedição</b> no barco (Melhorias do mar), o navio zarpa para a <b>Ilha da Caveira Dourada</b>.</p>`;
    }
    /* ---------- Fase 111: o cachorro da ilha ----------
       Quem chega na ilha escolhe um (uma vez só) entre os 10 desenhos do Jessé e dá o nome; o Churros (o corgi
       marrom) é homenagem ao cachorro do 1º do ranking e vem com esse nome. O bônus vale só na ilha e é igual
       para todos (fazenda_aplicar e fazenda_ilha_bau): +1 na colheita da ilha e o baú do dia mais rico. */
    let caoEscolhido = null, caoNome = '';
    const caoIco = (raca, px) => {
        const u = window.FazendaCaes ? window.FazendaCaes.url(raca) : '';
        return u ? `<img src="${u}" alt="" class="px" style="height:${px}px;width:auto;vertical-align:middle">` : ico('coracao', px);
    };
    const BONUS_CAO = 'Na ilha ele ajuda: os canteiros da ilha rendem <b>+1</b> na colheita e o baú do dia vem com <b>+50% de moedas</b> (e diamante em 1 de cada 3).';
    function htmlCachorro() {
        const F = window.FazendaCaes, c = S.jogador.cachorro;
        if (!F) return '<p class="vazio-msg">Carregando...</p>';
        if (c) {
            const churros = c.raca === 'churros';
            return `<div class="cao-meu"><img src="${F.url(c.raca)}" alt="" class="px"><p class="fala"><b>${esc(c.nome)}</b>, ${churros ? 'o corgi marrom' : 'seu ' + esc(F.nome(c.raca).toLowerCase())}, mora na ilha e passeia pela rua da vila. ${BONUS_CAO}</p></div>
                ${churros ? '<p class="aviso">O Churros é homenagem ao cachorro do 1º do ranking: o nome dele não muda.</p>'
                    : `<div class="cao-nome"><label>Trocar o nome <input type="text" maxlength="20" data-cao-nome value="${esc(caoNome || c.nome)}"></label><button type="button" class="botao verde" data-cao-salvar="${esc(c.raca)}">Salvar</button></div>`}`;
        }
        const sel = caoEscolhido;
        const cards = F.ORDEM.map((id) => `<button type="button" class="cao-card${sel === id ? ' ativo' : ''}" data-cao="${id}" aria-pressed="${sel === id}"><img src="${F.url(id)}" alt="" class="px"><span>${id === 'churros' ? 'Churros' : esc(F.nome(id))}</span></button>`).join('');
        return `<p class="fala">Um cachorro quer morar com você na Ilha da Caveira Dourada! Escolha um e dê o nome. ${BONUS_CAO}</p>
            <div class="cao-grade">${cards}</div>
            ${!sel ? '' : sel === 'churros' ? '<p class="aviso">O <b>Churros</b>, o corgi marrom, é homenagem ao cachorro do 1º do ranking: ele vem com esse nome, que não muda.</p>'
                : `<div class="cao-nome"><label>Nome do ${esc(F.nome(sel).toLowerCase())} <input type="text" maxlength="20" data-cao-nome placeholder="2 a 20 letras" value="${esc(caoNome)}"></label></div>`}
            <div class="rodape-painel"><span class="preco">A raça é uma vez só; o nome dá para trocar depois.</span><button type="button" class="botao verde" data-cao-salvar="${sel || ''}"${sel ? '' : ' disabled'}>${sel === 'churros' ? 'Levar o Churros' : 'Levar este'}</button></div>`;
    }
    /* ---------- Fase 117: o Capitão do cais ----------
       Na ilha, todo dia ele pede 3 entregas com o que a ilha dá até o seu nível. Cada uma paga 1,8x o preço do
       celeiro em moedas, e XP; a 3ª dá também 5 diamantes. Entregando as 3, o baú do Capitão: 10 diamantes e um
       material raro do píer. Os pedidos vêm do servidor (fazenda_capitao) quando o painel abre. */
    let capitaoDados = null, capitaoCarregando = false;
    function carregarCapitao() {
        if (capitaoCarregando) return;
        capitaoCarregando = true;
        rpc('fazenda_capitao', { p_token: token }).then((r) => { capitaoDados = r; })
            .catch((e) => { capitaoDados = { erro: e.message }; })
            .finally(() => { capitaoCarregando = false; if (painelAtual === 'capitao') abrirPainel('capitao', true); });
    }
    function htmlCapitao() {
        const d = capitaoDados;
        if (!d) return '<p class="vazio-msg">O Capitão está conferindo a lista...</p>';
        if (d.erro) return `<p class="vazio-msg">${esc(d.erro)}</p>`;
        const n = (v) => Number(v || 0).toLocaleString('pt-BR');
        const pedidos = d.pedidos || [], feitos = pedidos.filter((p) => p.feito).length;
        const linhas = pedidos.map((p) => {
            const c = culturas[p.item] || { id: p.item, nome: p.item }, tem = Math.min(p.tem, p.qtd), da = p.tem >= p.qtd;
            const premio = `${ico('moeda', 13)} ${n(p.moedas)} · ${ico('xp', 13)} ${n(p.xp)}${p.diamantes ? ` · ${ico('diamante', 13)} ${p.diamantes}` : ''}`;
            return `<div class="item${p.feito ? ' feito' : ''}"><span class="ico">${itemDe(c, 36)}</span><span>
                <span class="nome">${p.qtd}× ${esc(c.nome)}</span>
                <span class="det"><span class="txt">${p.feito ? 'Entregue! O Capitão agradece.' : `Você tem ${n(tem)} de ${n(p.qtd)}`}</span><span class="txt">${premio}</span></span></span>
                ${p.feito ? `<span class="chip">${ico('check', 14)} Feito</span>`
                    : `<button type="button" class="botao pequeno ${da ? 'verde' : 'creme'}" data-capitao-entregar="${p.slot}"${da ? '' : ' disabled'}>Entregar</button>`}</div>`;
        }).join('');
        const bau = d.bau
            ? `<p class="aviso">${spr(1203, 26)} Baú de hoje aberto: ${ico('diamante', 14)} ${d.bau.diamantes} e ${itemDe(culturas[d.bau.raro] || { id: d.bau.raro }, 18)} ${esc((culturas[d.bau.raro] || {}).nome || d.bau.raro)}. Amanhã tem pedido novo!</p>`
            : `<p class="aviso">${spr(1203, 26)} Entregue os 3 (${feitos}/3) e ganhe o <b>baú do Capitão</b>: ${ico('diamante', 14)} 10 e um material raro do píer.</p>`;
        return `<div class="cao-meu">${spr(1204, 96)}<p class="fala">Arr, marujo! O navio parte com a maré e o porão está vazio. Traga o que a ilha dá e eu pago bem. A 3ª entrega vale ${ico('diamante', 14)} 5 a mais.</p></div>
            <div class="lista">${linhas || '<p class="vazio-msg">Hoje o Capitão não tem pedidos.</p>'}</div>${bau}
            <p class="capitao-nota">O que está guardado para os bichos ou o navio não entra na entrega. Os pedidos trocam todo dia.</p>`;
    }
    function htmlIlhaObras() {
        const d = ilhaDe(), j = S.jogador, lista = d.partes || [];
        if (!d.pode_ir) return `<p class="vazio-msg">A ilha abre no nível 46, com o kit de expedição no barco.</p>`;
        const cao = j.cachorro;   // fase 111
        const linhaCao = `<div class="lista"><div class="item"><span class="ico">${caoIco(cao ? cao.raca : 'golden', 36)}</span><span>
                <span class="nome">${cao ? `Seu cachorro: ${esc(cao.nome)}` : 'Um cachorro para a ilha'}</span>
                <span class="det"><span class="txt">${cao ? 'Os canteiros da ilha rendem +1 na colheita e o baú do dia vem mais rico.' : 'Escolha um cachorro: ele dá bônus na ilha.'}</span></span></span>
                <button type="button" class="botao pequeno ${cao ? 'creme' : 'verde'}" data-painel-ir="cachorro">${cao ? 'Ver' : 'Escolher'}</button></div></div>`;
        const linhas = lista.map((o, k) => {
            const feita = k < (d.obras || 0), proxima = k === (d.obras || 0);
            const falta = Object.entries(o.itens || {}).some(([id, n]) => naCeleiro(id) < n);   // fase 109: o guardado conta
            const pode = proxima && j.nivel >= o.nivel && j.moedas >= o.moedas && !falta;
            return `<div class="item${feita ? ' meta-feita' : ''}${!feita && !proxima ? ' travada' : ''}">
                <span class="ico">${itemDe(culturas[Object.keys(o.itens || {})[0]] || culturas.leme_dourado || { id: 'leme_dourado' }, 36)}</span>
                <span>
                    <span class="nome">${o.n}. ${esc(o.nome)} <small class="qtd">nível ${o.nivel}</small></span>
                    <span class="det"><span class="txt">${esc(o.descricao || '')}</span></span>
                    ${o.efeito ? `<span class="det"><span class="txt efeito-obra">${ico('brilho', 12)} <b>${esc(o.efeito)}</b></span></span>` : ''}
                    ${proxima ? `<span class="det materiais">${htmlMateriais(o.itens)}</span>` : ''}
                </span>
                ${feita ? `<span class="preco">${ico('check', 14)} Pronta</span>`
                    : !proxima || j.nivel < o.nivel ? `<span class="preco">Nível ${o.nivel}</span>`
                    : `<button type="button" class="botao pequeno verde" data-ilha-construir="${esc(o.id)}"${pode ? '' : ' disabled'}>${ico('moeda', 14)} ${numero(o.moedas)}</button>`}
            </div>`;
        }).join('');
        const caca = d.caca, cav = d.caverna;   // fase 118: o mapa do tesouro de hoje e a caverna
        const linhaCaca = !d.obras ? '' : `<div class="lista"><div class="item"><span class="ico">${spr(caca ? 1213 : 1222, 36)}</span><span>
                <span class="nome">Mapa do tesouro de hoje</span>
                <span class="det"><span class="txt">${!caca ? 'O baú de hoje já foi cavado. Amanhã tem outra caça!' : caca.passo >= 3 ? 'O mapa está inteiro: cave o X!' : `${caca.passo} de 3 pedaços. ${PISTA_FALA[caca.passo]}`}</span></span></span>
                ${caca ? `<span class="chip">${[1, 2, 3].map((n) => `<span style="opacity:${n <= caca.passo ? 1 : 0.25}">${pedacoIco(n, 18)}</span>`).join('')}</span>` : ''}</div>
            <div class="item"><span class="ico">${spr(cav ? 1224 : 1223, 36)}</span><span>
                <span class="nome">Caverna da Caveira Dourada</span>
                <span class="det"><span class="txt">${!cav ? 'Fechada com correntes: abre com a 15ª obra (a bandeira no morro).' : cav.hoje ? 'Explorada hoje. Volte amanhã!' : 'Aberta! Explore uma vez por dia.'} Tesouros: ${Object.keys((cav && cav.colecao) || {}).length}/8</span></span></span>
                ${cav ? `<button type="button" class="botao pequeno ${cav.hoje ? 'creme' : 'verde'}" data-painel-ir="caverna">Entrar</button>` : ''}</div></div>`;
        return `${linhaCao}${linhaCaca}<p class="fala">A vila do porto vai sendo construída aos poucos: uma obra por nível, do 46 ao 60. Cada obra dá XP e aparece no lugar dela, na ilha.</p>
            <div class="lista">${linhas}</div>
            <p class="aviso">Os materiais são os do píer e do barco: toras, tábuas, cravos, velas, cordas e cartas náuticas das oficinas e da feira, e os raros do mercador. Com o <b>cais</b> pronto, todo dia tem uma <b>caça ao tesouro</b>: 3 pistas (a pedra da caveira, a garrafa e a pá) dão os pedaços do mapa, e o mapa inteiro mostra o X do <b>baú enterrado</b> (moedas, às vezes diamantes e um raro). Os <b>terrenos da ilha</b> (Loja → Terrenos, ou a placa no mapa) são para plantar e construir como na fazenda. As 15 obras prontas fincam a bandeira no morro.</p>
            <div class="rodape-painel"><button type="button" class="botao verde" data-ilha-ir>${naIlha() ? 'Ver a ilha' : 'Zarpar para a ilha'}</button></div>`;
    }
    // zarpar: o navio sai do píer e a câmera atravessa o mar junto com ele
    function abrirIlha() {
        if (!S || visita) return;
        if (!ilhaPode()) { toast(ERROS.ilha_fechada, 'erro'); return; }
        if (!cena.irPara || (cena.viajando && cena.viajando())) return;
        fecharPainel();
        fecharMar();
        if (constr.ativo) fecharConstrucao();
        if (naIlha()) return;
        som.tocar('festa');
        mostrarStatus(`${itemDe(culturas.leme_dourado || { id: 'leme_dourado' }, 18)} Zarpando para a Ilha da Caveira Dourada...`);
        cena.irPara('ilha', () => {
            atualizarIlha();
            if (!S.jogador.cachorro && ilhaPode() && !painelAtual) setTimeout(() => { if (naIlha() && !painelAtual) abrirPainel('cachorro'); }, 900);   // fase 111
            const d = ilhaDe(), p = proximaObra();
            mostrarStatus(!(S.jogador.ilha_terrenos > 0) ? 'Chegou na ilha! Compre a Praia do Cais (a placa no mapa) para plantar e construir aqui.'
                : d.caca && d.caca.pista ? `${pedacoIco(d.caca.pista.n, 18)} ${PISTA_FALA[d.caca.pista.n - 1]}`   // fase 118
                : d.x ? 'Tem um X na ilha hoje: toque nele para cavar o baú.'
                : p && S.jogador.nivel >= p.nivel ? `Toque na placa da obra para construir: ${p.nome}.` : 'Chegou na ilha!');
        });
        atualizarIlha();
    }
    function voltarDaIlha() {
        if (!naIlha() || (cena.viajando && cena.viajando())) return;
        fecharPainel();
        if (constr.ativo) fecharConstrucao();
        mostrarStatus('Voltando para a fazenda...');
        cena.irPara('fazenda', () => { atualizarIlha(); mostrarStatus('De volta na fazenda.'); });
        atualizarIlha();
    }
    async function construirIlha(id, botao) {
        const o = (ilhaDe().partes || []).find((x) => x.id === id);
        if (!o) return;
        if (!await perguntar(`Construir ${o.nome.toLowerCase()}? Usa ${numero(o.moedas)} moedas e os materiais.`)) return;
        if (botao) botao.disabled = true;
        enfileirar([], async () => {
            const r = await rpc('fazenda_ilha_construir', { p_token: token, p_obra: id });
            aplicarEstado(r.estado);
            som.tocar('festa');
            fecharPainel();
            toast(`${itemDe(culturas.leme_dourado || { id: 'leme_dourado' }, 20)} <b>${esc(o.nome)}</b> pronto na ilha! +${numero(r.xp)} ${ico('xp', 14)}${ilhaDe().obras >= 15 ? ' A bandeira está fincada no morro: a ilha é sua!' : ''}`, 'festa');
            const O = A.OBRAS_ILHA && A.OBRAS_ILHA[id];
            if (O && naIlha()) cena.focarTile(O.x + Math.floor(O.w / 2), O.y + Math.floor(O.h / 2));
        }).finally(() => { if (botao) botao.disabled = false; });
    }
    /* ---------- Fase 118: o mapa do tesouro (as 3 pistas do dia antes do X) e a caverna ---------- */
    const PISTA_FALA = ['A primeira pista é a <b>pedra da caveira</b>: procure na ilha e toque nela.',
        'A próxima pista é uma <b>garrafa com um bilhete</b>: procure na ilha e toque nela.',
        'A última pista é a <b>pá fincada</b>: procure na ilha e toque nela.'];
    const pedacoIco = (n, px) => { const u = A.desenhoUrl ? A.desenhoUrl('pedaco' + n) : ''; return u ? `<img src="${u}" alt="" class="px" style="height:${px}px;width:auto;vertical-align:middle">` : ''; };
    function cavarPista(n) {
        const d = ilhaDe();
        if (!d.caca || !d.caca.pista || d.caca.pista.n !== n) return;
        som.tocar('colher');
        enfileirar([], async () => {
            const r = await rpc('fazenda_ilha_pista', { p_token: token, p_n: n });
            aplicarEstado(r.estado);
            atualizarIlha();
            const mais = `${moeda(numero(r.moedas))}${r.diamantes ? ` e ${r.diamantes} ${ico('diamante', 14)}` : ''}`;
            const c = ilhaDe().caca;
            if (n >= 3) {
                som.tocar('festa');
                toast(`${spr(1213, 24)} <b>O mapa está inteiro!</b> O X apareceu na ilha: cave o baú. (+${mais})`, 'festa');
                const x = ilhaDe().x; if (x && naIlha()) setTimeout(() => cena.focarTile(x.x, x.y), 900);
            } else {
                som.tocar('moeda');
                toast(`${pedacoIco(n, 22)} Pedaço ${n} de 3 do mapa! +${mais}`, 'festa');
                if (c && c.pista) { mostrarStatus(`${pedacoIco(c.pista.n, 18)} ${PISTA_FALA[c.pista.n - 1]}`); if (naIlha()) setTimeout(() => cena.focarTile(c.pista.x, c.pista.y), 900); }
            }
        });
    }
    let cavernaEscolha = null, cavernaAchado = null, cavernaAnim = 0;
    function htmlCaverna() {
        const cav = ilhaDe().caverna;
        if (!cav) return `<p class="vazio-msg">${ERROS.caverna_fechada}</p>`;
        const col = cav.colecao || {}, ids = ['moedas_ouro', 'cristal_azul', 'esmeralda', 'rubi', 'calice_ouro', 'coroa_pirata', 'idolo_dourado', 'caveira_dourada'];
        const achou = Object.keys(col).length;
        const grade = ids.map((id) => {
            const c = culturas[id] || { id, nome: id }, n = col[id] || 0;
            return `<div class="cav-tesouro${n ? '' : ' falta'}" title="${esc(n ? `${c.nome}: achou ${n}` : 'Ainda não achou')}">${itemDe(c, 34)}<span>${n ? esc(c.nome) : '???'}</span>${n ? `<em>×${n}</em>` : ''}</div>`;
        }).join('');
        const achado = cavernaAchado && culturas[cavernaAchado];
        // fase 124: depois da de graça, até 2 a mais por dia com diamantes
        const preco = cav.extra_preco || 10, restam = Math.max(0, (cav.extras_max || 0) - (cav.extras || 0)), extraPode = cav.hoje && restam > 0;
        return `<canvas class="cav-cena px" width="240" height="150" data-caverna-cena></canvas>
            ${achado ? `<p class="aviso">${itemDe(achado, 24)} Você achou <b>${esc(achado.nome)}</b>! Vende no celeiro por ${moeda(numero(achado.venda))}. +3 ${ico('diamante', 14)}</p>`
                : cav.hoje ? `<p class="fala">Você já explorou hoje. A exploração de graça volta à meia-noite: <b data-caverna-relogio>${fmtTempo(ateMeiaNoite())}</b>.${extraPode ? ` Ou explore de novo agora por <b>${preco} ${ico('diamante', 13)}</b> (${restam === 1 ? 'resta 1 hoje' : `restam ${restam} hoje`}).` : ''}</p>`
                : '<p class="fala">Três túneis escuros... Escolha um para explorar. Cada dia, um tesouro e <b>3 diamantes</b>.</p>'}
            ${!cav.hoje || extraPode ? `<div class="cav-tuneis">${['da esquerda', 'do meio', 'da direita'].map((t, k) => `<button type="button" class="botao ${cav.hoje ? 'creme' : 'verde'}" data-caverna-tunel="${k + 1}"${cav.hoje ? ` data-extra="1"${(S.jogador.diamantes || 0) < preco ? ' disabled' : ''}` : ''}>Túnel ${t}${cav.hoje ? ` · ${preco} ${ico('diamante', 12)}` : ''}</button>`).join('')}</div>` : ''}
            <h3 class="cav-titulo">Os tesouros da caverna (${achou}/8)</h3>
            <div class="cav-grade">${grade}</div>
            <p class="capitao-nota">Os tesouros vendem no celeiro. Achou os 8? A conquista <b>Tesouro da Caveira Dourada</b>: ${moeda('500 mil')} e 150 ${ico('diamante', 12)}. A Caveira Dourada é a mais rara.</p>`;
    }
    function animarCaverna() {
        cancelAnimationFrame(cavernaAnim);
        const passo = (t) => {
            const cv = painelAtual === 'caverna' && el.painelCorpo.querySelector('[data-caverna-cena]');
            if (!cv || !A.cavernaCena) return;
            A.cavernaCena(cv, t, { escolha: cavernaEscolha, achado: cavernaAchado });
            const rel = el.painelCorpo.querySelector('[data-caverna-relogio]');   // fase 124: o relógio até a meia-noite
            if (rel) { const txt = fmtTempo(ateMeiaNoite()); if (rel.textContent !== txt) rel.textContent = txt; }
            cavernaAnim = requestAnimationFrame(passo);
        };
        cavernaAnim = requestAnimationFrame(passo);
    }
    // quanto falta para a meia-noite de Brasília (UTC−3), quando o dia do jogo vira (fazenda_hoje)
    function ateMeiaNoite() {
        const t = agora(), d = new Date(t - 3 * 3600e3);
        return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) + 3 * 3600e3 - t;
    }
    function explorarCaverna(canto, botao, extra) {
        if (botao) botao.disabled = true;
        cavernaEscolha = canto;
        som.tocar('clique');
        enfileirar([], async () => {
            const r = await rpc('fazenda_caverna_explorar', extra ? { p_token: token, p_canto: canto, p_extra: true } : { p_token: token, p_canto: canto });
            aplicarEstado(r.estado);
            cavernaAchado = r.item;
            const c = culturas[r.item] || { id: r.item, nome: r.item };
            som.tocar('festa');
            toast(`${itemDe(c, 22)} Na caverna: <b>${esc(c.nome)}</b>${r.novo ? ' (novo na coleção!)' : ''} e +3 ${ico('diamante', 14)}${r.pago ? ` (a exploração custou ${r.pago} ${ico('diamante', 14)})` : ''}`, 'festa');
            if (r.colecao) setTimeout(() => toast(`${spr(1212, 24)} <b>Tesouro da Caveira Dourada!</b> Você achou os 8 tesouros: +${moeda('500 mil')} e +150 ${ico('diamante', 14)}`, 'festa'), 900);
            if (painelAtual === 'caverna') abrirPainel('caverna', true);
        }).finally(() => { if (botao) botao.disabled = false; });
    }
    /* ---------- O baú se abrindo (o desenho do Jessé): cai, treme, abre com o clarão e os prêmios saem voando.
       premios: [{ ico: html, txt }]. Toque (ou "Pegar!") fecha; devolve uma promessa para o que vem depois. ---------- */
    function abrirBauAnim(titulo, premios) {
        return new Promise((pronto) => {
            const fechado = A.desenhoUrl ? A.desenhoUrl('bau_g') : '', aberto = A.desenhoUrl ? A.desenhoUrl('bau_tesouro') : '';
            if (!fechado || !aberto) { pronto(); return; }
            const quieto = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            const fundo = document.createElement('div');
            fundo.className = 'bau-anim' + (quieto ? ' quieto' : '');
            fundo.setAttribute('role', 'dialog'); fundo.setAttribute('aria-modal', 'true'); fundo.setAttribute('aria-label', titulo);
            const n = premios.length;
            fundo.innerHTML = `<div class="bau-palco">
                    <p class="bau-titulo">${titulo}</p>
                    <div class="bau-raios"></div><div class="bau-clarao"></div>
                    <img class="bau-img bau-fechado" src="${fechado}" alt=""><img class="bau-img bau-aberto" src="${aberto}" alt="">
                    ${premios.map((p, k) => `<div class="bau-premio" style="--x:${Math.round((k - (n - 1) / 2) * Math.min(96, 300 / Math.max(n, 1)))}px;--d:${k * 0.16}s">${p.ico}<span>${p.txt}</span></div>`).join('')}
                    ${Array.from({ length: quieto ? 0 : 14 }, (_, k) => `<i class="bau-moedinha" style="--a:${Math.round(-160 + k * 23 + Math.random() * 14)}deg;--r:${Math.round(110 + Math.random() * 70)}px;--d:${(Math.random() * 0.25).toFixed(2)}s">${ico('moeda', 14)}</i>`).join('')}
                    <button type="button" class="botao verde bau-pegar">Pegar!</button>
                </div>`;
            document.body.appendChild(fundo);
            const timers = [];
            let fim = false;
            const fechar = () => { if (fim) return; fim = true; timers.forEach(clearTimeout); fundo.classList.add('saindo'); setTimeout(() => { fundo.remove(); pronto(); }, 220); };
            const abrir = () => { if (fundo.classList.contains('aberto')) return; fundo.classList.add('aberto'); som.tocar('bauAbre'); setTimeout(() => { const b = fundo.querySelector('.bau-pegar'); if (b) b.focus(); }, 50); };
            if (quieto) abrir();
            else {
                [450, 700, 950].forEach((t) => timers.push(setTimeout(() => som.tocar('bauTreme'), t)));
                timers.push(setTimeout(abrir, 1250));
            }
            fundo.addEventListener('click', () => { if (!fundo.classList.contains('aberto')) { timers.forEach(clearTimeout); abrir(); } else if (Date.now() - aberto0 > 600) fechar(); });
            const aberto0 = Date.now() + (quieto ? 0 : 1250);
            const tecla = (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); if (fundo.classList.contains('aberto')) fechar(); else abrir(); } };
            document.addEventListener('keydown', tecla, true);
            const tirar = new MutationObserver(() => { if (!document.body.contains(fundo)) { document.removeEventListener('keydown', tecla, true); tirar.disconnect(); } });
            tirar.observe(document.body, { childList: true });
        });
    }
    // os prêmios de um baú, para a animação
    function premiosBau(moedas, diamantes, raro) {
        const p = [];
        if (moedas) p.push({ ico: ico('moeda', 40), txt: '+' + numero(moedas) });
        if (diamantes) p.push({ ico: ico('diamante', 40), txt: '+' + diamantes });
        if (raro) { const c = culturas[raro] || { id: raro, nome: raro }; p.push({ ico: itemDe(c, 44), txt: esc(c.nome) }); }
        return p;
    }
    function cavarBauIlha() {
        const d = ilhaDe();
        if (!d.obras) return toast(ERROS.ilha_sem_cais);
        if (!d.x) return toast(ERROS.ilha_bau_hoje);
        som.tocar('colher');
        enfileirar([], async () => {
            const r = await rpc('fazenda_ilha_bau', { p_token: token });
            aplicarEstado(r.estado);
            const raro = r.raro ? culturas[r.raro] || { id: r.raro, nome: r.raro } : null;
            abrirBauAnim('Baú enterrado!', premiosBau(r.moedas, r.diamantes, r.raro)).then(() => {   // a animação; o aviso fica no histórico
                toast(`Baú enterrado: ${moeda(numero(r.moedas))}${r.diamantes ? ` e ${r.diamantes} ${ico('diamante', 14)}` : ''}${raro ? ` e ${itemDe(raro, 18)} <b>${esc(raro.nome)}</b>` : ''}!`, 'festa');
            });
        });
    }
    // lançar e fisgar: na fila das ações (a busca de 60 s não passa por cima); o erro vira aviso
    // (tratarErro) e a cena volta a esperar o toque
    function chamadaMar(fn, aplicar) {
        return new Promise((ok, falhou) => {
            enfileirar([], async () => {
                try {
                    const r = await rpc(fn, { p_token: token });
                    aplicar(r);
                    ok(r);
                    return r;
                } catch (e) { falhou(e); throw e; }
            });
        });
    }
    function recolherMarinheiro() {
        const c = cestoMar();
        if (!c) return toast('Contrate o marinheiro (Melhorar → Marinheiro, nível 33) para ele pescar sozinho.');
        if (!c.n) return toast(`O cesto do Seu Nonato está vazio: ele tira 1 peixe a cada ${minutos(S.mar.cesto.intervalo)} minutos, até ${c.max}.`);
        som.tocar('colher');
        enfileirar([], async () => {
            const r = await rpc('fazenda_mar_recolher', { p_token: token });
            aplicarEstado(r.estado);
            const lista = Object.entries(r.peixes || {}).sort((a, b) => (culturas[b[0]] || {}).venda - (culturas[a[0]] || {}).venda);
            if (lista.length) ultimoMarinheiro = lista[0][0];
            const perola = culturas.perola_negra || { id: 'perola_negra' };
            toast(`O Seu Nonato pescou ${r.qtd} peixe(s): ${lista.map(([id, n]) => `${n} ${itemDe(culturas[id] || { id }, 18)}`).join(' ')} +${r.xp} ${ico('xp', 14)}`
                + (r.perolas ? ` e ${r.perolas} ${itemDe(perola, 18)} pérola negra!` : ''), r.perolas || (r.peixes || {}).marlim ? 'festa' : undefined);
            if (r.perolas || (r.peixes || {}).marlim) som.tocar('festa');
            if (mar) mar.atualizar();
        });
    }
    // as melhorias do mar (barco, vara e marinheiro): o que tem agora, o próximo e os peixes de agora
    function efeitoMar(id, k) {
        if (id === 'barco') return `cardume de ${k.max}, 1 peixe a cada ${minutos(k.intervalo)} min`;
        if (id === 'vara') return `${(k.janela / 1000).toLocaleString('pt-BR')} s para fisgar`;
        // fase 65: as peças da tunagem
        if (id === 'motor') return `o cardume enche ${Math.round(k.valor * 100)}% mais rápido`;
        if (id === 'sonar') return `mais peixe grande (como +${k.valor} na vara) e 1 pérola a cada ${k.perola} peixes`;
        if (id === 'porao') return `${Math.round(k.valor * 100)}% de chance de vir 2 peixes numa fisgada`;
        if (id === 'rede') return `o marinheiro pesca ${Math.round(k.valor * 100)}% mais rápido`;
        if (id === 'expedicao') return 'o barco fica pronto para zarpar para a Ilha da Caveira Dourada (nível 46)';
        return `pesca 1 peixe a cada ${minutos(k.intervalo)} min, até ${k.max} no cesto`;
    }
    // fase 69: cada melhoria do mar com a figura dela (antes eram itens que não tinham nada a ver: um peixe
    // para a vara, uma barra de ferro para o motor, a pérola para o sonar...)
    const ICONE_MAR = { barco: 1113, vara: 1114, motor: 1115, sonar: 1116, porao: 1117, rede: 1118, expedicao: 1119 };
    const iconeMar = (id, px) => (id === 'marinheiro' ? A.htmlTile(120, px, 'factory') : spr(ICONE_MAR[id] || 1114, px));
    const PECAS_MAR = ['motor', 'sonar', 'porao', 'rede', 'expedicao'];
    const pecasMar = () => Object.fromEntries(PECAS_MAR.map((id) => [id, S ? melhoriaNivel(id) : 0]));
    // a pintura (o rascunho, até apertar "Pintar"); as cores e bandeiras são as de fazenda_barco_cores
    const CORES_PINTURA = ['padrao', 'branco', 'azul', 'vermelho', 'verde', 'amarelo', 'preto', 'roxo', 'rosa', 'dourado'];
    const BANDEIRAS_PINTURA = { padrao: 'Padrão', brasil: 'Brasil', pirata: 'Pirata', xadrez: 'Xadrez', coracao: 'Coração', estrela: 'Estrela', sertao: 'Sertão',
        ancora: 'Âncora', lua: 'Lua', peixe: 'Peixe', caveira_dourada: 'Caveira dourada', arco_iris: 'Arco-íris', listrada: 'Listrada',
        fazendinha: 'Fazendinha', coroa: 'Coroa', raio: 'Raio' };   // fase 110: + 9
    const CAMPOS_PINTURA = ['casco', 'faixa', 'vela', 'bandeira'];   // fase 110: as velas
    const nivelNavio = () => (S && S.mar && S.mar.barco && S.mar.barco.valor) || 1;
    const PRECO_PINTURA = 20000;
    let pinturaBarco = null;
    const visualBarco = () => ({ casco: 'padrao', faixa: 'padrao', vela: 'padrao', bandeira: 'padrao', ...((S && S.mar && S.mar.visual) || {}) });
    function htmlMateriais(itens) {
        return Object.entries(itens || {}).map(([id, n]) => {
            const k = culturas[id] || { id, nome: id }, tem = naCeleiro(id);   // fase 109: o guardado para o navio conta
            return `<span class="chip${tem < n ? ' falta' : ''}" title="${esc(k.nome)}">${itemDe(k, 16)} ${Math.min(tem, n)}/${n}</span>`;
        }).join('');
    }
    function htmlPintura() {
        const p = pinturaBarco || visualBarco(), atual = visualBarco();
        const mud = CAMPOS_PINTURA.filter((k) => p[k] !== atual[k]);
        const perolas = mud.filter((k) => p[k] === 'dourado').length;
        const cores = (campo) => CORES_PINTURA.map((c) => {
            const cor = (window.FazendaMar && window.FazendaMar.CORES[c]) || '';
            return `<button type="button" class="cor${p[campo] === c ? ' ativa' : ''}" data-pintar="${campo}:${c}" title="${c === 'padrao' ? (campo === 'vela' ? 'A vela de lona (creme)' : 'A cor do próprio barco') : c === 'dourado' ? 'Dourado (pede 1 pérola negra)' : c}"${cor ? ` style="background:${cor}"` : ''}>${c === 'padrao' ? 'P' : c === 'dourado' ? '★' : ''}</button>`;
        }).join('');
        const bandeiras = Object.entries(BANDEIRAS_PINTURA).map(([b, nome]) => {
            const url = b !== 'padrao' && window.FazendaMar ? window.FazendaMar.bandeiraUrl(b) : '';
            return `<button type="button" class="botao pequeno ${p.bandeira === b ? 'verde' : 'creme'}" data-pintar="bandeira:${b}">${url ? `<img src="${url}" alt="" width="24" height="16" class="px">` : ''}${nome}</button>`;
        }).join('');
        return `<h3 class="secao-titulo">Pintura</h3>
            <div class="previa-barco"><canvas data-barco-previa aria-label="Prévia do barco"></canvas></div>
            <p class="det">Casco</p><div class="pintura-cores">${cores('casco')}</div>
            <p class="det">Faixa</p><div class="pintura-cores">${cores('faixa')}</div>
            ${nivelNavio() >= 3 ? `<p class="det">Velas</p><div class="pintura-cores">${cores('vela')}</div>` : ''}
            <p class="det">Bandeira</p><div class="pintura-bandeiras">${bandeiras}</div>
            <div class="rodape-painel">
                <span class="preco">${mud.length ? `${moeda(numero(mud.length * PRECO_PINTURA))}${perolas ? ` + ${perolas} ${itemDe(culturas.perola_negra || { id: 'perola_negra' }, 16)}` : ''}` : 'Sem mudança'}</span>
                <button type="button" class="botao verde" data-pintar-salvar${mud.length ? '' : ' disabled'}>Pintar</button>
            </div>
            <p class="aviso">Cada mudança custa ${numero(PRECO_PINTURA)} moedas. O dourado pede 1 pérola negra.${nivelNavio() >= 3 ? '' : ' A cor das velas libera no barco de pesca (o primeiro com vela).'} A bandeira fica do tamanho do barco: maior no pesqueiro e no navio oceânico.</p>`;
    }
    function htmlMarMelhorias() {
        if (!S.mar) return '<p class="vazio-msg">Construa o píer (no Litoral) para ir para o alto-mar.</p>';
        const linhas = ['barco', 'vara', 'marinheiro'].map((id) => {
            const m = melhoriaMar(id);
            if (!m) return '';
            const tem = melhoriaNivel(id), atual = tem ? m.niveis[tem - 1] : m.base, prox = m.niveis[tem];
            const travado = prox && S.jogador.nivel < prox.nivel;
            return `<div class="item">
                <span class="ico">${iconeMar(id, 40)}</span>
                <span>
                    <span class="nome">${esc(m.nome)}: ${atual ? esc(atual.nome) : 'ainda não contratado'}</span>
                    <span class="det"><span class="txt">${atual ? `Agora: ${efeitoMar(id, atual)}. ` : ''}${esc(m.descricao)}</span></span>
                    ${prox ? `<span class="det"><span class="txt">Próximo: <b>${esc(prox.nome)}</b> (nível ${prox.nivel}): ${efeitoMar(id, prox)}.</span></span>` : ''}
                    ${prox && prox.itens ? `<span class="det materiais">${htmlMateriais(prox.itens)}</span>` : ''}
                </span>
                ${!prox ? '<span class="preco">No máximo</span>'
                    : travado ? `<span class="preco">Nível ${prox.nivel}</span>`
                    : `<button type="button" class="botao pequeno verde" data-comprar="melhoria:${id}">${ico('moeda', 14)} ${prox.custo.toLocaleString('pt-BR')}</button>`}
            </div>`;
        }).join('');
        const peixes = (S.mar.peixes || []).map((p) => {
            const k = culturas[p.id] || { id: p.id, nome: p.id, venda: 0 };
            return `<li class="chip" title="${esc(k.nome)}: vale ${k.venda.toLocaleString('pt-BR')} moedas">${itemDe(k, 20)} ${esc(k.nome)} · ${Number(p.chance).toLocaleString('pt-BR')}%</li>`;
        }).join('');
        // fase 65: as peças da tunagem (moedas + materiais raros) e a pintura
        const pecas = PECAS_MAR.map((id) => {
            const m = melhoriaMar(id);
            if (!m) return '';
            const tem = melhoriaNivel(id), atual = tem ? m.niveis[tem - 1] : null, prox = m.niveis[tem];
            const travado = prox && S.jogador.nivel < prox.nivel;
            const pede = id === 'rede' && !(S.mar && S.mar.marinheiro) ? 'Precisa do marinheiro. '
                : id === 'expedicao' && melhoriaNivel('barco') < 4 ? 'Precisa do navio oceânico. ' : '';
            return `<div class="item${!tem && travado ? ' travada' : ''}">
                <span class="ico">${iconeMar(id, 40)}</span>
                <span>
                    <span class="nome">${esc(m.nome)}${atual ? `: ${esc(atual.nome)}` : ''}${tem ? ` · ${tem}/${m.niveis.length}` : ''}</span>
                    <span class="det"><span class="txt">${atual ? `Agora: ${efeitoMar(id, atual)}. ` : ''}${pede}${esc(m.descricao)}</span></span>
                    ${prox ? `<span class="det"><span class="txt">${atual ? 'Próximo' : 'Primeiro'}: <b>${esc(prox.nome)}</b> (nível ${prox.nivel}): ${efeitoMar(id, prox)}.</span></span>
                    <span class="det materiais">${htmlMateriais(prox.itens)}</span>` : ''}
                </span>
                ${!prox ? '<span class="preco">No máximo</span>'
                    : travado ? `<span class="preco">Nível ${prox.nivel}</span>`
                    : `<button type="button" class="botao pequeno verde" data-comprar="melhoria:${id}">${ico('moeda', 14)} ${prox.custo.toLocaleString('pt-BR')}</button>`}
            </div>`;
        }).join('');
        return `<div class="lista">${linhas}</div>
            <h3 class="secao-titulo">Tunagem do barco</h3>
            <div class="lista">${pecas}</div>
            ${htmlPintura()}
            <h3 class="secao-titulo">Peixes que dá para pegar agora</h3>
            <ul class="mar-peixes">${peixes}</ul>
            <p class="aviso">Barco maior vai mais longe e acha peixes novos; vara melhor (e o sonar) puxa os maiores. 1 em cada ${S.mar.perola || 200} peixes vem com uma <b>pérola negra</b> (na feira, de 50 a 150 mil). As peças pedem materiais raros: os do mercador, a pérola negra e o marlim-azul. Os peixes do mar vendem no celeiro e dão XP na pesca e de novo na venda. No nível 46, com o kit de expedição, o navio zarpa para a <b>Ilha da Caveira Dourada</b>.</p>
            <div class="rodape-painel"><button type="button" class="botao verde" data-mar-ir>${mar ? 'Voltar para o mar' : 'Ir para o alto-mar'}</button></div>`;
    }

    /* ---------- Fase 63: o evento da semana ----------
       Fecha toda sexta às 22h (Brasília) e premia o top 3 de cada categoria: o servidor fecha sozinho,
       na primeira chamada depois da virada (fazenda_semana_fechar). O painel busca o placar de agora
       (fazenda_evento); o estado traz o fim da semana, os prêmios novos (uma vez só) e os troféus. */
    let eventoDados = null, eventoPremios = [];
    /* ---------- Fase 114: recados particulares (só o dono vê) ----------
       Chegam no estado; a carta abre sozinha quando não tem outra janela aberta, e o recado conta como lido
       assim que aparece (fica na tela até fechar). Os diamantes do recado já entraram no servidor. */
    let recadosAbertos = [];
    const recadosLidos = new Set();
    function checarRecados(estado) {
        const novos = (estado.recados || []).filter((r) => !recadosLidos.has(r.id));
        if (!novos.length || visita) return;
        novos.forEach((r) => recadosLidos.add(r.id));
        recadosAbertos = recadosAbertos.concat(novos);
        som.tocar('festa');
        if (painelAtual) { if (!paineisDepois.includes('recado')) paineisDepois.push('recado'); }   // abre quando a janela de agora fechar
        else abrirPainel('recado');
    }
    // o recado conta como lido quando a carta aparece
    const recadosMarcados = new Set();
    function marcarRecadosLidos() {
        recadosAbertos.filter((r) => !recadosMarcados.has(r.id)).forEach((r) => {
            recadosMarcados.add(r.id);
            enfileirar([], async () => { await rpc('fazenda_recado_lido', { p_token: token, p_id: r.id }); });
        });
    }
    /* fase 115: o Dia dos Namorados da Fazendinha (25/01): a cena ganha as pétalas e o coração do farol, o
       alto-mar a constelação, e o aviso abre uma vez no dia (lembrado no aparelho) */
    function checarDiaEspecial(estado) {
        if (cena.definirEspecial) cena.definirEspecial(!visita && estado.dia_especial ? estado.dia_especial : null);
        if (estado.dia_especial !== 'namorados' || visita) return;
        const chave = 'fazenda_namorados_' + new Date().getFullYear();
        try { if (localStorage.getItem(chave)) return; localStorage.setItem(chave, '1'); } catch (e) { return; }
        if (painelAtual) { if (!paineisDepois.includes('namorados')) paineisDepois.push('namorados'); }
        else abrirPainel('namorados');
    }
    function htmlNamorados() {
        const k = culturas.viih || { id: 'viih', nome: 'Viih' };
        return `<div class="cao-meu"><span>${spr(A.cultura('viih').item, 96)}</span>
            <p class="fala">Hoje, <b>25/01</b>, é o <b>Dia dos Namorados</b> deste universo! Só hoje dá para plantar a flor <b>${esc(k.nome)}</b>: até 25 por ano, ela cresce em 25 min 01 s. Cada ${esc(k.nome)} que você colher vira <b>1 ${ico('diamante', 14)}</b> no celeiro, ou venda na feira por ouro.</p></div>
            <p class="aviso">Repare: pétalas caindo pela fazenda; de noite, o farol da ilha desenha um coração no mar; e no céu do alto-mar aparece uma constelação. Restam ${S.viih_restam || 0} de 25 para plantar hoje.</p>
            <div class="rodape-painel"><button type="button" class="botao creme" data-painel-ir="loja">Ver a semente</button><button type="button" class="botao verde" data-fechar>Que lindo!</button></div>`;
    }
    function htmlRecados() {
        return recadosAbertos.map((r) => `<div class="recado-carta">
                <h3>${esc(r.titulo)}</h3>
                <p>${esc(r.texto).replace(/\n/g, '<br>')}</p>
                ${r.de ? `<p class="recado-de">— ${esc(r.de)}</p>` : ''}
                ${r.diamantes ? `<p class="chips"><span class="chip">${ico('diamante', 14)} +${numero(r.diamantes)} diamantes (já estão com você)</span></p>` : ''}
            </div>`).join('') + `<div class="rodape-painel"><span></span><button type="button" class="botao verde" data-fechar>Obrigado!</button></div>`;
    }
    const CAT_ICONE = { ranking: 'trofeu_ouro', niveis: 'ampulheta_dourada', moedas: 'cofrinho_ouro', vendeu: 'balanca_ouro', comprou: 'sacola_ouro', convites: 'leme_dourado' };
    const ITENS_EVENTO = ['trofeu_ouro', 'trofeu_prata', 'trofeu_bronze', 'ampulheta_dourada', 'cofrinho_ouro', 'balanca_ouro', 'sacola_ouro'];
    // fase 93: usar o prêmio liga um bônus (horas; igual a fazenda_premios_efeitos no servidor)
    const PREMIO_EFEITO = {
        trofeu_ouro: { xp2: 24, crescer: 24 }, trofeu_prata: { xp2: 24 }, trofeu_bronze: { xp2: 12 },
        ampulheta_dourada: { crescer: 24 }, cofrinho_ouro: { venda: 24 }, balanca_ouro: { colheita: 24 }, sacola_ouro: { cafe: 24 },
        perola_negra: { colheita: 12 }   // fase 96
    };
    const NOME_BONUS = { xp2: 'XP em dobro', crescer: 'plantas 2x mais rápidas', venda: '+50% nas vendas do celeiro', colheita: '+50% na colheita', cafe: 'ajudantes em dobro' };
    const ICONE_BONUS = { crescer: 'ampulheta_dourada', venda: 'cofrinho_ouro', colheita: 'balanca_ouro', cafe: 'sacola_ouro' };
    const textoPremio = (id) => Object.entries(PREMIO_EFEITO[id] || {}).map(([b, h]) => `${h} h de ${NOME_BONUS[b]}`).join(' e ');
    const premiosJ = () => (S && S.jogador && S.jogador.premios) || {};
    // o que está ligado agora (dos prêmios e dos diamantes: o XP em dobro e o café são os mesmos)
    function bonusLigados() {
        if (!S) return [];
        const j = S.jogador, p = premiosJ();
        return [['xp2', j.xp2_ate], ['crescer', p.crescer_ate], ['venda', p.venda50_ate], ['colheita', p.colheita50_ate], ['cafe', j.cafe_ate]]
            .filter(([, ate]) => ate && Date.parse(ate) > agora()).map(([b, ate]) => ({ b, ate }));
    }
    function htmlBonusLigados() {
        const l = bonusLigados();
        if (!l.length) return '';
        return `<div class="chips bonus-ligados">${l.map(({ b, ate }) => `<span class="chip">${b === 'xp2' ? ico('xp', 16) : itemDe(culturas[ICONE_BONUS[b]] || { id: ICONE_BONUS[b] }, 16)}<span>${NOME_BONUS[b]}: mais ${fmtTempo(Date.parse(ate) - agora())}</span></span>`).join('')}</div>`;
    }
    const LUGAR = ['1º', '2º', '3º'];
    const regrasEvento = () => (S && S.evento && S.evento.regras) || { categorias: [], diamantes: [30, 18, 10], convite_nivel: 10 };
    const fimEvento = () => (S && S.evento && S.evento.fim ? Date.parse(S.evento.fim) : 0);
    const iconeCat = (cat, px) => itemDe(culturas[CAT_ICONE[cat]] || { id: CAT_ICONE[cat] }, px);
    const numero = (v) => Number(v || 0).toLocaleString('pt-BR');
    function valorEvento(cat, v) {
        if (cat === 'ranking') return `${numero(v)} ${ico('xp', 13)}`;
        if (cat === 'niveis') return `${v} ${Number(v) === 1 ? 'nível' : 'níveis'}`;
        if (cat === 'convites') return `${v} ${Number(v) === 1 ? 'amigo' : 'amigos'}`;
        return moeda(numero(v));   // moedas, vendeu e comprou
    }
    function carregarEvento() {
        enfileirar([], async () => {
            eventoDados = await rpc('fazenda_evento', { p_token: token });
            if (painelAtual === 'evento') abrirPainel('evento', true);
        });
    }
    function htmlEvento() {
        const reg = regrasEvento(), d = eventoDados;
        const falta = (d ? Date.parse(d.fim) : fimEvento()) - agora();
        const chance = reg.chance_item == null ? 100 : reg.chance_item;   // fase 64: o item vem na sorte
        let html = `<p class="fala">Toda semana, de sexta às 22h até a sexta seguinte às 22h, os 3 primeiros de cada categoria ganham diamantes${chance < 100 ? ` e têm ${chance}% de chance de levar um item raro` : ', e o 1º leva um item que só sai daqui'}. Esta semana fecha ${falta > 0 ? `em <b>${fmtTempo(falta)}</b>` : '<b>agora</b>'}.</p>`;
        if (!d) return html + '<p class="vazio-msg">Carregando o placar…</p>';
        html += '<div class="evento-cats">' + reg.categorias.map((c) => {
            const p = (d.placar || {})[c.id] || { top: [], eu: null, total: 0 };
            const premios = [0, 1, 2].map((i) => {
                const id = c.itens[i], k = id && (culturas[id] || { id, nome: id }), sorte = chance < 100 ? `${chance}%: ` : '';
                const item = k ? ` + ${sorte}${itemDe(k, 18)} ${esc(k.nome)}`
                    : chance < 100 ? ` + ${sorte}${itemDe(culturas.madeira_nobre || { id: 'madeira_nobre' }, 18)} material do píer` : '';
                return `<span class="chip">${LUGAR[i]} ${ico('diamante', 12)} ${reg.diamantes[i]}${item}</span>`;
            }).join('');
            const top = p.top.length
                ? '<ol class="evento-top">' + p.top.map((t, i) => `<li${t.eu ? ' class="eu"' : ''}><span class="pos">${LUGAR[i]}</span>${A.htmlAvatar(t.avatar, 20)}<b>${esc(t.apelido)}${t.eu ? ' (você)' : ''}</b><span class="val">${valorEvento(c.id, t.valor)}</span></li>`).join('') + '</ol>'
                : '<p class="det">Ninguém pontuou ainda: quem pontuar primeiro já fica em 1º.</p>';
            return `<div class="evento-cat">
                <h3>${iconeCat(c.id, 28)} ${esc(c.nome)}</h3>
                <p class="det">Conta: ${esc(c.conta)}.</p>
                <div class="evento-premios">${premios}</div>
                ${top}
                <p class="evento-eu">${p.eu ? `Você: <b>${p.eu.posicao}º</b> de ${p.total} · ${valorEvento(c.id, p.eu.valor)}` : 'Você ainda não pontuou aqui.'}</p>
            </div>`;
        }).join('') + '</div>';
        const pas = d.passada;
        if (pas && pas.premios && pas.premios.length) {
            html += '<h3 class="secao-titulo">Semana passada</h3><div class="lista">' + reg.categorias.map((c) => {
                const ps = pas.premios.filter((x) => x.categoria === c.id);
                if (!ps.length) return '';
                return `<div class="item"><span class="ico">${iconeCat(c.id, 32)}</span><span><span class="nome">${esc(c.nome)}</span>
                    <span class="det">${ps.map((x) => `<span>${LUGAR[x.posicao - 1]} ${esc(x.apelido)}${x.eu ? ' (você)' : ''}</span>`).join('')}</span></span></div>`;
            }).join('') + '</div>';
        }
        return html + `<p class="aviso">Convite só conta quando o amigo chega ao nível ${reg.convite_nivel || 10}. Nas moedas, gastar não desconta, e o que entra pela barraca fica só em "vendeu". O XP comprado com diamantes (pacote de XP, trilha dourada e a metade a mais do XP em dobro) não conta no ranking nem em níveis. Em níveis vale o nível que aparece no jogo (conta nova conta do nível 10 em diante). Na barraca, uma mesma pessoa do outro lado vale no máximo 25% do seu total. ${chance < 100 ? `Cada lugar do pódio tira a sorte: com ${chance}% de chance vem o item (o material do píer é sorteado). ` : ''}Os prêmios do evento não vendem no celeiro: lá, tocando em <b>Usar</b>, cada um liga um bônus (XP em dobro, plantas 2x mais rápidas, +50% na venda ou na colheita, ajudantes em dobro); ou venda na feira, de 60 mil para cima. Quem mais convidou pode levar o <b>leme dourado</b>, a peça do píer. As conquistas do evento aparecem no seu perfil.</p>`;
    }
    function htmlEventoPremio() {
        const reg = regrasEvento(), nomeCat = (id) => (reg.categorias.find((c) => c.id === id) || { nome: id }).nome;
        return '<p class="fala">O evento da semana fechou e você subiu ao pódio!</p><div class="lista">' + eventoPremios.map((p) => {
            const k = p.item && (culturas[p.item] || { id: p.item, nome: p.item });
            return `<div class="item"><span class="ico">${k ? itemDe(k, 40) : iconeCat(p.categoria, 40)}</span><span>
                <span class="nome">${LUGAR[p.posicao - 1]} lugar: ${esc(nomeCat(p.categoria))}</span>
                <span class="det"><span class="txt">${valorEvento(p.categoria, p.valor)} · +${p.diamantes} ${ico('diamante', 12)}${k ? ` e <b>${esc(k.nome)}</b> (está no celeiro${PREMIO_EFEITO[k.id] ? `: toque em <b>Usar</b> para ligar ${textoPremio(k.id)}` : ''})` : ''}</span></span></span></div>`;
        }).join('') + `</div><div class="rodape-painel"><button type="button" class="botao creme" data-painel-ir="evento">Ver o evento</button><button type="button" class="botao verde" data-fechar>Oba!</button></div>`;
    }
    // no perfil (o seu e o dos vizinhos): quantas vezes ficou em 1º, 2º e 3º em cada categoria
    function htmlTrofeus(t) {
        t = t || {};
        const linhas = regrasEvento().categorias.filter((c) => t[c.id]).map((c) => {
            const [o, p, b] = t[c.id];
            return `<span class="chip">${iconeCat(c.id, 18)}<span>${esc(c.nome)}: ${[o && `${o}× 1º`, p && `${p}× 2º`, b && `${b}× 3º`].filter(Boolean).join(' · ')}</span></span>`;
        });
        return linhas.length ? `<div class="chips">${linhas.join('')}</div>` : '<p class="det">Ainda sem pódio no evento da semana. Ele fecha toda sexta às 22h.</p>';
    }

    /* ---------- Visitas na porteira: a cada 10 minutos chega alguém (fazenda_visitante; fase 76) ---------- */
    const VISITAS = {
        feirante: { nome: 'Seu Tonico', papel: 'o feirante', sprite: 86,
            fala: (q, item, paga) => `Bom dia! Tô precisando de <b>${q} ${item}</b> pra banca da feira. Pago <b>${paga}</b>, bem mais que no celeiro!` },
        doceira: { nome: 'Dona Benta', papel: 'a doceira', sprite: 99,
            fala: (q, item, paga) => `Ô de casa! Vou fazer uma fornada e me faltam <b>${q} ${item}</b>. Te pago <b>${paga}</b>, combinado?` },
        caminhoneiro: { nome: 'Zeca', papel: 'do caminhão', sprite: 112,
            fala: (q, item, paga) => `E aí! O caminhão tá vazio: levo <b>${q} ${item}</b> de uma vez só. Pago <b>${paga}</b> e ainda dou um bônus de XP.` },
        mascate: { nome: 'Dona Fia', papel: 'a mascate', sprite: 100 },
        mercador: { nome: 'Seu Jacó', papel: 'o mercador', sprite: 111 },   // fase 60: 1 em cada 100 blocos de 3 h
        perks: { nome: 'Perks', papel: 'o 1º do ranking', sprite: 97 }   // fase 66: 1 em cada 30 blocos de 3 h
    };
    const visitaAgora = () => (!visita && S && S.visitante) || null;
    const nomeQtd = (k, n) => { const nome = (k.nome || k.id).toLowerCase(); return n === 1 || /s$/.test(nome) ? nome : nome.replace(/(ão)$/, 'ões').replace(/([^s])$/, '$1s'); };
    let visitaVista = null;
    function atualizarVisitante() {
        const v = visitaAgora();
        cena.definirVisitante(v ? { tipo: v.tipo, item: v.tipo === 'perks' ? A.cultura('luva_perks').item : v.raro ? A.cultura(v.raro).item : v.item ? A.cultura(v.item).item : null } : null);
        if (v && visitaVista !== null && visitaVista !== v.slot) {
            const p = VISITAS[v.tipo];
            toast(v.tipo === 'mercador'
                ? `${spr(p.sprite, 22, 'dungeon')} Visita rara na porteira: <b>${p.nome}</b>, ${p.papel}, trouxe ${itemDe(culturas[v.raro] || { id: v.raro }, 16)} <b>${esc((culturas[v.raro] || {}).nome || 'um material raro')}</b>!`
                : v.tipo === 'perks' ? `${spr(p.sprite, 22, 'dungeon')} Visita rara na porteira: o <b>Perks</b>, ${p.papel}, com ${itemDe(culturas.luva_perks || { id: 'luva_perks' }, 16)} luvas que passam pelo alarme!`
                : `${spr(p.sprite, 22, 'dungeon')} Chegou visita na porteira: <b>${p.nome}</b>, ${p.papel}! Toque nela para conversar.`, v.tipo === 'mercador' || v.tipo === 'perks' ? 'festa' : undefined);
        }
        visitaVista = v ? v.slot : (visitaVista === null ? 0 : visitaVista);
    }
    function descreverVisitante() {
        const v = visitaAgora();
        if (!v) return;
        const p = VISITAS[v.tipo], k = v.item && culturas[v.item];
        const r = v.raro && culturas[v.raro];
        mostrarStatus(`${spr(p.sprite, 22, 'dungeon')} <b>${p.nome}</b>, ${p.papel}: ` + (v.tipo === 'mascate'
            ? `vende adubo para ${v.canteiros} canteiros por ${moeda(v.preco)}.`
            : v.tipo === 'mercador' ? `troca 1 ${r ? itemDe(r, 16) + esc(r.nome.toLowerCase()) : 'material raro'} por ${v.qtd} ${k ? itemDe(k, 16) + esc(nomeQtd(k, v.qtd)) : ''} fora de época.`
            : v.tipo === 'perks' ? `troca ${v.luvas} ${itemDe(culturas.luva_perks || { id: 'luva_perks' }, 16)} luvas (passam pelo alarme do vizinho) por ${v.qtd} ${k ? itemDe(k, 16) + esc(nomeQtd(k, v.qtd)) : ''}.`
            : `quer ${v.qtd} ${k ? itemDe(k, 16) + esc(nomeQtd(k, v.qtd)) : ''} e paga ${moeda(v.paga)}.${v.fora_nivel ? ` É do nível ${v.nivel_item}: feira ou chat.` : ''}`) + ' Toque para conversar.');
    }
    // canteiros que a mascate aduba agora (crescendo e ainda sem adubo)
    const canteirosParaAdubo = () => (S.canteiros || []).filter((c) => !c.adubado && info(c).fase === 'crescendo').length;
    function htmlVisitante(v) {
        const p = VISITAS[v.tipo], ate = hora(v.ate);
        const cabeca = `<div class="visita-topo">${spr(p.sprite, 64, 'dungeon')}<div><b>${p.nome}</b>, ${p.papel}<small>fica até ${ate}</small></div></div>`;
        if (v.tipo === 'mascate') {
            const n = Math.min(v.canteiros, canteirosParaAdubo()), preco = Math.ceil(v.preco * n / v.canteiros);
            return `${cabeca}
                <p class="fala">Psiu! Adubo da boa, direto da serra: aduba até <b>${v.canteiros} canteiros</b> que estão crescendo, e cada um dá <b>+1 item</b> na colheita. Sai por <b>${v.preco}</b> ${ico('moeda', 14)} os ${v.canteiros}.</p>
                <p class="det">${n ? `Agora dá para adubar ${n} canteiro(s): você paga ${moeda(preco)}.` : 'Você não tem canteiro crescendo sem adubo agora: plante e volte a falar com ela.'}</p>
                <div class="rodape-painel">
                    <button type="button" class="botao creme" data-atender="0">Agora não</button>
                    <button type="button" class="botao verde" data-atender="1"${n && S.jogador.moedas >= preco ? '' : ' disabled'}>${spr(1040, 18)} Comprar adubo</button>
                </div>`;
        }
        const k = culturas[v.item] || { id: v.item, nome: v.item, venda: 0 }, tem = Math.max(0, naCeleiro(v.item) - reservaDe(v.item));
        if (v.tipo === 'perks') {   // fase 66: o Perks troca luvas por uma planta fácil em número grande
            const luva = culturas.luva_perks || { id: 'luva_perks', nome: 'Luva do Perks', venda: 50000 };
            return `${cabeca}
                <p class="fala">E aí! Sou o <b>Perks</b>, o 1º do ranking. Quer saber como passo pelo alarme dos vizinhos? Com estas luvas. Me traz <b>${v.qtd} ${itemDe(k, 18)} ${esc(nomeQtd(k, v.qtd))}</b> e eu te dou <b>${v.luvas} ${itemDe(luva, 18)} luvas</b>.</p>
                <div class="oficina-conta">
                    <span>Cada luva leva 1 muda inteira, mesmo com alarme</span>
                    <span class="lucro">Na feira, de ${moeda(numero(luva.venda))} a ${moeda(numero(luva.venda * 3))}</span>
                </div>
                <p class="det"><span class="txt">Você tem ${numero(tem)} ${esc(nomeQtd(k, tem))}${tem < v.qtd ? `: faltam ${numero(v.qtd - tem)}` : ''}. Ele é raro: aparece mais ou menos 1 vez a cada 4 dias.</span></p>
                <div class="rodape-painel">
                    <button type="button" class="botao creme" data-atender="0">Agora não</button>
                    <button type="button" class="botao verde" data-atender="1"${tem >= v.qtd ? '' : ' disabled'}>Trocar ${numero(v.qtd)} ${itemDe(k, 18)}</button>
                </div>`;
        }
        if (v.tipo === 'mercador') {   // fase 60: troca 1 material raro por frutos fora de época
            const r = culturas[v.raro] || { id: v.raro, nome: v.raro, venda: 0 };
            return `${cabeca}
                <p class="fala">Ô de casa! Venho de longe e trago uma coisa rara: <b>1 ${itemDe(r, 18)} ${esc(r.nome.toLowerCase())}</b>, das boas para o píer. Não quero moeda não: troco por <b>${v.qtd} ${itemDe(k, 18)} ${esc(nomeQtd(k, v.qtd))}</b>, que agora não é época e lá de onde eu venho ninguém tem.</p>
                <div class="oficina-conta">
                    <span>Na feira, ${esc(r.nome.toLowerCase())} vai de ${moeda(r.venda)} a ${moeda(r.venda * 3)}</span>
                    <span class="lucro">Serve no píer (nível 31)</span>
                </div>
                <p class="det"><span class="txt">Você tem ${tem} ${esc(nomeQtd(k, tem))}${tem < v.qtd ? `: faltam ${v.qtd - tem}. Fruta fora de época só tem quem guardou da estação dela ou plantou na estufa` : ''}. Ele é raro: aparece mais ou menos 1 vez a cada 12 dias.</span></p>
                <div class="rodape-painel">
                    <button type="button" class="botao creme" data-atender="0">Agora não</button>
                    <button type="button" class="botao verde" data-atender="1"${tem >= v.qtd ? '' : ' disabled'}>Trocar ${v.qtd} ${itemDe(k, 18)}</button>
                </div>`;
        }
        const valeCeleiro = v.qtd * (k.venda || 0), mais = valeCeleiro ? Math.round((v.paga / valeCeleiro - 1) * 100) : 0;
        // fase 76: às vezes pede o que o seu nível ainda não faz: só comprando na feira ou pedindo no chat
        const fora = v.fora_nivel ? `<p class="aviso">${ico('cadeado', 14)} ${esc(k.nome)} é do <b>nível ${v.nivel_item}</b>: você ainda não faz. Compre na <b>feira</b> ou peça no <b>chat</b> para quem já faz. Por isso ele paga o dobro do celeiro e 3x o XP.</p>
            ${tem < v.qtd ? `<p class="det"><button type="button" class="botao pequeno creme" data-chat-feira="${esc(v.item)}">${ico('moeda', 14)} Ver na feira</button>
                <button type="button" class="botao pequeno verde" data-visita-chat>${ico('chat', 14)} Pedir no chat</button></p>` : ''}` : '';
        return `${cabeca}
            <p class="fala">${p.fala(v.qtd, `${itemDe(k, 18)} ${esc(nomeQtd(k, v.qtd))}`, `${v.paga} ${ico('moeda', 14)}`)}</p>
            <div class="oficina-conta">
                <span>No celeiro valeria ${moeda(valeCeleiro)}</span>
                <span class="lucro">Paga ${moeda(v.paga)} (+${mais}%) e ${v.xp} ${ico('xp', 12)}</span>
            </div>
            ${fora}
            <p class="det">Você tem ${tem} ${itemDe(k, 16)}${reservaDe(v.item) ? ' (fora o reservado para os bichos)' : ''}${tem < v.qtd ? `: faltam ${v.qtd - tem}.` : '.'}</p>
            <div class="rodape-painel">
                <button type="button" class="botao creme" data-atender="0">Agora não</button>
                <button type="button" class="botao verde" data-atender="1"${tem >= v.qtd ? '' : ' disabled'}>Entregar ${v.qtd} ${itemDe(k, 18)}</button>
            </div>`;
    }
    function atender(entregar) {
        const v = visitaAgora();
        if (!v) return fecharPainel();
        fecharPainel();
        S.visitante = null;        // ela já vai embora andando; o servidor confirma
        atualizarVisitante();
        enfileirar([], async () => {
            const r = await rpc('fazenda_atender', { p_token: token, p_entregar: entregar, p_slot: v.slot });
            const p = VISITAS[v.tipo];
            if (r.resposta === 'entregou') {
                som.tocar(v.tipo === 'mascate' ? 'cuidar' : 'moeda');
                const raro = v.raro && culturas[v.raro];
                toast(v.tipo === 'mascate'
                    ? `${spr(1040, 20)} ${p.nome} adubou ${r.adubados} canteiro(s): +1 item na colheita de cada.`
                    : v.tipo === 'mercador' ? `${itemDe(raro || { id: v.raro }, 20)} ${p.nome} deixou 1 <b>${esc(raro ? raro.nome.toLowerCase() : 'material raro')}</b> no celeiro! Guarde para o píer (nível 31) ou venda na feira.`
                    : v.tipo === 'perks' ? `${itemDe(culturas.luva_perks || { id: 'luva_perks' }, 20)} O Perks deixou <b>${v.luvas} luvas</b> no celeiro! Visitando um vizinho, toque num canteiro com alarme para usar.`
                    : `${spr(p.sprite, 20, 'dungeon')} ${p.nome} levou o pedido: +${v.paga} ${ico('moeda', 14)} +${v.xp} ${ico('xp', 14)}`, 'festa');
            } else {
                toast(`${spr(p.sprite, 20, 'dungeon')} ${p.nome} foi embora. Daqui a pouco chega outra visita.`);
            }
            aplicarEstado(r.estado);
        });
    }

    /* ---------- Galinheiro: cresce com os bichos pequenos (igual a fazenda_galinheiro_linhas) ---------- */
    function linhasGalinheiro(fonte) {
        const n = (fonte.animais || []).filter((a) => ['galinha', 'pato', 'coelho'].includes(a.tipo)
            && !(fonte.construcoes || []).some((c) => c.tipo === 'cercado_' + a.tipo)).length;
        const quer = n >= 9 ? 4 : n >= 6 ? 3 : n >= 1 ? 2 : 0;   // fase 45: sem bicho pequeno fora de cercado, não tem galinheiro
        if (!quer) return { linhas: 0, quer: 0 };
        let linhas = 2;
        while (linhas < quer) {
            const y = 7 + linhas;
            const ocupado = (fonte.canteiros || []).some((c) => c.y === y && c.x >= 0 && c.x <= 6)
                || (fonte.construcoes || []).some((c) => { const t = tamanhoItem(c.tipo); return c.x <= 6 && c.x + t.w > 0 && c.y <= y && c.y + t.h > y; });
            if (ocupado) break;
            linhas++;
        }
        return { linhas, quer };
    }
    let avisouGalinheiro = false;
    function atualizarGalinheiro() {
        const fonte = visita || S;
        if (!fonte) return;
        const g = !visita && S.galinheiro ? S.galinheiro : linhasGalinheiro(fonte);
        cena.definirGalinheiro(g.linhas);
        // fase 45: o pasto do começo só fica enquanto tiver bicho grande sem cercado (igual a fazenda_pasto)
        cena.definirPasto(!visita && S.galinheiro && 'pasto' in S.galinheiro ? S.galinheiro.pasto
            : (fonte.animais || []).some((a) => ['vaca', 'ovelha', 'porco'].includes(a.tipo) && !(fonte.construcoes || []).some((c) => c.tipo === 'cercado_' + a.tipo)));
        if (!visita && g.quer > g.linhas && !avisouGalinheiro) {
            avisouGalinheiro = true;
            toast(`${spr(A.ANIMAL.galinha, 20)} Os bichos estão apertados! Em Construir → Bichos tem um cercado para cada um (galinhas, coelhos, patos...): coloque onde quiser e eles se mudam para lá.`);
        }
    }

    /* ---------- Ração reservada no celeiro (o "vender" não leva) ---------- */
    const reservaDe = (item) => (S && S.reservas && S.reservas[item]) || 0;
    const MAX_REFEICOES = 10;
    // o que sai das oficinas (as que têm receita de entrada)
    const produtosFinais = () => (S.itens || []).filter((it) => it.entradas && it.produz).map((it) => it.produz);
    // quais dos seus animais comem esse item, e quanto vai numa refeição de todos eles
    function quemCome(item) {
        const tipos = (S.animais_tipos || []).filter((t) => t.racao === item && S.animais.some((a) => a.tipo === t.id));
        if (!tipos.length) return null;
        const qtd = (t) => S.animais.filter((a) => a.tipo === t.id).length;
        return {
            nomes: tipos.map((t) => `${qtd(t)} ${t.nome.toLowerCase()}${qtd(t) > 1 ? 's' : ''}`).join(' e '),
            porRefeicao: tipos.reduce((soma, t) => soma + qtd(t) * t.racao_qtd, 0),
            sprite: A.ANIMAL[tipos[0].id]
        };
    }
    function htmlReserva(k, come) {
        const res = reservaDe(k.id);
        if (!res) {
            return `<button type="button" class="botao pequeno creme reserva-btn" data-reserva="${esc(k.id)}:2">${spr(come.sprite, 18)} Reservar para ${esc(come.nomes)}</button>`;
        }
        const ref = Math.floor(res / come.porRefeicao);
        return `<span class="reserva">${spr(come.sprite, 18)} Guardando <b>${res}</b> para ${esc(come.nomes)} (${ref} refeiç${ref === 1 ? 'ão' : 'ões'})
            <button type="button" class="botao mini creme" data-reserva="${esc(k.id)}:${ref - 1}" aria-label="Guardar menos">−</button>
            <button type="button" class="botao mini creme" data-reserva="${esc(k.id)}:${ref + 1}" aria-label="Guardar mais"${ref >= MAX_REFEICOES ? ' disabled' : ''}>+</button></span>`;
    }

    // fase 68: o reator deixou o bicho radioativo (meia hora dando o produto a cada 2 min, direto no celeiro)
    const radioativo = (a) => !!(a && a.radioativo_ate && Date.parse(a.radioativo_ate) > agora());
    const FEMEA = new Set(['galinha', 'vaca', 'ovelha', 'cabra', 'bufala', 'tartaruga']);   // para os textos: "a vaca radioativa", "o porco radioativo"
    function infoAnimal(a) {
        const t = tipoAnimal(a.tipo);
        if (!t) return { estado: 'produzindo' };
        if (!a.alimentado_em) return { estado: 'fome', t };
        const pronto = Date.parse(a.alimentado_em) + t.tempo_seg * 1000;
        const falta = pronto - agora();
        if (falta <= 0) return { estado: 'pronto', t };
        return { estado: 'produzindo', t, prog: 1 - falta / (t.tempo_seg * 1000), resta: falta };
    }

    const DEMO_ANIMAIS = [
        { id: 'd1', tipo: 'galinha', estado: 'pronto', produto: 125 },
        { id: 'd2', tipo: 'galinha', estado: 'produzindo' },
        { id: 'd3', tipo: 'vaca', estado: 'produzindo' },
        { id: 'd4', tipo: 'vaca', estado: 'fome', racao: 20 }
    ];
    // Construções de enfeite atrás da tela de entrada
    const DEMO_CONSTRUCOES = [
        ...[8, 9, 10, 11, 12, 13, 14, 15].map((x) => ({ x, y: 8, tipo: 'caminho_terra' })),
        ...[9, 10, 11, 12, 13, 14].map((x) => ({ x, y: 2, tipo: 'cerca' })),
        { x: 8, y: 2, tipo: 'girassol' }, { x: 15, y: 2, tipo: 'girassol' },
        { x: 8, y: 10, tipo: 'arvore' }, { x: 12, y: 10, tipo: 'pinheiro' }, { x: 15, y: 10, tipo: 'arvore_outono' },
        { x: 10, y: 10, tipo: 'flores' }, { x: 11, y: 10, tipo: 'flores' }, { x: 14, y: 9, tipo: 'feno' },
        { x: 17, y: 8, tipo: 'colmeia' }, { x: 19, y: 9, tipo: 'placa' }
    ];

    function visualAnimais() {
        if (!S) return DEMO_ANIMAIS;
        return meusAnimais().map((a) => {
            const i = infoAnimal(a);
            return {
                id: a.id, tipo: a.tipo, estado: i.estado, progresso: i.prog,
                radioativo: radioativo(a),   // fase 68: brilha verde e solta o produto
                racao: i.t ? A.cultura(i.t.racao).item : null,
                produto: i.t ? A.cultura(i.t.produto).item : null
            };
        });
    }

    // item que produz sozinho (amoreira): pronto quando passou o tempo desde a última colheita
    function infoProducao(c) {
        const it = tipoItem(c.tipo);
        if (!it || !it.produz || it.entradas) return null;   // oficina tem regra própria
        const pronto = !c.colhido_em ? agora() : Date.parse(c.colhido_em) + it.produz_seg * 1000;
        return { it, falta: pronto - agora(), produto: culturas[it.produz] };
    }
    /* ---------- Oficinas: transformam o que você colhe em produtos mais caros ---------- */
    // Cada oficina guarda até 10 receitas no estoque e trabalha sozinha: termina uma, começa a
    // próxima. O servidor só faz a conta quando a fazenda carrega; aqui ela anda até agora.
    const temEfeito = (ef) => !!S && (S.construcoes || []).some((m) => (tipoItem(m.tipo) || {}).efeito === ef);
    function infoOficina(c) {
        const it = tipoItem(c.tipo);
        if (!it || !it.entradas) return null;
        const produto = culturas[it.produz] || { id: it.produz, nome: it.produz, xp: 0, venda: 0 };
        // na rede, o produto sai sozinho se tiver para onde ir (celeiro, baú ou oficina que usa ele)
        const rede = S && !visita ? vizinhosNaRede(c.x, c.y) : null;
        const ligada = !!rede && (rede.baus.length + rede.oficinas.length > 0 || rede.celeiro);
        const auto = !!rede && (rede.celeiro || rede.baus.length > 0 || rede.oficinas.some((k) => (tipoItem(k.tipo).entradas || {})[it.produz]));
        const dur = segOficina(it) * 1000;
        let t = c.iniciado_em ? Date.parse(c.iniciado_em) : null, estoque = c.estoque || 0, prontos = c.prontos || 0;
        for (let n = 0; t != null && agora() >= t + dur && n < 48; n++) {
            if (!auto) prontos += it.produz_qtd;   // com a fábrica automática vai direto para o celeiro
            t = estoque > 0 ? (estoque--, t + dur) : null;
        }
        const base = { x: c.x, y: c.y, it, produto, estoque, prontos, auto, ligada, rede };
        if (t == null) return { ...base, estado: 'parada' };
        const falta = t + dur - agora();
        return { ...base, estado: 'trabalhando', falta, progresso: 1 - falta / dur, termina: t + dur + estoque * dur };
    }
    // ingredientes que faltam (a ração reservada não conta)
    const faltaParaReceita = (it) => Object.entries(it.entradas)
        .map(([item, qtd]) => ({ item, falta: qtd - Math.max(0, naCeleiro(item) - reservaDe(item)) }))
        .filter((f) => f.falta > 0);
    const nomeItem = (id) => esc(((culturas[id] || {}).nome || id).toLowerCase());
    const receitaHtml = (it) => Object.entries(it.entradas).map(([item, qtd]) => `${qtd} ${itemDe(culturas[item] || { id: item }, 16)}`).join(' + ') +
        ` → ${itemDe(culturas[it.produz] || { id: it.produz }, 16)} (${fmtDuracao(segOficina(it))})`;

    let cacheVisitaCons = {};
    // a cena pede a lista a cada quadro: refeita no máximo 5 vezes por segundo (ou quando a fazenda muda)
    let cacheVisual = { cons: null, em: 0, lista: null, visita: null };
    function visualConstrucoes() {
        if (!S) return DEMO_CONSTRUCOES;
        const cons = visita ? visita.construcoes : S.construcoes, t = performance.now();
        if (cacheVisual.cons === cons && cacheVisual.visita === visita && t - cacheVisual.em < 200) return cacheVisual.lista;
        cacheVisual = { cons, em: t, visita, lista: montarVisualConstrucoes() };
        return cacheVisual.lista;
    }
    function montarVisualConstrucoes() {
        if (visita) {   // na fazenda do vizinho os canos também ligam uns nos outros (sem a luz: a energia é dele)
            const cons = visita.construcoes || [];
            if (cacheVisitaCons.cons !== cons) {
                const r = cons.some((c) => c.tipo === 'cano') ? redeCanos(cons) : null;
                cacheVisitaCons = { cons, lista: r ? cons.map((c) => (c.tipo === 'cano' ? { ...c, cano: r.lados.get(c.x + ',' + c.y) } : c)) : cons };
            }
            return cacheVisitaCons.lista;
        }
        // sinal da rede: luz verde pulsando = ligada e com energia; vermelha piscando = sem energia.
        // A onda verde só corre na rede com oficina trabalhando; ligada mas parada, a luzinha fica fraca
        const sinal = cargaAgora() >= 2 ? 'ok' : 'sem_energia';
        const cons = S.construcoes || [], ativas = new Set();
        const rc = cons.some((c) => c.tipo === 'cano') ? redeCanos() : null;
        if (rc) for (const k of rc.coisas) {
            if (k.papel !== 'oficina' || !k.redes.size) continue;
            const o = infoOficina(cons.find((c) => c.x === k.x && c.y === k.y && c.tipo === k.tipo));
            if (o && o.estado === 'trabalhando') k.redes.forEach((n) => ativas.add(n));
        }
        return cons.map((c) => {
            const o = infoOficina(c);
            if (o) {   // (os itens andando nos canos agora vêm das viagens: visualViagens)
                return { ...c, oficina: { estado: o.prontos > 0 ? 'pronta' : o.estado, trabalhando: o.estado === 'trabalhando', progresso: o.progresso, produto: A.cultura(o.it.produz).item, rede: o.ligada ? sinal : null } };
            }
            if (c.tipo === 'cano') {
                const r = redeCanos(), k = c.x + ',' + c.y;
                return { ...c, cano: r.lados.get(k), rede: (r.membros.get(r.redeDoCano.get(k)) || 0) >= 2 ? sinal : null, ativa: ativas.has(r.redeDoCano.get(k)) };
            }
            // fase 47: com energia elétrica, o alarme gasta 1 ⚡/h; bateria zerada = desligado (a luz para)
            if (c.tipo === 'alarme' && temEletrico() && cargaAgora() < 1) return { ...c, desligado: true };
            if (c.tipo === 'bau') {
                const total = Object.values((S.baus || {})[c.x + ',' + c.y] || {}).reduce((a, n) => a + n, 0);
                return total > 0 ? { ...c, bau: { frac: total / BAU_MAX } } : c;
            }
            if (c.iniciado_em && (tipoItem(c.tipo) || {}).efeito === 'biomassa') return { ...c, ligado: true };
            const cx = caixaPraia(c);   // fase 97: a barraca com venda no caixa mostra o balão
            if (cx) return cx.n > 0 ? { ...c, pronto: true, produto: A.cultura(cx.v.item).item } : c;
            const p = infoProducao(c);
            return p && p.falta <= 0 ? { ...c, pronto: true, produto: A.cultura(p.it.produz).item } : c;
        });
    }

    // o que os itens em volta fazem por um canteiro (aparece ao passar/tocar nele)
    const NOME_EFEITO = {
        seco: 'sem seca', praga: 'sem pragas', erva: 'sem ervas', crescer: 'cresce 10% mais rápido',
        adubo: '+1 item', xp: '+1 XP', sorte: 'sorte (colheita em dobro às vezes)', cerca: 'vizinho pega no máximo 1',
        alarme: 'protegido do vizinho (sem energia, desliga)', estufa: 'estufa: qualquer estação e +25% rápido (4 ⚡)',
        robo: 'o robô colhe e replanta', aspersor: 'sem nenhum problema (aspersor, 1,6 ⚡)'
    };
    function bonusDoCanteiro(c, fonte) {
        const vistos = new Set();
        for (const m of (fonte.construcoes || [])) {
            const it = tipoItem(m.tipo);
            if (!it || !it.efeito || !NOME_EFEITO[it.efeito] || !it.raio) continue;
            if (Math.abs(m.x - c.x) <= it.raio && Math.abs(m.y - c.y) <= it.raio) vistos.add(it.efeito);
        }
        return [...vistos].map((e) => NOME_EFEITO[e]);
    }

    /* ---------- A rede de canos (fase 39; igual a fazenda_rede no SQL) ----------
       Canos encostados uns nos outros formam uma rede; baús, oficinas, o celeiro (x 1..3, y 1..6)
       e a fábrica automática encostados num cano dela fazem parte dela. A oficina busca os
       ingredientes nos baús e no celeiro da rede; o produto vai para outra oficina da rede que usa
       ele, para o celeiro ou para um baú. Guarda tudo até as construções mudarem. */
    const VIZINHOS = [[1, 0], [-1, 0], [0, 1], [0, -1]];   // leste, oeste, sul, norte
    const CELEIRO_PEGADA = { x: 1, y: 1, w: 3, h: 6, papel: 'celeiro', tipo: 'celeiro' };
    // (a fazenda de quem você visita também tem a dela: cons = as construções de lá)
    let cacheCanos = {}, cacheCanosVisita = {};
    function redeCanos(consVisita) {
        const cons = consVisita || (S && S.construcoes) || [];
        if (consVisita && cacheCanosVisita.cons === cons) return cacheCanosVisita;
        if (!consVisita && cacheCanos.cons === cons) return cacheCanos;
        const set = new Set(cons.filter((c) => c.tipo === 'cano').map((c) => c.x + ',' + c.y));
        const redeDoCano = new Map();   // "x,y" do cano → número da rede
        let n = 0;
        for (const k0 of set) {
            if (redeDoCano.has(k0)) continue;
            n++;
            const fila = [k0];
            redeDoCano.set(k0, n);
            while (fila.length) {
                const [x, y] = fila.pop().split(',').map(Number);
                for (const [dx, dy] of VIZINHOS) {
                    const v = (x + dx) + ',' + (y + dy);
                    if (set.has(v) && !redeDoCano.has(v)) { redeDoCano.set(v, n); fila.push(v); }
                }
            }
        }
        const coisas = cons.filter((c) => { const it = tipoItem(c.tipo) || {}; return c.tipo === 'bau' || it.entradas || it.efeito === 'automatico'; })
            .map((c) => { const t = tamanhoItem(c.tipo), it = tipoItem(c.tipo) || {}; return { x: c.x, y: c.y, w: t.w, h: t.h, tipo: c.tipo, papel: c.tipo === 'bau' ? 'bau' : it.entradas ? 'oficina' : 'celeiro' }; });
        coisas.push(CELEIRO_PEGADA);
        const dentro = (k, x, y) => x >= k.x && y >= k.y && x < k.x + k.w && y < k.y + k.h;
        for (const k of coisas) {
            k.redes = new Set();
            for (const [ck, r] of redeDoCano) {
                const [x, y] = ck.split(',').map(Number);
                if (VIZINHOS.some(([dx, dy]) => dentro(k, x + dx, y + dy))) k.redes.add(r);
            }
        }
        const lados = new Map();   // braços de cada cano: para outro cano ou para algo da rede
        for (const ck of set) {
            const [x, y] = ck.split(',').map(Number);
            lados.set(ck, VIZINHOS.map(([dx, dy]) => set.has((x + dx) + ',' + (y + dy)) || coisas.some((k) => dentro(k, x + dx, y + dy))));
        }
        const membros = new Map();   // rede → quantas coisas ela liga (com 2 ou mais ela trabalha)
        for (const k of coisas) for (const r of k.redes) membros.set(r, (membros.get(r) || 0) + 1);
        const r = { cons, set, redeDoCano, coisas, lados, membros, caminhos: new Map() };
        if (consVisita) cacheCanosVisita = r; else cacheCanos = r;
        return r;
    }
    // o que está na mesma rede que a coisa em (x, y) (fora ela mesma)
    function vizinhosNaRede(x, y) {
        const r = redeCanos(), eu = r.coisas.find((k) => k.x === x && k.y === y && k.tipo !== 'celeiro');
        if (!eu || !eu.redes.size) return null;
        const outros = r.coisas.filter((k) => k !== eu && [...k.redes].some((n) => eu.redes.has(n)));
        return { baus: outros.filter((k) => k.papel === 'bau'), oficinas: outros.filter((k) => k.papel === 'oficina'), celeiro: outros.some((k) => k.papel === 'celeiro') };
    }
    const oficinaLigada = (c) => { const v = !!S && vizinhosNaRede(c.x, c.y); return !!v && (v.baus.length + v.oficinas.length > 0 || v.celeiro); };
    // caminho pelos canos de uma pegada até outra (para desenhar a viagem); [] se não achar
    function caminhoCanos(de, para) {
        const r = redeCanos(), chave = `${de.x},${de.y}>${para.x},${para.y}`;
        if (r.caminhos.has(chave)) return r.caminhos.get(chave);
        const dentro = (k, x, y) => x >= k.x && y >= k.y && x < k.x + k.w && y < k.y + k.h;
        const encosta = (k, ck) => { const [x, y] = ck.split(',').map(Number); return VIZINHOS.some(([dx, dy]) => dentro(k, x + dx, y + dy)); };
        const inicio = [...r.set].filter((ck) => encosta(de, ck));
        const veio = new Map(inicio.map((k) => [k, null]));
        const fila = [...inicio];
        let achou = null;
        while (fila.length) {
            const k = fila.shift();
            if (encosta(para, k)) { achou = k; break; }
            const [x, y] = k.split(',').map(Number);
            for (const [dx, dy] of VIZINHOS) {
                const v = (x + dx) + ',' + (y + dy);
                if (r.set.has(v) && !veio.has(v)) { veio.set(v, k); fila.push(v); }
            }
        }
        const cam = [];
        for (let k = achou; k; k = veio.get(k)) cam.push(k.split(',').map(Number));
        cam.reverse();
        r.caminhos.set(chave, cam);
        return cam;
    }
    // a ponta "celeiro" de uma viagem: o celeiro do mapa ou uma fábrica automática na mesma rede
    // da outra ponta, a de caminho mais curto pelos canos ({ k, cam } ou null)
    function pontaDoCeleiro(outra, saindo) {
        const r = redeCanos(), eu = r.coisas.find((k) => k.x === outra.x && k.y === outra.y && k.tipo !== 'celeiro');
        let melhor = null;
        for (const k of r.coisas) {
            if (k.papel !== 'celeiro' || (eu && ![...k.redes].some((n) => eu.redes.has(n)))) continue;
            const cam = saindo ? caminhoCanos(k, outra) : caminhoCanos(outra, k);
            if (cam.length && (!melhor || cam.length < melhor.cam.length)) melhor = { k, cam };
        }
        return melhor;
    }
    // viagens dos itens (estado.viagens): o jogo só desenha cada uma enquanto ela acontece
    const pegada = (p) => {
        if (!p) return CELEIRO_PEGADA;
        const c = (S.construcoes || []).find((k) => k.x === p[0] && k.y === p[1]);
        const t = c ? tamanhoItem(c.tipo) : { w: 1, h: 1 };
        return { x: p[0], y: p[1], w: t.w, h: t.h };
    };
    const centro = (k) => [k.x + k.w / 2 - 0.5, k.y + Math.min(k.h, 3) / 2 - 0.5];
    /* Fase 44: cada unidade anda sozinha, em fila: 10 girassóis são 10 girassóis passando
       pelo cano, um atrás do outro (e o produto voltando para o celeiro do mesmo jeito). A viagem
       entra na fila quando o jogo a recebe pela primeira vez (o servidor manda as criadas nos
       últimos 2 minutos); quem vai pelo mesmo caminho espera o anterior sair. */
    const MS_POR_QUADRADO = 390;   // dá para acompanhar com o olho sem ficar parado (0,39 s por quadrado)
    const ESPACO_MS = 290;         // um logo atrás do outro: 10 itens viram uma fileira passando
    const MAX_POR_VIAGEM = 20, MAX_NA_TELA = 200;
    let viagensVistas = new Set(), listaVista = null, itensAndando = [];
    const filaRota = new Map();    // caminho → quando ele fica livre para o próximo item
    function agendarViagens(lista) {
        const t0 = agora();
        itensAndando = itensAndando.filter((v) => v.inicio + v.dur > t0);
        for (const [k, livre] of filaRota) if (livre < t0) filaRota.delete(k);
        for (const g of lista) {
            if (viagensVistas.has(g.id) || itensAndando.length >= MAX_NA_TELA) continue;
            let de = pegada(g.de), para = pegada(g.para), cam = [], fab = null;
            // pelo cano: sem caminho (a oficina ou o baú mudou de lugar, ou o cano saiu depois que a
            // viagem foi feita), não desenha; antes o item voava em linha reta por cima da fazenda
            if (!g.direto && (!g.de || !g.para)) {
                // do celeiro ou para o celeiro: a ponta é o celeiro do mapa ou a fábrica automática
                // da mesma rede, a que tiver o caminho mais curto (antes só o celeiro do mapa: com a
                // rede ligada só pela fábrica, o item não aparecia)
                const m = pontaDoCeleiro(g.de ? de : para, !g.de);
                if (m) {
                    if (!g.de) de = m.k; else para = m.k;
                    cam = m.cam;
                    if (m.k.tipo === 'fabrica_auto') fab = m.k.x + ',' + m.k.y;
                }
            } else if (!g.direto) cam = caminhoCanos(de, para);
            if (!g.direto && !cam.length) continue;
            const pontos = [centro(de), ...cam, centro(para)];
            const dur = Math.max(900, (pontos.length - 1) * MS_POR_QUADRADO);
            const rota = `${g.de}>${g.para}`;
            // a hora marcada só vale se for daqui a pouco (o servidor espalha as viagens em até 15 s)
            const marcada = Date.parse(g.em);
            let inicio = Math.max(filaRota.get(rota) || 0, t0, marcada > t0 && marcada < t0 + 20000 ? marcada : 0);
            for (let n = Math.min(g.qtd || 1, MAX_POR_VIAGEM); n > 0 && itensAndando.length < MAX_NA_TELA; n--) {
                itensAndando.push({ pontos, icone: A.cultura(g.item).item, inicio, dur, direto: g.direto, fab, entra: !g.para });
                inicio += ESPACO_MS;
            }
            filaRota.set(rota, inicio);
        }
        viagensVistas = new Set(lista.map((g) => g.id));   // as que saem da lista não voltam
    }
    function visualViagens() {
        if (!S || visita) return [];
        const lista = S.viagens || [];
        if (lista !== listaVista) { listaVista = lista; agendarViagens(lista); }
        return itensAndando;
    }

    let oficinaAberta = null;   // { x, y } da oficina com o painel aberto
    let bauAberto = null;       // { x, y } do baú com o painel aberto
    const BAU_MAX = 200;        // igual a fazenda_bau_livre no SQL
    // painel do baú: o que ele guardou, de onde recolhe e para onde a rede leva
    function htmlBau(b) {
        const itens = Object.entries((S.baus || {})[b.x + ',' + b.y] || {}).filter(([, n]) => n > 0).sort((a, z) => z[1] - a[1]);
        const total = itens.reduce((a, [, n]) => a + n, 0);
        const rede = vizinhosNaRede(b.x, b.y);
        const usam = rede ? new Set(rede.oficinas.flatMap((k) => Object.keys(tipoItem(k.tipo).entradas || {}))) : new Set();
        const txtRede = !rede || (!rede.oficinas.length && !rede.celeiro)
            ? `Sem cano até uma oficina ou o celeiro: o que ele recolhe fica guardado aqui. Ligue com <b>canos de vidro</b> (Construir → Energia).`
            : `Na rede${rede.oficinas.length ? ` com ${rede.oficinas.length} oficina(s)` : ''}${rede.celeiro ? `${rede.oficinas.length ? ' e' : ' com'} o celeiro` : ''}: manda pelo cano o que as oficinas usam${rede.celeiro ? ' e leva o resto para o celeiro (1,6 ⚡ por viagem)' : ''}.`;
        return `
            <p>${total} de ${BAU_MAX} itens guardados</p>
            <span class="estoque-barra"><i style="width:${Math.min(100, Math.round(total / BAU_MAX * 100))}%"></i></span>
            ${itens.length ? '<div class="bau-itens">' + itens.map(([item, n]) => `<span class="chip" title="${nomeItem(item)}${usam.has(item) ? ' (uma oficina da rede usa)' : ''}">${itemDe(culturas[item] || { id: item }, 20)}<span>${n}${usam.has(item) ? ` ${A.htmlItem('cano', 12)}` : ''}</span></span>`).join('') + '</div>'
                : '<p class="vazio-msg">Vazio por enquanto.</p>'}
            <p class="aviso">${A.htmlItem('cano', 16)} ${txtRede}</p>
            <p class="det">Com energia, recolhe sozinho o que estiver encostado nele: o bloco de canteiros, um cercado (coleta e dá ração), uma árvore do pomar e o cesto do lago (1,6 ⚡ cada). Cheio, ele para de recolher.</p>
            <div class="rodape-painel">
                <button type="button" class="botao verde" data-bau-esvaziar${total ? '' : ' disabled'}>Levar tudo para o celeiro</button>
                <button type="button" class="botao creme" data-fechar>Fechar</button>
            </div>`;
    }
    const oficinaDoPainel = () => oficinaAberta && S && (S.construcoes || []).find((k) => k.x === oficinaAberta.x && k.y === oficinaAberta.y);
    function acaoOficina(c, o) {
        oficinaAberta = { x: c.x, y: c.y };
        if (o.prontos > 0) pegarOficina(c, o);
        abrirPainel('oficina');
    }
    // leva os produtos prontos para o celeiro (o balão some na hora; o servidor confirma)
    function pegarOficina(c, o) {
        c.prontos = 0;
        c.estoque = o.estoque;
        c.iniciado_em = o.estado === 'trabalhando' ? new Date(agora() + o.falta - segOficina(o.it) * 1000).toISOString() : null;
        som.tocar('colher');
        enfileirar([], async () => {
            const r = await rpc('fazenda_oficina', { p_token: token, p_x: c.x, p_y: c.y }, SEM_OFICINA);
            if (r.acao === 'coletou') flutuarTile(c.x, c.y, `+${r.qtd} ${itemDe(o.produto, 20)} +${r.xp} ${ico('xp', 14)}`);
            aplicarEstado(r.estado);
        });
    }
    // fase 135: "Pegar tudo" numa chamada só (antes: uma por oficina, cada uma trazendo a fazenda inteira)
    function pegarTodas() {
        const prontas = minhasOficinas().filter(({ o }) => o.prontos > 0);
        if (!prontas.length) return;
        prontas.forEach(({ c, o }) => {
            c.prontos = 0;
            c.estoque = o.estoque;
            c.iniciado_em = o.estado === 'trabalhando' ? new Date(agora() + o.falta - segOficina(o.it) * 1000).toISOString() : null;
        });
        som.tocar('colher');
        enfileirar([], async () => {
            let r;
            try { r = await rpc('fazenda_oficinas_pegar', { p_token: token }, SEM_OFICINA); }
            catch (e) {
                if (!semFuncao(e)) throw e;
                // (a função ainda não está no banco: uma por oficina, como antes)
                for (const { c, o } of prontas) {
                    r = await rpc('fazenda_oficina', { p_token: token, p_x: c.x, p_y: c.y }, SEM_OFICINA);
                    if (r.acao === 'coletou') flutuarTile(c.x, c.y, `+${r.qtd} ${itemDe(o.produto, 20)} +${r.xp} ${ico('xp', 14)}`);
                }
                aplicarEstado(r.estado);
                return;
            }
            (r.lista || []).forEach((p, n) => setTimeout(() => flutuarTile(p.x, p.y, `+${p.qtd} ${itemDe(culturas[p.item] || { id: p.item }, 20)} +${p.xp} ${ico('xp', 14)}`), n * 90));
            aplicarEstado(r.estado);
        });
    }
    // o painel da oficina: a receita, a conta do lucro, o que está fazendo, o estoque
    // fase 82 (B10): oficina nível 2 e 3 (por tipo): a receita fica 15% e 30% mais rápida
    const oficinaNivel = (tipo) => ((S && S.oficina_niveis && S.oficina_niveis.tem) || {})[tipo] || 1;
    const regrasOficinaNivel = () => (S && S.oficina_niveis && S.oficina_niveis.regras) || [];
    const segOficina = (it) => Math.ceil(it.produz_seg * (1 - (((regrasOficinaNivel()[oficinaNivel(it.id) - 2]) || {}).rapidez || 0)));
    const valorReceita = (it) => Object.entries(it.entradas).reduce((a, [item, qtd]) => a + qtd * ((culturas[item] || {}).venda || 0), 0);
    // o que falta na rede para mais uma receita: conta o que já chegou na oficina pelo cano, os baús
    // da rede e o celeiro, se a rede chega nele (igual a fazenda_rede_puxar no SQL)
    function faltaNaRede(o) {
        const chegou = (S.oficina_itens || {})[o.x + ',' + o.y] || {};
        return Object.entries(o.it.entradas).map(([item, qtd]) => {
            let tem = chegou[item] || 0;
            for (const b of o.rede.baus) tem += ((S.baus || {})[b.x + ',' + b.y] || {})[item] || 0;
            if (o.rede.celeiro) tem += Math.max(0, naCeleiro(item) - reservaDe(item));
            return { item, falta: qtd - tem };
        }).filter((f) => f.falta > 0);
    }
    const listaFalta = (falta) => falta.map((f) => `${f.falta} ${itemDe(culturas[f.item] || { id: f.item }, 16)}`).join(', ');
    // por que a rede não manda mais (ou que ela está mandando)
    function motivoRede(o) {
        const falta = faltaNaRede(o);
        const onde = `nos baús${o.rede.celeiro ? ' ou no celeiro' : ''}`;
        // o que outra oficina da rede faz chega sozinho pelo cano quando ela terminar
        const quemFaz = (item) => o.rede.oficinas.find((k) => tipoItem(k.tipo).produz === item);
        const semFonte = falta.filter((f) => !quemFaz(f.item));
        if (falta.length && !semFonte.length) {
            const nomes = [...new Set(falta.map((f) => esc(tipoItem(quemFaz(f.item).tipo).nome.toLowerCase())))].join(' e ');
            return `esperando ${listaFalta(falta)} chegar pelo cano (quem faz na rede: ${nomes}).`;
        }
        if (falta.length) return `falta na rede ${listaFalta(semFonte)}. Guarde ${onde} da rede e ela enche o estoque sozinha.`;
        if (cargaAgora() < 2) return `a rede está sem energia (2 ${ico('raio', 12)} por receita).`;
        return null;
    }
    function htmlOficinaAgora(o) {
        const p = (n) => `${n} ${itemDe(o.produto, 18)}`;
        const abastece = o.ligada && (o.rede.baus.length > 0 || o.rede.celeiro);   // a rede tem de onde trazer ingrediente
        const linhas = [];
        if (o.prontos) linhas.push(`<b>${p(o.prontos)} pronto(s)</b> esperando você pegar.`);
        if (o.estado === 'trabalhando') {
            linhas.push(`Fazendo ${nomeItem(o.it.produz)}: pronto em <b>${fmtTempo(o.falta)}</b>
                <span class="barrinha"><i style="width:${Math.round(o.progresso * 100)}%"></i></span>`);
            if (o.estoque) linhas.push(`Depois faz mais ${o.estoque} sozinha: termina tudo em ${fmtTempo(o.termina - agora())}.`);
            else if (abastece) { const m = motivoRede(o); linhas.push(m ? `Depois dessa, para: ${m}` : `${A.htmlItem('cano', 16)} A rede está mandando mais ingredientes: o estoque enche sozinho.`); }
            else linhas.push('Depois dessa, para: o estoque está vazio.');
        } else if (abastece) {
            const m = motivoRede(o);
            linhas.push(m ? `Parada: ${m}` : `${A.htmlItem('cano', 16)} Os ingredientes já estão a caminho pelo cano: ela começa em instantes.`);
        } else {
            linhas.push('Parada: guarde ingredientes no estoque e ela começa na hora.');
        }
        return linhas.map((l) => `<p>${l}</p>`).join('');
    }
    function htmlOficina(c, o) {
        const it = o.it, max = (S && S.estoque_max) || 10;
        const entra = valorReceita(it), sai = it.produz_qtd * (o.produto.venda || 0), lucro = sai - entra;
        const porDia = Math.floor(86400 / segOficina(it));
        // fase 82: o próximo nível desta oficina (vale para todas do mesmo tipo)
        const nivOf = oficinaNivel(it.id), proxOf = regrasOficinaNivel()[nivOf - 1];
        const ocupado = o.estoque + (o.estado === 'trabalhando' ? 1 : 0);
        const cabe = Math.max(0, max - ocupado);
        const temNoCeleiro = Math.min(...Object.entries(it.entradas).map(([item, qtd]) => Math.floor(Math.max(0, naCeleiro(item) - reservaDe(item)) / qtd)));
        const pode = Math.min(cabe, temNoCeleiro);
        const falta = faltaParaReceita(it);
        return `
            <p class="receita-linha">${receitaHtml(it)}</p>
            <div class="oficina-conta">
                <span>Os ingredientes valem <b>${moeda(entra)}</b></span>
                <span>${itemDe(o.produto, 18)} vale <b>${moeda(sai)}</b></span>
                <span class="${lucro > 0 ? 'lucro' : 'prejuizo'}">Lucro: <b>${lucro > 0 ? '+' : ''}${lucro}</b> ${ico('moeda', 14)} por receita (${entra ? Math.round(lucro / entra * 100) : 0}%)</span>
            </div>
            <p class="det">Sem parar, faz até <b>${porDia * it.produz_qtd}</b> ${itemDe(o.produto, 16)} por dia: <b>+${lucro * porDia}</b> ${ico('moeda', 12)} a mais do que vender os ingredientes, e cada um ainda dá ${o.produto.xp || 0} ${ico('xp', 12)}.</p>
            ${!visita && regrasOficinaNivel().length ? `<h3 class="secao-titulo">Oficina nível ${nivOf}${nivOf > 1 ? `: receita ${Math.round(regrasOficinaNivel()[nivOf - 2].rapidez * 100)}% mais rápida` : ''}</h3>
                ${proxOf ? `<p class="det">Nível ${proxOf.nivel}: a receita fica <b>${Math.round(proxOf.rapidez * 100)}% mais rápida</b> (${fmtDuracao(Math.ceil(it.produz_seg * (1 - proxOf.rapidez)))} em vez de ${fmtDuracao(segOficina(it))}), em todas as ${esc(it.nome.toLowerCase())}s da fazenda.
                    <button type="button" class="botao pequeno verde" data-comprar="oficina:${esc(it.id)}"${S.jogador.moedas >= proxOf.custo ? '' : ' disabled'}>Melhorar: ${ico('moeda', 14)} ${proxOf.custo.toLocaleString('pt-BR')}</button></p>`
                : '<p class="det">Nível máximo.</p>'}` : ''}
            <h3 class="secao-titulo">Agora</h3>
            <div class="oficina-agora" data-oficina-agora>${htmlOficinaAgora(o)}</div>
            <h3 class="secao-titulo">Estoque: ${o.estoque} receita${o.estoque === 1 ? '' : 's'} guardada${o.estoque === 1 ? '' : 's'}${o.estado === 'trabalhando' ? ' + 1 fazendo' : ''} (cabem ${max})</h3>
            <span class="estoque-barra"><i style="width:${Math.round(ocupado / max * 100)}%"></i></span>
            <p class="det">${o.ligada && (o.rede.baus.length || o.rede.celeiro)
                ? `${A.htmlItem('cano', 14)} <b>A rede enche este estoque sozinha</b> (até ${max} receitas, 2 ${ico('raio', 12)} cada) com o que tem nos baús${o.rede.celeiro ? ' e no celeiro' : ''} da rede. Você também pode guardar do celeiro aqui.`
                : 'Guardar tira os ingredientes do celeiro agora (a ração reservada fica). Ela trabalha sozinha até o estoque acabar.'}</p>
            <div class="estoque-botoes">
                <button type="button" class="botao pequeno creme" data-estoque="1"${pode >= 1 ? '' : ' disabled'}>+1</button>
                <button type="button" class="botao pequeno creme" data-estoque="5"${pode >= 5 ? '' : ' disabled'}>+5</button>
                <button type="button" class="botao pequeno verde" data-estoque="${pode}"${pode >= 1 ? '' : ' disabled'}>Encher${pode ? ` (+${pode})` : ''}</button>
                <button type="button" class="botao pequeno creme" data-estoque="-${o.estoque}"${o.estoque ? '' : ' disabled'}>Tirar tudo</button>
            </div>
            ${!cabe ? '<p class="aviso">Estoque cheio.</p>'
                : falta.length ? `<p class="aviso">Para mais uma receita faltam no celeiro: ${falta.map((f) => `${f.falta} ${itemDe(culturas[f.item] || { id: f.item }, 16)}`).join(', ')}.</p>` : ''}
            ${o.ligada ? `<p class="aviso">${A.htmlItem('cano', 18)} Na rede: ${o.rede.baus.length} baú(s)${o.rede.oficinas.length ? `, ${o.rede.oficinas.length} oficina(s)` : ''}${o.rede.celeiro ? ' e o celeiro' : ''}. O produto sai pelo cano para a oficina que usa ele, o celeiro ou um baú. Luz verde nos canos: a rede está trabalhando; vermelha piscando: falta energia.</p>
                ${o.rede.celeiro ? '' : `<p class="det">O celeiro não está nesta rede: ela só pega o que está nos baús. Para usar o que está no celeiro, encoste um cano no próprio celeiro (o prédio grande no canto de cima, à esquerda).</p>`}`
                : S.jogador.nivel >= 16 ? `<p class="det">${A.htmlItem('cano', 16)} Dica: ligue esta oficina com <b>canos de vidro</b> (Construir → Energia) a baús, a outras oficinas e ao celeiro: tudo o que está na mesma rede de canos trabalha junto.</p>` : ''}
            ${lojaD() && o.ligada && cargaAgora() < 2 && precoEnergiaDiamantes() > 0
                ? `<p class="det">${ico('raio', 14)} Sem energia a rede para. ${botaoDiamante('energia', precoEnergiaDiamantes(), 'Encher a energia')}</p>` : ''}
            <div class="rodape-painel">
                ${o.prontos ? `<button type="button" class="botao verde" data-oficina-pegar>Pegar ${o.prontos} ${itemDe(o.produto, 18)}</button>` : '<span></span>'}
                ${lojaD() && o.estado === 'trabalhando' ? botaoDiamante('oficina', precoOficinaDiamantes(o), 'Terminar agora', ` data-x="${c.x}" data-y="${c.y}"`) : ''}
                <button type="button" class="botao creme" data-fechar>Fechar</button>
            </div>`;
    }

    /* ---------- fase 107: o rádio da feira (fase 108: as 4 músicas em sequência, dia e noite) ---------- */
    function htmlFaixas() {
        return `<b>Músicas</b><div class="som-faixas">${som.faixas.map((f, i) => {
            const sel = som.indice === i;
            return `<button type="button" class="botao pequeno ${sel ? 'verde' : 'creme'}" data-faixa="${i}">${sel && som.tocando ? '▶ ' : `${i + 1}. `}${esc(f.nome)}</button>`;
        }).join('')}</div><p class="det">As músicas tocam uma atrás da outra; depois da última, volta para a primeira.</p>`;
    }
    function htmlRadio() {
        const f = som.faixa;
        return `<p class="fala">${som.tocando ? `Tocando agora: <b>${esc(f.nome)}</b>` : som.mudo ? 'O rádio está <b>mudo</b>.' : 'Toque em qualquer lugar para o rádio começar a tocar.'}</p>
            <div class="radio-volume"><button type="button" class="botao creme" data-radio="menos">Abaixar</button>
                <span class="chip">Volume ${som.volMusica}%</span><button type="button" class="botao creme" data-radio="mais">Aumentar</button></div>
            <div class="gerente-acoes">
                <button type="button" class="botao creme" data-radio="anterior">Música anterior</button>
                <button type="button" class="botao verde" data-radio="proxima">Próxima música</button>
            </div>
            ${htmlFaixas()}
            <div class="rodape-painel"><button type="button" class="botao ${som.mudo ? 'verde' : 'creme'}" data-radio="mudo">${ico(som.mudo ? 'som' : 'mudo', 18)} ${som.mudo ? 'Ligar o som' : 'Desligar o som'}</button><button type="button" class="botao creme" data-fechar>Fechar</button></div>`;
    }
    som.aoMudar = () => { if (painelAtual === 'radio' || painelAtual === 'som') abrirPainel(painelAtual, true); };
    setInterval(() => { if (typeof cena !== 'undefined' && cena.radio) cena.radio(som.tocando); }, 1000);

    /* ---------- fase 105: administrar as oficinas ----------
       Todas as oficinas numa tela só, por tipo: o que cada uma está fazendo, o que está pronto, o estoque e
       por que parou. Pegar e encher uma por uma ou todas de uma vez (o encher reparte o que tem no celeiro). */
    let oficinasFiltro = 'todas';
    const minhasOficinas = () => (S && !visita ? (S.construcoes || []) : []).map((c) => ({ c, o: infoOficina(c) })).filter((x) => x.o);
    // quantas receitas cabem e dá para guardar agora, descontando o que já foi reservado para as outras (disp)
    function receitasPossiveis(o, disp) {
        const max = (S && S.estoque_max) || 10, cabe = Math.max(0, max - o.estoque - (o.estado === 'trabalhando' ? 1 : 0));
        const tem = Math.min(...Object.entries(o.it.entradas).map(([item, qtd]) => Math.floor((disp && disp[item] != null ? disp[item] : livreCeleiro(item)) / qtd)));
        return Math.max(0, Math.min(cabe, tem));
    }
    function motivoParada(o) {
        if (o.ligada && (o.rede.baus.length || o.rede.celeiro)) return motivoRede(o) || 'os ingredientes estão vindo pelo cano';
        const falta = faltaParaReceita(o.it);
        return falta.length ? `falta ${listaFalta(falta)} no celeiro` : 'estoque vazio: toque em Encher';
    }
    const lucroReceita = (o) => o.produto.venda * o.it.produz_qtd - valorReceita(o.it);
    function htmlOficinas() {
        const todas = minhasOficinas();
        if (!todas.length) return '<p class="vazio-msg">Você ainda não tem oficinas. Construa uma em Construir → Oficinas.</p>';
        const max = (S && S.estoque_max) || 10;
        const nTrab = todas.filter((x) => x.o.estado === 'trabalhando').length, nPar = todas.length - nTrab;
        const nPronta = todas.filter((x) => x.o.prontos > 0).length, nProd = todas.reduce((a, x) => a + x.o.prontos, 0);
        const encher = todas.filter((x) => receitasPossiveis(x.o) > 0).length;
        const filtros = { todas: () => true, paradas: (x) => x.o.estado !== 'trabalhando', prontas: (x) => x.o.prontos > 0 };
        const abas = [['todas', `Todas ${todas.length}`], ['paradas', `Paradas ${nPar}`], ['prontas', `Com produto ${nPronta}`]];
        const tipos = {};
        for (const x of todas.filter(filtros[oficinasFiltro] || filtros.todas)) (tipos[x.c.tipo] = tipos[x.c.tipo] || []).push(x);
        const blocos = Object.entries(tipos).sort((a, b) => b[1].length - a[1].length).map(([tipo, lista]) => {
            const it = lista[0].o.it, niv = oficinaNivel(it.id), prox = regrasOficinaNivel()[niv - 1];
            const cartoes = lista.sort((a, b) => a.c.y - b.c.y || a.c.x - b.c.x).map(({ c, o }, k) => {
                const ocup = o.estoque + (o.estado === 'trabalhando' ? 1 : 0), pode = receitasPossiveis(o), xy = `${c.x},${c.y}`;
                const estado = o.estado === 'trabalhando'
                    ? `<span class="barrinha"><i style="width:${Math.round(o.progresso * 100)}%"></i></span><small>${itemDe(o.produto, 14)} em ${fmtTempo(o.falta)}${o.estoque ? ` · depois mais ${o.estoque}` : ''}</small>`
                    : `<small class="of-parada">Parada: ${motivoParada(o)}</small>`;
                return `<div class="of-card${o.prontos ? ' of-pronta' : ''}${o.estado !== 'trabalhando' ? ' of-parada-card' : ''}">
                    <div class="of-topo"><b>${lista.length > 1 ? `nº ${k + 1}` : esc(it.nome)}</b>${o.ligada ? ` ${A.htmlItem('cano', 12)}` : ''}<span class="of-estoque">estoque ${ocup}/${max}</span></div>
                    ${estado}
                    <div class="of-botoes">
                        ${o.prontos ? `<button type="button" class="botao pequeno verde" data-of-pegar="${xy}">Pegar ${o.prontos} ${itemDe(o.produto, 14)}</button>` : ''}
                        <button type="button" class="botao pequeno creme" data-of-encher="${xy}"${pode ? '' : ' disabled'}>Encher${pode ? ` +${pode}` : ''}</button>
                        <button type="button" class="botao pequeno creme" data-of-abrir="${xy}">Ver</button>
                        <button type="button" class="botao pequeno creme" data-of-ir="${xy}" title="Ver na fazenda">Ir</button>
                    </div></div>`;
            }).join('');
            return `<div class="of-tipo"><h3 class="secao-titulo">${A.htmlItem(tipo, 24)} ${esc(it.nome)}${lista.length > 1 ? ` <small class="qtd">${lista.length}</small>` : ''} <small class="qtd">nível ${niv}</small></h3>
                <p class="det">${receitaHtml(it)} · lucro ${moeda(curto(lucroReceita(lista[0].o)))} por receita${prox ? ` · <button type="button" class="botao pequeno verde" data-comprar="oficina:${esc(it.id)}"${S.jogador.moedas >= prox.custo ? '' : ' disabled'}>Nível ${prox.nivel}: ${ico('moeda', 12)} ${curto(prox.custo)}</button>` : ''}</p>
                <div class="of-grade">${cartoes}</div></div>`;
        }).join('');
        return `<div class="chips gerente-resumo"><span class="chip"><b>${nTrab}</b> trabalhando</span><span class="chip${nPar ? ' g-alerta' : ''}"><b>${nPar}</b> paradas</span>${nProd ? `<span class="chip"><b>${nProd}</b> produtos prontos</span>` : ''}</div>
            <div class="gerente-acoes">
                <button type="button" class="botao verde" data-of-massa="pegar"${nPronta ? '' : ' disabled'}>Pegar tudo${nProd ? ` (${nProd})` : ''}</button>
                <button type="button" class="botao creme" data-of-massa="encher"${encher ? '' : ' disabled'}>Encher todas${encher ? ` (${encher})` : ''}</button>
            </div>
            <div class="painel-abas" role="tablist">${abas.map(([id, t]) => `<button type="button" role="tab" data-of-filtro="${id}" class="${oficinasFiltro === id ? 'ativa' : ''}">${t}</button>`).join('')}</div>
            ${blocos || '<p class="vazio-msg">Nenhuma oficina aqui.</p>'}`;
    }
    const oficinaEm = (xy) => { const [x, y] = xy.split(',').map(Number); return (S.construcoes || []).find((k) => k.x === x && k.y === y); };
    function guardarNaOficina(c, n, botao) {
        if (botao) botao.disabled = true;
        enfileirar([], async () => {
            const r = await rpc('fazenda_estoque', { p_token: token, p_x: c.x, p_y: c.y, p_receitas: n }, SEM_OFICINA);
            som.tocar('construir');
            toast(`Guardou ${r.receitas} receita(s) no estoque.`);
            aplicarEstado(r.estado);
            if (painelAtual === 'oficinas') abrirPainel('oficinas', true);
        });
    }
    // encher todas: reparte o que tem no celeiro, uma oficina depois da outra (as que dão mais lucro primeiro)
    function encherTodas(botao) {
        const disp = {}, plano = [];
        const lista = minhasOficinas().sort((a, b) => lucroReceita(b.o) - lucroReceita(a.o));
        for (const { c, o } of lista) {
            for (const item of Object.keys(o.it.entradas)) if (disp[item] == null) disp[item] = livreCeleiro(item);
            const n = receitasPossiveis(o, disp);
            if (!n) continue;
            for (const [item, qtd] of Object.entries(o.it.entradas)) disp[item] -= qtd * n;
            plano.push({ c, n });
        }
        if (!plano.length) return toast('Não tem ingrediente no celeiro para nenhuma oficina.', undefined, 'leve');
        if (botao) botao.disabled = true;
        enfileirar([], async () => {
            let total = 0, feitas = 0, r = null;
            try {   // fase 135: todas numa chamada só (antes: uma chamada e uma fazenda inteira de volta por oficina)
                r = await rpc('fazenda_estoque_lote', { p_token: token, p_lista: plano.map(({ c, n }) => ({ x: c.x, y: c.y, n })) }, SEM_OFICINA);
                total = r.receitas; feitas = r.feitas;
            } catch (e) {
                if (!semFuncao(e)) throw e;
                for (const { c, n } of plano) {
                    try { r = await rpc('fazenda_estoque', { p_token: token, p_x: c.x, p_y: c.y, p_receitas: n }, SEM_OFICINA); total += r.receitas; feitas++; }
                    catch (e2) { if (e2.code === 'rede' || e2.code === 'lento') throw e2; }   // (uma que não coube não para as outras)
                }
            }
            if (r) aplicarEstado(r.estado);
            som.tocar('construir');
            toast(`Encheu ${feitas} oficina(s) com ${total} receita(s).`);
            if (painelAtual === 'oficinas') abrirPainel('oficinas', true);
        });
    }
    setInterval(() => { if (painelAtual === 'oficinas' && !document.hidden) abrirPainel('oficinas', true); }, 1500);

    /* ---------- fase 97: a praia com vendedores ----------
       As barracas vendem do celeiro para os banhistas (igual a fazenda_praia_regras): por hora, 6 + o conforto
       da areia (guarda-sol 2, cadeira, castelo e coqueiro da praia 1, até 20); o caixa junta até 8 h. */
    const PRAIA_REGRAS = {
        vendedores: { barraca_coco: { item: 'coco', preco: 140 }, barraca_milho: { item: 'milho', preco: 50 } },
        conforto: { guarda_sol: 2, cadeira_praia: 1, castelo_areia: 1, coqueiro_praia: 1 }, base: 6, confortoMax: 20, horasMax: 8
    };
    const confortoPraia = () => Math.min(PRAIA_REGRAS.confortoMax, (S.construcoes || []).reduce((a, c) => a + (PRAIA_REGRAS.conforto[c.tipo] || 0), 0));
    const livreCeleiro = (item) => Math.max(0, naCeleiro(item) - reservaDe(item));
    function caixaPraia(c) {
        const v = PRAIA_REGRAS.vendedores[c.tipo];
        if (!v) return null;
        const porHora = PRAIA_REGRAS.base + confortoPraia();
        const horas = Math.min(PRAIA_REGRAS.horasMax, Math.max(0, (agora() - Date.parse(c.colhido_em || new Date(agora()).toISOString())) / 3600e3));
        const tem = livreCeleiro(v.item), n = Math.min(Math.floor(horas * porHora), tem);
        return { v, porHora, horas, tem, n, moedas: n * v.preco, k: culturas[v.item] || { id: v.item, nome: v.item } };
    }
    function recolherPraia(c) {
        const cx = caixaPraia(c), it = tipoItem(c.tipo) || { nome: 'Barraca' };
        if (!cx.tem) return mostrarStatus(`${A.htmlItem(c.tipo, 22)} <b>${esc(it.nome)}</b>: sem ${esc(cx.k.nome.toLowerCase())} no celeiro para vender. ${cx.v.item === 'coco' ? 'O coco vem do coqueiro do pomar.' : 'Plante milho nos canteiros.'}`);
        if (!cx.n) return mostrarStatus(`${A.htmlItem(c.tipo, 22)} <b>${esc(it.nome)}</b>: os banhistas estão comprando (${cx.porHora} por hora). Volte daqui a pouco para recolher.`);
        c.colhido_em = new Date(agora()).toISOString();   // o balão some na hora
        som.tocar('moeda');
        enfileirar([], async () => {
            const r = await rpc('fazenda_praia_caixa', { p_token: token, p_x: c.x, p_y: c.y });
            flutuarTile(c.x, c.y, `+${numero(r.ganhou)} ${ico('moeda', 16)}`);
            aplicarEstado(r.estado);
            mostrarStatus(`${A.htmlItem(c.tipo, 22)} Vendeu ${r.vendeu} ${itemDe(cx.k, 16)} para os banhistas por ${moeda(numero(r.ganhou))}!`);
        });
    }

    function coletarItem(x, y) {
        const c = (S.construcoes || []).find((k) => k.x === x && k.y === y);
        if (c && c.sobrecarga_em) { consertoAlvo = { x, y }; return abrirPainel('conserto'); }   // fase 77
        if (c && (tipoItem(c.tipo) || {}).efeito === 'biomassa') return alternarGerador(c);
        const o = c && infoOficina(c);
        if (o) return acaoOficina(c, o);
        if (c && c.tipo === 'bau' && !visita) { bauAberto = { x, y }; return abrirPainel('bau'); }
        if (c && PRAIA_REGRAS.vendedores[c.tipo] && !visita) return recolherPraia(c);   // fase 97
        const p = c && infoProducao(c);
        if (!p) return;
        if (p.falta > 0) {
            mostrarStatus(`${A.htmlItem(c.tipo, 22)} ${esc(p.it.nome)}: as próximas ${esc(p.produto.nome.toLowerCase())}s ficam prontas em ${fmtTempo(p.falta)}.`);
            if (!visita && lojaD()) { produtorAberto = { x, y }; abrirPainel('produtorAgora'); }   // fase 126: colher já com diamante
            return;
        }
        c.colhido_em = new Date(agora()).toISOString();   // some o balão na hora
        som.tocar('colher');
        enfileirar([], async () => {
            const r = await rpc('fazenda_coletar', { p_token: token, p_x: x, p_y: y }, SEM_OFICINA);
            flutuarTile(x, y, `+${r.qtd} ${itemDe(p.produto, 20)}`);
            aplicarEstado(r.estado);
            descreverConstrucao(x, y);   // agora mostra quando fica pronta de novo
        });   // erro (ex.: ainda não está pronta) vai para tratarErro, que recarrega
    }

    // fase 126: colher já no pomar (e no que mais produz sozinho), com diamante
    let produtorAberto = null;
    const precoAgoraMs = (ms) => (horasAgora() ? Math.max(1, Math.ceil(ms / (horasAgora() * 3600000))) : 1);
    function colherProdutorJa() {
        const alvo = produtorAberto, c = alvo && (S.construcoes || []).find((k) => k.x === alvo.x && k.y === alvo.y);
        const p = c && infoProducao(c);
        fecharPainel();
        if (!p) return;
        const preco = p.falta > 0 ? precoAgoraMs(p.falta) : 0;
        if ((S.jogador.diamantes || 0) < preco) return toast(ERROS.diamantes_insuficientes, 'erro');
        c.colhido_em = new Date(agora()).toISOString();
        som.tocar('colher');
        enfileirar([], async () => {
            const r = await rpc('fazenda_coletar', { p_token: token, p_x: c.x, p_y: c.y, p_agora: true }, SEM_OFICINA);
            flutuarTile(c.x, c.y, `+${r.qtd} ${itemDe(p.produto, 20)}${r.diamantes ? ` −${r.diamantes} ${ico('diamante', 14)}` : ''}`);
            aplicarEstado(r.estado);
            descreverConstrucao(c.x, c.y);
        });
    }
    // fase 126: coletar já dos bichos que estão produzindo, com diamante
    let bichoAberto = null;
    const bichosProduzindo = () => (S.animais || []).map((a) => ({ a, i: infoAnimal(a) })).filter((x) => x.i.estado === 'produzindo' && x.i.resta);

    // o alcance de um item colocado aparece marcado no chão por uns segundos
    function mostrarAlcanceDe(x, y) {
        const c = ((visita ? visita.construcoes : S.construcoes) || []).find((k) => k.x === x && k.y === y);
        const it = c && tipoItem(c.tipo);
        cena.mostrarAlcance(it && it.raio > 0 ? { x: c.x, y: c.y, raio: it.raio } : null);
    }
    const dicaItem = (it) => (it.raio > 0 ? ' O alcance aparece marcado no chão.' : '') + (visita ? '' : ' Segure 3 s para mudar de lugar.');

    // segurar 3 s num item ou canteiro (fora do modo construir): já pega para levar a outro lugar
    function segurarParaMover(alvo) {
        if (!S || visita || painelAtual || constr.ativo) return;
        let pego = null;
        if (typeof alvo === 'number') {
            const c = S.canteiros.find((k) => k.posicao === alvo);
            if (c) pego = { x: c.x, y: c.y, tipo: 'canteiro', w: 1, h: 1 };
        } else if (alvo && alvo.construcao) {
            const c = construcaoEm(alvo.construcao.x, alvo.construcao.y);
            if (c) pego = { x: c.x, y: c.y, tipo: c.tipo, ...tamanhoItem(c.tipo) };
        }
        if (!pego) return;
        if (navigator.vibrate) navigator.vibrate(30);
        abrirConstrucao();
        constr.modo = 'mover';
        constr.rapido = true;   // depois de soltar no lugar novo, o modo construir fecha sozinho
        constr.movendo = pego;
        desenharPaleta();
        atualizarModo();
        som.tocar('construir');
        mostrarStatus(`${A.htmlItem(pego.tipo, 22)} Pegou! Agora toque no lugar novo (ou no mesmo lugar para desistir).`);
    }

    function descreverConstrucao(x, y) {
        const c = ((visita ? visita.construcoes : S.construcoes) || []).find((k) => k.x === x && k.y === y);
        const it = c && tipoItem(c.tipo);
        if (!it) return;
        if (!visita && (c.tipo === 'casa_vermelha' || c.tipo === 'casa_azul') && descreverCasa(c.x + ',' + c.y)) return;   // fase 66
        const o = !visita && infoOficina(c);
        if (o) {
            const partes = [];
            if (o.prontos) partes.push(`${o.prontos} ${itemDe(o.produto, 16)} pronto(s)`);
            partes.push(o.estado === 'trabalhando' ? `fazendo ${nomeItem(o.it.produz)} (pronto em ${fmtTempo(o.falta)})` : 'parada');
            partes.push(`estoque: ${o.estoque} receita(s)`);
            return mostrarStatus(`${A.htmlItem(c.tipo, 22)} <b>${esc(it.nome)}</b>: ${partes.join(' · ')}. Toque para abrir.`);
        }
        if (!visita) {
            const p = infoProducao(c);
            if (p) {
                return mostrarStatus(p.falta <= 0
                    ? `${A.htmlItem(c.tipo, 22)} ${esc(it.nome)}: ${esc(p.produto.nome.toLowerCase())}s prontas! Toque para colher.`
                    : `${A.htmlItem(c.tipo, 22)} ${esc(it.nome)}: próximas ${esc(p.produto.nome.toLowerCase())}s em ${fmtTempo(p.falta)}.`);
            }
        }
        if (!visita && PRAIA_REGRAS.vendedores[c.tipo]) {   // fase 97
            const cx = caixaPraia(c);
            return mostrarStatus(`${A.htmlItem(c.tipo, 22)} <b>${esc(it.nome)}</b>: vende ${itemDe(cx.k, 16)} a ${moeda(cx.v.preco)} para os banhistas, ${cx.porHora} por hora (conforto da praia ${confortoPraia()}). ${cx.n ? `No caixa: <b>${cx.n} vendidos, ${moeda(numero(cx.moedas))}</b>. Toque para recolher.` : cx.tem ? 'Ainda juntando.' : `Sem ${esc(cx.k.nome.toLowerCase())} no celeiro.`}`);
        }
        if (!visita && c.tipo === 'alarme' && temEletrico() && cargaAgora() < 1) {   // fase 83
            return mostrarStatus(`${A.htmlItem(c.tipo, 22)} <b>${esc(it.nome)}: desligado por falta de energia.</b> A bateria zerou (o alarme gasta 5 ⚡/h e as luzes, de noite, 1 cada): os vizinhos podem pegar dos canteiros em volta. Gere mais energia para ele voltar.`);
        }
        if (!visita && it.categoria === 'energia') {
            if (c.sobrecarga_em) return mostrarStatus(`${A.htmlItem(c.tipo, 22)} <b>${esc(it.nome)}</b>: <b>em sobrecarga</b> desde ${hora(c.sobrecarga_em)}, não está gerando. Toque para consertar.`);   // fase 77
            const extra = it.efeito === 'biomassa' ? (c.iniciado_em ? ' <b>Ligado.</b> Toque para desligar.' : ' <b>Desligado.</b> Toque para ligar.')
                : it.efeito === 'bateria' ? ` Agora: ${Math.floor(cargaAgora())} de ${S.energia.capacidade} ⚡.` : '';
            return mostrarStatus(`${A.htmlItem(c.tipo, 22)} <b>${esc(it.nome)}</b>: ${esc(it.descricao)}${extra}${dicaItem(it)}`);
        }
        mostrarStatus(`${A.htmlItem(c.tipo, 22)} <b>${esc(it.nome)}</b>${it.descricao ? ': ' + esc(it.descricao) : ''}${dicaItem(it)}`);
    }

    const cena = A.criarCena(el.canvas, {
        aoCanteiro: (p) => clicarCanteiro(p),
        aoAnimal: (id) => clicarAnimal(id),
        aoTile: (x, y) => tocarTile(x, y),
        aoCeleiro: () => { if (S && !painelAtual) abrirPainel('celeiro'); },
        aoCasa: () => { if (S && !painelAtual && !visita) descreverCasa('casa'); },   // fase 66: quem dorme na casa da fazenda
        aoVenda: () => { if (S && !painelAtual && !visita) { abaLoja = 'terrenos'; abrirPainel('loja'); } },
        aoRadio: () => { if (!painelAtual) abrirPainel('radio'); },   // fase 107: o rádio da feira
        aoFeira: () => {   // fase 51: a pracinha da feira, na mata
            if (!S || painelAtual) return;
            abaFeira = !visita && S.feira && S.feira.meus.length ? 'meus' : 'comprar';
            abrirPainel('feira');
        },
        aoLago: () => { if (S && !painelAtual && !visita) pescar(); },
        aoVisitante: () => { if (S && !painelAtual && visitaAgora()) abrirPainel('visitante'); },
        aoPier: () => { if (S && !painelAtual && !visita) abrirPainel('pier'); },   // fase 61
        aoBarco: () => { if (S && !painelAtual && !visita) { if (naIlha()) voltarDaIlha(); else abrirMar(); } },   // fase 62: o barco atracado leva para o alto-mar (fase 106: na ilha, de volta para a fazenda)
        aoIlhaX: () => { if (S && !painelAtual && !visita) cavarBauIlha(); },   // fase 106: o X do baú enterrado
        aoIlhaPista: (n) => { if (S && !painelAtual && !visita) cavarPista(n); },   // fase 118: as pistas do mapa do tesouro
        aoCaverna: (aberta) => {   // fase 118: a caverna da Caveira Dourada
            if (!S || painelAtual || visita) return;
            if (!aberta || !ilhaDe().caverna) { som.tocar('clique'); mostrarStatus(`${spr(1223, 20)} A caverna está fechada com pedras e correntes. Ela abre com a 15ª obra: a bandeira no alto do morro.`); return; }
            abrirPainel('caverna');
        },
        aoCachorro: () => {   // fase 111: o cachorro da ilha
            if (!S || painelAtual || visita || !S.jogador.cachorro) return;
            som.tocar('clique');
            mostrarStatus(`${caoIco(S.jogador.cachorro.raca, 22)} <b>${esc(S.jogador.cachorro.nome)}</b> abana o rabo! Au, au!`);
            abrirPainel('cachorro');
        },
        aoIlhaObra: () => { if (S && !painelAtual && !visita) abrirPainel('ilha'); },
        aoCanhoes: () => {   // fase 130: o presente do dia dos canhões de festa
            if (!S || painelAtual || visita) return;
            som.tocar('festa');
            if (cena.confeteCanhoes) cena.confeteCanhoes();
            enfileirar([], async () => {
                const r = await rpc('fazenda_ilha_canhoes', { p_token: token });
                aplicarEstado(r.estado);
                toast(`${ico('brilho', 18)} Os canhões de festa soltaram confete e um presente: ${r.diamantes ? `<b>${r.diamantes}</b> ${ico('diamante', 14)}` : moeda(numero(r.moedas))}! Amanhã tem mais.`, 'festa');
            });
        },
        aoCapitao: () => { if (S && !painelAtual && !visita) { som.tocar('clique'); abrirPainel('capitao'); } },   // fase 117
        aoConstrucao: (x, y) => {
            if (!S || painelAtual) return;
            descreverConstrucao(x, y);
            mostrarAlcanceDe(x, y);
            if (!visita) coletarItem(x, y);
        },
        aoSegurar: (alvo) => segurarParaMover(alvo),
        aoPassar: (alvo, venda) => {
            if (!S || alvo == null) return;
            if (alvo === 'celeiro') mostrarStatus(`${spr(11, 22)} Celeiro: toque para ver e vender a colheita.`);
            else if (alvo === 'radio') mostrarStatus(`${ico('radio', 20)} <b>Rádio</b>: ${som.tocando ? `tocando ${esc(som.faixa.nome)}. ` : ''}Toque para trocar a música ou mexer no volume.`);
            else if (alvo === 'feira') mostrarStatus(visita ? `${A.htmlItem('barraca', 22)} <b>Feira</b>: toque para comprar dos outros jogadores.`
                : `${A.htmlItem('barraca', 22)} <b>Feira</b>: ${barracas()} barraca${barracas() > 1 ? 's' : ''}, até ${limiteFeira()} anúncios. Toque para comprar e vender com outros jogadores.`);
            else if (alvo === 'venda') descreverVenda(venda);
            else if (alvo === 'lago') descreverLago();
            else if (alvo === 'visitante') descreverVisitante();
            else if (typeof alvo === 'object' && alvo.construcao) descreverConstrucao(alvo.construcao.x, alvo.construcao.y);
            else if (typeof alvo === 'object' && 'tx' in alvo) descreverTile(alvo.tx, alvo.ty);
            else if (typeof alvo === 'object') descreverAnimal(alvo.animal);
            else descrever(alvo);
        }
    });
    cena.definirVisual(visualCanteiro);
    cena.definirAnimais(visualAnimais);
    cena.definirRelogio(agora);   // a noite do jogo segue o relógio do servidor
    cena.definirViagens(visualViagens);   // os itens andando pela rede de canos
    cena.definirAjudantes(visualAjudantes);
    cena.definirConstrucoes(visualConstrucoes);
    cena.definirCanteiros(() => ((visita || S) ? (visita || S).canteiros : DEMO_CANTEIROS));

    function descreverVenda(n) {
        const z = proximasZonas().find((k) => k.n === n) || proximasZonas()[0];
        if (!z) return;
        mostrarStatus(S.jogador.nivel < z.nivel
            ? `${ico('cadeado', 12)} ${esc(z.nome)}: terreno à venda a partir do nível ${z.nivel}.`
            : `${ico('moeda', 14)} ${esc(z.nome)} à venda por ${moeda(z.custo)}: ${z.w}×${z.h} quadrados e +${z.canteiros || 6} canteiros${z.lago ? ', e um lago com o Bira pescando para você' : ''}. Toque para ver.`);
    }

    /* ---------- Modo construir (abre e fecha pelo botão) ---------- */
    const constr = { ativo: false, modo: 'colocar', tipo: null, movendo: null, aba: 'plantacao' };
    // fase 95: o depósito do Construir ({ tipo: quantos }). O Guardar leva o item inteiro para cá; colocar
    // um item que tem aqui usa o guardado, de graça. O jogo pede ao abrir o Construir.
    let deposito = {};
    // fase 95: a troca de nome no perfil (por diamantes)
    const APELIDO_PRECO = 30;
    let trocandoNome = false;
    function trocarNome(botao) {
        const novo = (($('novoApelido') || {}).value || '').trim().replace(/\s+/g, ' ');
        if (novo.length < 2 || novo.length > 20) return toast(ERROS.apelido_invalido, 'erro');
        if (novo === S.jogador.apelido) return toast(ERROS.apelido_igual, 'erro');
        if ((S.jogador.diamantes || 0) < APELIDO_PRECO) return toast(ERROS.diamantes_insuficientes, 'erro');
        botao.disabled = true;
        enfileirar([], async () => {
            try {
                const r = await rpc('fazenda_trocar_apelido', { p_token: token, p_apelido: novo });
                S.jogador.apelido = r.apelido;
                S.jogador.diamantes = r.diamantes;
                trocandoNome = false;
                desenharHud();
                som.tocar('festa');
                toast(`Agora você é <b>${esc(r.apelido)}</b>!`);
                if (painelAtual === 'conta') abrirPainel('conta', true);
            } catch (e) {
                toast(e.message, 'erro');
                botao.disabled = false;
            }
        });
    }
    const noDeposito = (id) => deposito[id] || 0;
    const totalDeposito = () => Object.values(deposito).reduce((a, n) => a + n, 0);
    function carregarDeposito() {
        rpc('fazenda_deposito', { p_token: token }).then((r) => { deposito = (r && r.deposito) || {}; if (constr.ativo) desenharPaleta(); }).catch(() => { /* sem a fase 95: depósito vazio */ });
    }
    // a cena desenha o alcance da máquina escolhida (irrigador, alarme...)
    const atualizarModo = () => cena.definirModoConstrucao({ ...constr, raio: (tipoItem(constr.tipo) || {}).raio || 0 });
    const NOME_AREA = (x, y) => {
        const dentro = (r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
        const [cel, casa, gal, pasto] = A.MAPA.reservas;
        if (!A.noTerreno(x, y)) return 'a mata (compre o terreno na loja)';
        if (dentro(cel)) return 'o celeiro';
        if (dentro(casa)) return 'a casa';
        if (dentro(gal)) return 'o galinheiro';
        if (dentro(pasto)) return 'o pasto';
        if (dentro(A.MAPA.lago)) return 'o lago';
        return 'fora do terreno';
    };
    const canteiroEm = (x, y) => (S.canteiros || []).find((c) => c.x === x && c.y === y);
    const tamanhoItem = (tipo) => {
        const it = tipoItem(tipo);
        return { w: (it && it.largura) || 1, h: (it && it.altura) || 1 };
    };
    // construção que ocupa o quadrado (x, y) — casas ocupam 3x3 a partir do canto
    const construcaoEm = (x, y) => (S.construcoes || []).find((c) => {
        const t = tamanhoItem(c.tipo);
        return x >= c.x && y >= c.y && x < c.x + t.w && y < c.y + t.h;
    });
    function cabeAqui(x, y, w, h, ignorar) {
        for (let dy = 0; dy < h; dy++) {
            for (let dx = 0; dx < w; dx++) {
                if (!A.livre(x + dx, y + dy)) return false;
                const o = construcaoEm(x + dx, y + dy) || canteiroEm(x + dx, y + dy);
                if (o && o !== ignorar) return false;
            }
        }
        return true;
    }
    // quantos dá para ter: limite fixo, ou por terreno (amoreira: 4 na fazenda inicial + 4 por terreno comprado)
    // (fase 47: no pomar, cada fruta tem 1 pé e +1 a cada 2 terrenos, até 4; igual a fazenda_construir)
    const turnoH = () => Math.max(8, melhoriaValor('turno') || 0);   // fase 82: 12 h com o turno de diamante
    const melhoriaNivel = (id) => (S && S.melhorias && S.melhorias[id]) || 0;
    const melhoriaValor = (id) => { const m = ((S && S.melhorias_tipos) || []).find((k) => k.id === id); const n = melhoriaNivel(id); return m && n ? m.niveis[n - 1].valor : 0; };
    // fase 57: painel solar e turbina sobem com o nível, um de cada vez (igual a fazenda_limite_maquina);
    // o limite de agora já vem do servidor em S.itens, isto serve para dizer quando sobe de novo
    // (fase 78: do 17 ao 29 sobem +1 por nível; o gerador a biomassa e a usina hidrelétrica também sobem)
    const limiteMaquina = (id, base, n) => base + (id === 'painel_solar' ? Math.max(0, Math.min(n, 29) - 16) + Math.max(0, Math.floor((n - 29) / 2))
        : id === 'turbina' ? Math.max(0, Math.min(n, 29) - 17) + Math.max(0, Math.floor((n - 29) / 2))
        : id === 'gerador_bio' ? (n >= 21) + (n >= 24) + 2 * (n >= 28)
        : id === 'hidreletrica' ? (n >= 23) + (n >= 27)
        : id === 'reator' ? +(n >= 40)
        : id === 'fabrica_auto' ? +(n >= 46) : 0);   // fase 125: a 2ª fábrica automática, para a ilha
    const proximoNivelMaquina = (it) => {
        if (!['painel_solar', 'turbina', 'gerador_bio', 'hidreletrica', 'reator'].includes(it.id)) return null;
        const base = (it.limite || 0) - limiteMaquina(it.id, 0, S.jogador.nivel);
        for (let n = S.jogador.nivel + 1; n <= NIVEL_MAX; n++) if (limiteMaquina(it.id, base, n) > it.limite) return n;
        return null;
    };
    const terrenosComprados = () => ((S && S.jogador.zonas) || 0) + ((S && S.jogador.direita) || 0);   // fase 78: os da direita contam igual
    const maxItem = (it) => it.limite || (it.por_terreno ? it.por_terreno * (1 + (it.categoria === 'pomar' ? Math.floor(terrenosComprados() / 2) : terrenosComprados()))
        + (it.categoria === 'pomar' ? melhoriaValor('pes') : 0) : null);   // fase 57: + os pés da melhoria
    // quantos já tem (itens do mesmo grupo dividem o limite; desde a fase 43 cada árvore frutífera conta só ela)
    const quantosTem = (it) => (S.construcoes || []).filter((c) => c.tipo === it.id || (it.grupo && (tipoItem(c.tipo) || {}).grupo === it.grupo)).length;
    // fase 45: quem já tinha o bicho antes do cercado obrigatório ganha o primeiro cercado dele
    const cercadoGratis = (it) => !!it && (it.id || '').startsWith('cercado_') && ((S && S.jogador.cercado_gratis) || []).includes(it.id.slice(8));
    const custoItem = (it) => (cercadoGratis(it) ? 0 : it.custo);
    const descricaoItem = (it) => (it.id === 'canteiro'
        ? `Lugar de plantar. Você tem ${S.canteiros.length} de ${S.jogador.max_canteiros}.`
        : it.descricao || '');

    function descreverTile(x, y) {
        if (!A.livre(x, y)) return mostrarStatus(`${ico('cadeado', 12)} Aqui fica ${NOME_AREA(x, y)}: não dá para construir.`);
        const ct = canteiroEm(x, y);
        if (ct) {
            if (constr.modo === 'guardar' || constr.modo === 'vender') {
                return mostrarStatus(ct.estado === 'plantado' ? 'Tem planta nesse canteiro: colha ou limpe antes de tirar.' : `${A.htmlItem('canteiro', 22)} Toque para tirar o canteiro (ele volta para o seu limite).`);
            }
            return mostrarStatus(`${A.htmlItem('canteiro', 22)} Canteiro. ${constr.modo === 'mover' ? 'Toque para escolher e depois no lugar novo (a planta vai junto).' : 'Use Mover para mudar de lugar.'}`);
        }
        const c = construcaoEm(x, y);
        const it = c && tipoItem(c.tipo);
        if (constr.modo === 'guardar') {   // fase 95
            return mostrarStatus(it ? `${A.htmlItem(c.tipo, 22)} Toque para guardar ${esc(it.nome.toLowerCase())} no depósito (sai inteiro; depois é só colocar de novo, de graça).` : 'Nada para guardar aqui.');
        }
        if (constr.modo === 'vender') {
            return mostrarStatus(it ? `${A.htmlItem(c.tipo, 22)} Toque para vender ${esc(it.nome.toLowerCase())} (volta ${moeda(Math.floor((c.pago != null ? c.pago : it.custo) / 2))}, metade do que pagou).` : 'Nada para vender aqui.');
        }
        if (constr.modo === 'mover') {
            if (constr.movendo) return mostrarStatus(c ? 'Esse lugar está ocupado.' : 'Toque para levar o item para cá.');
            return mostrarStatus(it ? `${A.htmlItem(c.tipo, 22)} Toque para escolher ${esc(it.nome.toLowerCase())} e depois o novo lugar.` : 'Toque num item para mover.');
        }
        const sel = tipoItem(constr.tipo);
        if (c) return mostrarStatus(`${A.htmlItem(c.tipo, 22)} ${esc(it ? it.nome : c.tipo)}. ${it && it.descricao ? esc(it.descricao) + ' ' : ''}Toque nele para mudar de lugar, ou use Vender.`);
        if (sel && sel.id === 'canteiro') return mostrarStatus(`${A.htmlItem('canteiro', 22)} Toque para colocar um canteiro (sobram ${canteirosLivres()}).`);
        mostrarStatus(sel ? `${A.htmlItem(sel.id, 22)} Toque para colocar ${esc(sel.nome.toLowerCase())} (${noDeposito(sel.id) ? `${ico('caixa', 14)} do depósito, de graça: tem ${noDeposito(sel.id)}` : cercadoGratis(sel) ? 'de graça' : moeda(sel.custo)}).` : 'Escolha um item na barra de baixo.');
    }

    function abrirConstrucao() {
        if (!S || visita) return;
        constr.ativo = true;
        constr.modo = 'colocar';
        constr.movendo = null;
        constr.rapido = false;
        constr.voltar = null;
        document.body.classList.add('construindo');
        el.barraConstr.hidden = false;
        el.barra.hidden = true;
        desenharPaleta();
        atualizarModo();
        carregarDeposito();   // fase 95
        mostrarStatus('Modo construir: escolha um item e toque nos quadrados livres. Arraste para ver o terreno.');
        ajustarMargens(true);
    }

    function fecharConstrucao(msg) {
        novos.limpar();
        constr.ativo = false;
        constr.movendo = null;
        constr.rapido = false;
        constr.voltar = null;
        document.body.classList.remove('construindo');
        el.barraConstr.hidden = true;
        el.barra.hidden = false;
        atualizarModo();
        mostrarStatus(typeof msg === 'string' ? msg : 'Fazenda salva do seu jeito!');
        ajustarMargens(true);
    }

    function desenharPaleta() {
        if (!S || !S.itens) return;
        const nDep = totalDeposito();
        if (constr.aba === 'guardados' && !nDep) constr.aba = 'plantacao';
        const abas = [...(nDep ? [['guardados', `${ico('caixa', 14)} Guardados (${nDep})`]] : []), ['plantacao', 'Plantação'], ['pomar', 'Pomar'], ['bichos', 'Bichos'], ['oficina', 'Oficinas'], ['maquina', 'Máquinas'], ['energia', 'Energia'], ['caminho', 'Cercas e caminhos'], ['natureza', 'Natureza'], ['objeto', 'Objetos'], ['construcao', 'Casas'], ['praia', 'Praia']];
        el.constrAbas.innerHTML = abas.map(([id, txt]) =>
            `<button type="button" data-constr-aba="${id}" class="${constr.aba === id ? 'ativa' : ''}">${txt}${constr.aba === id ? '' : novos.ponto('construir', id)}</button>`).join('');
        // por nível (o que já libera primeiro); no mesmo nível, a ordem do catálogo. A ordem do catálogo
        // segue a fase em que cada item entrou, e deixava oficina liberada no fim da lista
        const lista = constr.aba === 'plantacao' ? [ITEM_CANTEIRO]
            : constr.aba === 'guardados' ? S.itens.filter((i) => noDeposito(i.id) > 0)   // fase 95
            : S.itens.filter((i) => i.categoria === constr.aba).sort((a, b) => a.nivel_min - b.nivel_min || a.ordem - b.ordem);
        el.constrItens.innerHTML = lista.map((i) => {
            const travado = i.nivel_min > S.jogador.nivel;
            const sel = constr.modo === 'colocar' && constr.tipo === i.id;
            const max = maxItem(i), tem = max ? quantosTem(i) : 0;
            const dep = noDeposito(i.id);   // fase 95: quantos estão guardados
            const preco = i.id === 'canteiro' ? `${S.canteiros.length}/${S.jogador.max_canteiros}`
                : max && tem >= max ? (i.por_terreno ? `${tem}/${max}` : 'Já tem') : dep ? 'Guardado' : cercadoGratis(i) ? 'Grátis' : `${ico('moeda', 11)}${i.custo}`;
            const falta = !!(S.jogador.trava && (S.jogador.trava.faltam || []).includes(i.id));   // fase 90: falta para subir
            return `<button type="button" class="paleta-item${sel ? ' selecionado' : ''}${travado ? ' travado' : ''}${falta ? ' falta-nivel' : ''}" data-item="${esc(i.id)}" title="${esc(i.nome)}${falta ? ' (falta para passar de nível)' : contaNivel(i) ? ' (conta para passar de nível)' : ''}${i.descricao ? ': ' + esc(i.descricao) : ''}">
                ${travado ? ico('cadeado', 18) : A.htmlItem(i.id, 32)}
                ${dep ? `<b class="paleta-dep" title="${dep} no depósito">${ico('caixa', 10)}${dep}</b>` : ''}
                ${ABAS_CONSTR.includes(i.categoria) ? novos.selo('i:' + i.id, !travado) : ''}
                <small>${travado ? `Nv ${i.nivel_min}` : preco}</small>
            </button>`;
        }).join('');
        novos.contadores();
        el.constrFerramentas.querySelectorAll('[data-ferramenta]').forEach((b) => b.classList.toggle('ativa', b.dataset.ferramenta === constr.modo));
    }

    function flutuarTile(x, y, html) {
        const pos = cena.telaDoTile(x, y);
        const f = document.createElement('div');
        f.className = 'flut';
        f.innerHTML = html;
        f.style.left = `${pos.x}px`;
        f.style.top = `${pos.y}px`;
        el.flut.appendChild(f);
        setTimeout(() => f.remove(), 1300);
    }

    function tocarTile(x, y) {
        if (!constr.ativo || !S) return;
        descreverTile(x, y);
        if (!A.livre(x, y)) return toast(`Aqui fica ${NOME_AREA(x, y)}.`, 'erro');
        const ocupado = construcaoEm(x, y);
        const cant = canteiroEm(x, y);

        // fase 73c: com um item escolhido para colocar, tocar numa oficina, casa, máquina ou enfeite que já
        // está lá pega ele para mudar de lugar (quem tocava na oficina para mover ouvia "não cabe aqui").
        // Caminhos e cercas ficam de fora (pintando caminho, tocar num que já existe não pega nada).
        const itOcupado = ocupado && tipoItem(ocupado.tipo);
        if (constr.modo === 'colocar' && ocupado && !(itOcupado && itOcupado.categoria === 'caminho')) {
            constr.voltar = constr.tipo;   // depois de soltar, volta a colocar o que estava escolhido
            constr.modo = 'mover';
            constr.movendo = { x: ocupado.x, y: ocupado.y, tipo: ocupado.tipo, ...tamanhoItem(ocupado.tipo) };
            atualizarModo();
            som.tocar('construir');
            return mostrarStatus(`${A.htmlItem(ocupado.tipo, 22)} Pegou ${esc(itOcupado ? itOcupado.nome.toLowerCase() : 'o item')}! Agora toque no lugar novo (ou nele mesmo para desistir).`);
        }

        if (constr.modo === 'colocar' && constr.tipo === 'canteiro') {
            if (ocupado || cant) return toast(ERROS.lugar_ocupado, 'erro');
            if (!canteirosLivres()) return toast(ERROS.limite_canteiros, 'erro');
            // aparece na hora (com um número provisório); o servidor confirma em seguida
            const novo = (s) => { if (!s.canteiros.some((c) => c.x === x && c.y === y)) s.canteiros.push({ posicao: 1000 + s.canteiros.length, x, y, estado: 'vazio' }); };
            novo(S);
            desenharHud();
            som.tocar('construir');
            enfileirarOtimista(novo, () => rpc('fazenda_construir', { p_token: token, p_tipo: 'canteiro', p_x: x, p_y: y }))
                .then(() => { desenharPaleta(); if (!S.canteiros.some((c) => c.x === x && c.y === y)) recarregar(); });
            return;
        }

        if (constr.modo === 'colocar') {
            const it = tipoItem(constr.tipo);
            if (!it) return toast('Escolha um item na barra de baixo.', undefined, 'leve');
            const max = maxItem(it), tem = quantosTem(it);
            const proxMaq = max && tem >= max ? proximoNivelMaquina(it) : null;
            if (max && tem >= max) return toast(it.por_terreno ? `Já tem ${tem} de ${max} ${esc(it.nome.toLowerCase())}s: compre mais terrenos (Loja → Terrenos) para plantar mais: cada fruta tem 1 pé, +1 a cada 2 terrenos (até 4), e mais na Loja → Melhorias. As outras frutas têm o limite delas.`
                : proxMaq ? `Já tem ${tem} de ${max} (${esc(it.nome.toLowerCase())}). No nível ${proxMaq} libera mais um.` : ERROS.limite_maquina, 'erro');            const tam = tamanhoItem(it.id);
            if (!cabeAqui(x, y, tam.w, tam.h)) {
                return toast(tam.w > 1 ? `Não cabe aqui: ${esc(it.nome.toLowerCase())} precisa de ${tam.w}×${tam.h} quadrados livres.` : ERROS.lugar_ocupado, 'erro');
            }
            if (it.nivel_min > S.jogador.nivel) return toast(`${esc(it.nome)} libera no nível ${it.nivel_min}.`);
            if (it.so_ilha && y < A.Y_ILHA) return toast(ERROS.so_na_ilha, 'erro');   // fase 108
            const doDep = noDeposito(it.id) > 0;   // fase 95: sai do depósito, de graça
            const custo = doDep ? 0 : custoItem(it);
            if (S.jogador.moedas < custo) return toast(ERROS.moedas_insuficientes, 'erro');
            // aparece na hora; o servidor confirma em seguida
            const gratis = !doDep && cercadoGratis(it);
            if (doDep) { deposito[it.id] -= 1; if (!deposito[it.id]) delete deposito[it.id]; desenharPaleta(); }
            const colocar = (s) => {
                if (s.construcoes.some((c) => c.x === x && c.y === y)) return;
                s.construcoes.push({ x, y, tipo: it.id });
                s.jogador.moedas -= custo;
                if (gratis) s.jogador.cercado_gratis = (s.jogador.cercado_gratis || []).filter((b) => b !== it.id.slice(8));
            };
            colocar(S);
            desenharHud();
            som.tocar('construir');
            flutuarTile(x, y, doDep ? `${ico('caixa', 14)} Do depósito` : custo ? `−${custo} ${ico('moeda', 16)}` : 'De graça!');
            enfileirarOtimista(colocar, () => rpc('fazenda_construir', { p_token: token, p_tipo: it.id, p_x: x, p_y: y }))
                .then((r) => {
                    if (r && r.deposito) { deposito = r.deposito; desenharPaleta(); }
                    if (!S.construcoes.some((c) => c.x === x && c.y === y)) recarregar();
                }).catch(() => { if (doDep) carregarDeposito(); });
        } else if (constr.modo === 'mover') {
            if (!constr.movendo) {
                if (cant) {
                    constr.movendo = { x, y, tipo: 'canteiro', w: 1, h: 1 };
                    atualizarModo();
                    return mostrarStatus('Agora toque no lugar novo do canteiro.');
                }
                if (!ocupado) return toast('Toque num item ou canteiro para mover.');
                constr.movendo = { x: ocupado.x, y: ocupado.y, tipo: ocupado.tipo, ...tamanhoItem(ocupado.tipo) };
                atualizarModo();
                return mostrarStatus('Agora toque no lugar novo.');
            }
            const de = constr.movendo;
            const c = de.tipo === 'canteiro' ? canteiroEm(de.x, de.y) : construcaoEm(de.x, de.y);
            // fase 73c: quem pegou tocando no item com outro escolhido volta a colocar aquele depois
            const voltarColocar = () => { if (constr.voltar) { constr.modo = 'colocar'; constr.tipo = constr.voltar; constr.voltar = null; } };
            if (de.x === x && de.y === y) {
                constr.movendo = null;
                if (constr.rapido) return fecharConstrucao('Ficou no mesmo lugar.');
                voltarColocar();
                return atualizarModo();
            }
            if (!cabeAqui(x, y, de.w, de.h, c)) {
                if (!constr.rapido && !constr.voltar) { constr.movendo = null; atualizarModo(); }   // no rápido (e pego tocando) continua na mão
                return toast(de.w > 1 ? `Não cabe aqui: precisa de ${de.w}×${de.h} quadrados livres. Continua na mão: toque em outro lugar (ou nele mesmo para desistir).` : ERROS.lugar_ocupado, 'erro');
            }
            constr.movendo = null;
            voltarColocar();
            atualizarModo();
            const mover = (s) => {
                const m = (de.tipo === 'canteiro' ? s.canteiros : s.construcoes).find((k) => k.x === de.x && k.y === de.y);
                if (m) { m.x = x; m.y = y; }
            };
            mover(S);
            cacheCanos = {};   // (a posição mudou no lugar: a rede de canos se refaz com ela)
            if (constr.rapido) fecharConstrucao(`${A.htmlItem(de.tipo, 22)} Mudou de lugar!`);
            som.tocar('construir');
            // fase 73b: o servidor só confirma (p_leve), sem mandar a fazenda inteira de volta: refazer
            // tudo a cada movimento travava quem movia várias oficinas seguidas. Se ele recusar, a
            // fazenda volta a ser a do servidor.
            const o = { refazer: (s) => { mover(s); cacheCanos = {}; } };
            otimistas.add(o);
            enfileirar([], async () => {
                try {
                    await rpc('fazenda_mover', { p_token: token, p_x: de.x, p_y: de.y, p_nx: x, p_ny: y, p_leve: true });
                } catch (e) {
                    otimistas.delete(o);
                    try { aplicarEstado(await rpc('fazenda_carregar', { p_token: token, p_cat: versaoCatalogos() })); } catch (e2) { /* a próxima busca acerta */ }
                    throw e;
                }
                otimistas.delete(o);
            });
        } else if ((constr.modo === 'guardar' || constr.modo === 'vender') && cant) {
            if (cant.estado === 'plantado') return toast('Tem planta nesse canteiro: colha (ou limpe) antes de guardar.', 'erro');
            const tirar = (s) => { s.canteiros = s.canteiros.filter((c) => c.x !== x || c.y !== y); };
            tirar(S);
            som.tocar('construir');
            enfileirarOtimista(tirar, () => rpc('fazenda_demolir', { p_token: token, p_x: x, p_y: y }))
                .then(() => desenharPaleta());
        } else if (constr.modo === 'guardar') {   // fase 95: vai inteiro para o depósito
            if (!ocupado) return;
            const ax = ocupado.x, ay = ocupado.y, tipo = ocupado.tipo;
            const tirar = (s) => { s.construcoes = s.construcoes.filter((c) => c.x !== ax || c.y !== ay); };
            tirar(S);
            deposito[tipo] = noDeposito(tipo) + 1;
            desenharPaleta();
            som.tocar('construir');
            flutuarTile(ax, ay, `${ico('caixa', 14)} Guardado`);
            const o = { refazer: tirar };
            otimistas.add(o);
            enfileirar([], async () => {
                try {
                    const r = await rpc('fazenda_guardar', { p_token: token, p_x: ax, p_y: ay });
                    if (r && r.deposito) { deposito = r.deposito; desenharPaleta(); }
                } catch (e) {
                    otimistas.delete(o);
                    carregarDeposito();
                    try { aplicarEstado(await rpc('fazenda_carregar', { p_token: token, p_cat: versaoCatalogos() })); } catch (e2) { /* a próxima busca acerta */ }
                    throw e;
                }
                otimistas.delete(o);
            });
        } else if (constr.modo === 'vender') {   // o "Guardar" de antes: tira e devolve metade do que pagou
            if (!ocupado) return;
            const ax = ocupado.x, ay = ocupado.y;
            const tirar = (s) => { s.construcoes = s.construcoes.filter((c) => c.x !== ax || c.y !== ay); };
            tirar(S);
            enfileirarOtimista(tirar, async () => {
                const r = await rpc('fazenda_demolir', { p_token: token, p_x: ax, p_y: ay });
                flutuarTile(ax, ay, `+${r.devolvido} ${ico('moeda', 16)}`);
                som.tocar('moeda');
                return r;
            });
        }
    }

    const barraDeBaixo = () => (!el.barraConstr.hidden ? el.barraConstr : el.barra.hidden ? null : el.barra);
    const alturaDe = (barra) => (barra ? window.innerHeight - barra.getBoundingClientRect().top : 0);
    function ajustarMargens(manter) {
        const topo = el.hud.hidden ? 24 : el.hud.getBoundingClientRect().bottom + 8;
        // o que fica logo abaixo do topo (mensagens, faixa de visita, tutorial) acompanha a altura dele
        if (!el.hud.hidden) document.documentElement.style.setProperty('--hud-fundo', `${Math.round(el.hud.getBoundingClientRect().bottom)}px`);
        const barra = barraDeBaixo();
        cena.definirMargens(Math.round(topo), Math.round(barra ? alturaDe(barra) + 44 : 24), manter === true);
        posicionarStatus();
    }
    // o balão de mensagem fica sempre logo acima da barra de baixo, seja qual for a altura dela
    function posicionarStatus() {
        const barra = barraDeBaixo();
        document.documentElement.style.setProperty('--status-fundo', `${Math.round(barra ? alturaDe(barra) + 10 : 24)}px`);
    }
    window.addEventListener('resize', ajustarMargens);
    // a barra muda de altura (abas que quebram linha, visita...): só o balão acompanha (a câmera fica)
    if ('ResizeObserver' in window) {
        const ro = new ResizeObserver(posicionarStatus);
        ro.observe(el.barra);
        ro.observe(el.barraConstr);
        let alturaHud = 0;
        new ResizeObserver(() => {
            const h = Math.round(el.hud.getBoundingClientRect().height);
            if (h && h !== alturaHud) { alturaHud = h; ajustarMargens(true); }
        }).observe(el.hud);
    }

    /* ---------- HUD e status ---------- */
    function desenharHud() {
        const j = S.jogador;
        novos.contadores();
        if (el.construirCont) {
            el.construirCont.textContent = canteirosLivres();
            el.construirCont.hidden = !canteirosLivres();
            el.construirCont.title = 'Canteiros para colocar';
        }
        el.apelido.textContent = j.apelido;
        el.nivel.textContent = j.nivel;
        const btnAdmin = document.getElementById('btnAdmin');
        if (btnAdmin) btnAdmin.hidden = !j.admin;
        const btnTeste = document.getElementById('btnTeste');   // fase 120: a conta de teste (ida e volta)
        if (btnTeste) {
            btnTeste.hidden = !(S.conta_teste || S.sou_teste);
            const em = btnTeste.querySelector('em'); if (em) em.textContent = S.sou_teste ? 'Minha conta' : 'Teste';
            btnTeste.setAttribute('aria-label', S.sou_teste ? 'Voltar para a sua conta' : `Entrar na conta de teste (${S.conta_teste || ''})`);
        }
        document.body.classList.toggle('conta-teste', !!S.sou_teste);
        const faixa = j.xp_proximo - j.xp_nivel;
        const prog = (j.xp - j.xp_nivel) / faixa;
        el.xpBar.style.width = `${j.trava ? 100 : Math.min(100, prog * 100)}%`;
        el.xp.textContent = j.trava ? `Falta: ${curtoFaltam(j.trava)}` : `${curto(j.xp, 2)}/${curto(j.xp_proximo, 2)}`;   // fase 90; com letra: 1,31M/1,34M
        // a isca: o que vem no próximo nível fica sempre à vista, e a barra brilha quando falta pouco
        const hudAvatar = document.getElementById('hudAvatar');
        if (hudAvatar) hudAvatar.innerHTML = A.htmlAvatar(j.avatar, 40);
        const premio = j.nivel < NIVEL_MAX ? liberaNoNivel(j.nivel + 1)[0] : null;
        if (el.premio) {
            el.premio.hidden = !premio;
            el.premio.innerHTML = premio ? premio.html : '';
        }
        el.xpBar.parentElement.classList.toggle('quase', j.nivel < NIVEL_MAX && prog >= 0.8);
        // XP em dobro ligado (diamantes): a barra fica dourada e o texto ganha um ×2
        const dobro = j.xp2_ate && Date.parse(j.xp2_ate) > agora();
        el.xpBar.parentElement.classList.toggle('dobro', !!dobro);
        const bonusM = j.bonus_nivel != null && j.bonus_nivel === j.nivel;   // fase 49: metas em dia
        const completa = bonusM && j.nivel >= 20;   // fase 57: fazenda completa: +75% e arar/plantar dão XP (fase 70: na colheita)
        el.xpBar.parentElement.classList.toggle('bonus', bonusM);
        el.xpBar.parentElement.title = [dobro ? `XP em dobro até ${hora(j.xp2_ate)}` : '',
            completa ? 'Fazenda completa: +75% de XP até o próximo nível, e cada colheita sua dá +2 XP (o de arar e plantar)'
                : bonusM ? 'Metas em dia: +50% de XP até o próximo nível' : ''].filter(Boolean).join(' · ') || 'Experiência';
        if (dobro) el.xp.textContent += ' ×2';
        if (bonusM) el.xp.textContent += completa ? ' +75%' : ' +50%';
        const cm = $('hudMetas'), fm = metasDoNivelFaltando();
        if (cm) { cm.textContent = fm; cm.hidden = !fm; }
        const ce = $('hudEvento'), fe = fimEvento() - agora();   // fase 63: faltam menos de 6 horas para o evento fechar
        if (ce) ce.hidden = !(fe > 0 && fe < 6 * 3600e3);
        const hc = $('hudChat');   // fase 67: mensagem nova no chat
        if (hc) { hc.hidden = !chatNaoLido(); atualizarAlertaMenu(); }
        const hcal = $('hudCalendario');   // fase 69: prêmio do dia esperando
        if (hcal) { hcal.hidden = !calendarioPronto(); atualizarAlertaMenu(); }
        if (el.hudPerfil) {
            const prox = j.nivel < NIVEL_MAX ? liberaNoNivel(j.nivel + 1).slice(0, 3).map((x) => x.nome).join(', ') : '';
            el.hudPerfil.title = j.trava ? `Você já tem XP para subir, mas para passar do nível ${j.nivel} falta ter na fazenda: ${nomesFaltam(j.trava).join(', ')}. Toque para abrir o seu perfil.`
                : j.nivel < NIVEL_MAX
                ? `Faltam ${j.xp_proximo - j.xp} XP para o nível ${j.nivel + 1}${prox ? ': ' + prox : ''}. Toque para abrir o seu perfil.`
                : 'Nível máximo! Toque para abrir o seu perfil.';
        }
        desenharContadorHistorico();
        atualizarHudInvasao();   // fase 94
        const hi = $('hudItens');   // fase 96: quantos itens dá para usar
        if (hi) { const n = itensUsaveis().reduce((a, k) => a + naCeleiro(k.id), 0); hi.textContent = n; hi.hidden = !n; }
        const diam = curto(j.diamantes || 0);   // fase 94: 1k, 1M (o número inteiro fica no title)
        if (el.diamantes && el.diamantes.textContent !== diam) { el.diamantes.textContent = diam; el.diamantes.title = `${numero(j.diamantes || 0)} diamantes`; }
        if (el.moedas.dataset.valor !== String(j.moedas)) {
            el.moedas.dataset.valor = String(j.moedas);
            el.moedas.textContent = curto(j.moedas);
            el.moedas.title = `${numero(j.moedas)} moedas`;
            const box = el.moedas.parentElement;
            box.classList.remove('pulo');
            void box.offsetWidth;
            box.classList.add('pulo');
        }
        const totalCeleiro = Object.values(S.celeiro).reduce((a, b) => a + b, 0);
        el.celeiroCont.textContent = totalCeleiro;
        el.celeiroCont.hidden = !totalCeleiro;
        if (el.celeiroContDock) {
            el.celeiroContDock.textContent = totalCeleiro;
            el.celeiroContDock.hidden = !totalCeleiro;
        }
        const prontas = (S.missoes || []).filter((m) => !m.resgatada && m.progresso >= m.alvo).length;
        el.missoesCont.textContent = prontas;
        el.missoesCont.hidden = !prontas;
        atualizarAlertaMenu();

        const k = culturas[semente];
        el.semIcone.innerHTML = k ? spr(A.cultura(k.id).item, 32) : '';
        el.semNome.innerHTML = k ? `${esc(k.nome)} · ${moeda(k.custo)}` : 'Escolher';
    }

    let statusTimer = null;
    function mostrarStatus(html) {
        el.status.innerHTML = html;
        el.status.classList.remove('apagado');
        clearTimeout(statusTimer);
        statusTimer = setTimeout(() => el.status.classList.add('apagado'), 6000);   // não fica tampando a fazenda
    }

    function descreverVisita(c, i) {
        if (i.fase === 'bloqueado') return `${ico('cadeado', 12)} Canteiro bloqueado do vizinho.`;
        if (i.fase === 'vazio' || i.fase === 'arado') return 'Canteiro livre. Nada pra fazer aqui.';
        const item = itemDe(i.k);
        if (i.fase === 'murcho') return 'pode_salvar' in visita
            ? (visita.pode_salvar ? `${ico('coracao', 14)} O ${esc(i.k.nome.toLowerCase())} do vizinho murchou. Toque para <b>salvar</b> (até 2 por dia em cada fazenda): ela volta madura e você ganha +${3 * (visita.premio_ajuda || 1)} ${ico('xp', 14)}.`
                : `O ${esc(i.k.nome.toLowerCase())} do vizinho murchou. Você já salvou duas plantas aqui hoje.`)
            : `O ${esc(i.k.nome.toLowerCase())} do vizinho murchou.`;
        let txt;
        if (i.fase === 'maduro') {
            if (c.ja_peguei) txt = `${item} Você já pegou desse ${esc(i.k.nome.toLowerCase())}.`;
            else if (protegidoAlarme(c)) txt = `${item} ${esc(i.k.nome)} protegido pelo alarme antiladrão do vizinho.${luvas() ? ` Você tem ${luvas()} ${itemDe(culturas.luva_perks || { id: 'luva_perks' }, 16)} luva(s) do Perks: toque para levar a muda inteira (gasta 1).` : ''}`;
            else if (c.roubado >= limitePegar(i.k)) txt = `${item} Já pegaram bastante desse ${esc(i.k.nome.toLowerCase())}.`;
            else txt = `${item} ${esc(i.k.nome)} maduro! Toque para pegar até 3 ${ico('mao', 16)}`;
        } else {
            txt = `${item} ${esc(i.k.nome)} do vizinho · pronto em ${fmtTempo(i.resta)}.`;
        }
        if (i.probs.length) txt += ` Ajude com ${probsHtml(i.probs)} e ganhe +${i.probs.length * (visita.premio_ajuda || 1)} ${ico('xp', 14)}.`;
        return txt;
    }

    function descrever(p) {
        const c = canteiro(p);
        if (!c) return;
        const i = info(c);
        if (visita) return mostrarStatus(descreverVisita(c, i));
        let txt;
        switch (i.fase) {
            case 'vazio': txt = `${spr(86, 22)} Terra batida. Toque para arar${S.jogador.nivel <= 5 ? ` (+1 ${ico('xp', 14)})` : ''}.`; break;
            case 'arado': {
                const k = culturas[semente];
                txt = k ? `${itemDe(k)} Toque para plantar ${esc(k.nome.toLowerCase())} (${moeda(k.custo)}).` : 'Pronto para plantar.';
                break;
            }
            case 'murcho': txt = `${spr(A.cultura(i.k.id).murcho, 22)} ${esc(i.k.nome)} murchou. ${(S.jogador.diamantes || 0) >= precoMurchas() ? `Toque para salvar (${precoMurchas()} ${ico('diamante', 12)} salva${precoMurchas() === 1 ? '' : 'm'} todas as murchas) ou arar.` : 'Toque para limpar.'}`; break;
            case 'maduro': txt = `${itemDe(i.k)} ${esc(i.k.nome)} pronto! Toque para colher. Murcha em ${fmtTempo(i.resta)}.`; break;
            default: txt = `${itemDe(i.k)} ${esc(i.k.nome)} · ${Math.floor(i.prog * 100)}% · pronto em ${fmtTempo(i.resta)}.`;
        }
        if (i.probs && i.probs.length && i.fase !== 'murcho') {
            txt += ` Cuide de ${probsHtml(i.probs)} (−1 cada na colheita).`;
        }
        const bonus = bonusDoCanteiro(c, S);
        if (c.adubado && i.fase !== 'murcho') bonus.push('adubado pelo Seu Zé: +1 item');
        if (bonus.length) txt += ` <span class="bonus-txt">✦ ${bonus.join(' · ')}</span>`;
        mostrarStatus(txt);
    }

    function descreverAnimal(id) {
        if (typeof id === 'string' && id.startsWith('h:')) return descreverAjudante(id.slice(2));
        const a = meusAnimais().find((x) => x.id === id);
        if (!a) return;
        const i = infoAnimal(a);
        if (!i.t) return;
        const racao = culturas[i.t.racao], produto = culturas[i.t.produto];
        const nome = esc(i.t.nome);
        if (radioativo(a)) {   // fase 68
            const resta = Date.parse(a.radioativo_ate) - agora(), dados = Math.min(15, Math.floor((30 * 60000 - resta) / 120000));
            return mostrarStatus(`${spr(A.ANIMAL[a.tipo], 22)} ${nome}${visita ? ' do vizinho' : ''} <b>radioativ${FEMEA.has(a.tipo) ? 'a' : 'o'}</b> (o reator!): dá 1 ${produto ? esc(produto.nome.toLowerCase()) : 'produto'} a cada 2 minutos, direto no celeiro, até ${hora(a.radioativo_ate)} (já deu ${dados} de 15). No fim, 1 em 200 de não resistir.`);
        }
        if (visita) {
            if (i.estado === 'fome' && 'bichos_hoje' in visita) {   // fase 83: a ração sai do seu celeiro
                return mostrarStatus(livreFeira(i.t.racao) >= i.t.racao_qtd
                    ? `${spr(A.ANIMAL[a.tipo], 22)} ${nome} do vizinho com fome: toque para dar ${i.t.racao_qtd} ${racao ? itemDe(racao, 16) + esc(racao.nome.toLowerCase()) : ''} do <b>seu</b> celeiro e ganhe +${visita.premio_ajuda || 1} ${ico('xp', 14)}.`
                    : `${spr(A.ANIMAL[a.tipo], 22)} ${nome} do vizinho com fome. Para dar ração, você precisa de ${i.t.racao_qtd} ${racao ? itemDe(racao, 16) + esc(racao.nome.toLowerCase()) : ''} no seu celeiro.`);
            }
            if (i.estado === 'pronto' && 'abandonada' in visita) {
                return mostrarStatus(`${spr(A.ANIMAL[a.tipo], 22)} ${nome} do vizinho com ${produto ? itemDe(produto, 16) + esc(produto.nome.toLowerCase()) : 'o produto'} pronto: toque para coletar para ele e ganhe +${visita.premio_ajuda || 1} ${ico('xp', 14)}.`);
            }
            return mostrarStatus(`${spr(A.ANIMAL[a.tipo], 22)} ${nome} do vizinho.`);
        }
        if (i.estado === 'fome') {
            const tem = naCeleiro(i.t.racao);
            mostrarStatus(`${spr(A.ANIMAL[a.tipo], 22)} ${nome} com fome! Come ${i.t.racao_qtd} ${racao ? itemDe(racao, 18) + esc(racao.nome.toLowerCase()) : ''}` +
                (tem >= i.t.racao_qtd ? ' — toque para alimentar.' : ` — você tem ${tem} no celeiro.`));
        } else if (i.estado === 'pronto') {
            mostrarStatus(`${spr(A.ANIMAL[a.tipo], 22)} ${produto ? itemDe(produto, 18) + esc(produto.nome) : ''} pronto! Toque para coletar.`);
        } else {
            const res = reservaDe(i.t.racao);
            mostrarStatus(`${spr(A.ANIMAL[a.tipo], 22)} ${nome} produzindo ${produto ? esc(produto.nome.toLowerCase()) : ''} · pronto em ${fmtTempo(i.resta)}. Come ${i.t.racao_qtd} ${racao ? itemDe(racao, 16) + esc(nomeRacao(racao, i.t.racao_qtd)) : ''}${res ? ` (guardando ${res})` : ' (reserve na Loja → Animais)'}.`);
        }
    }

    function clicarAnimal(id) {
        if (!S || painelAtual) return;
        if (visita) {   // fase 48: na visita, toque no bicho com fome dá ração
            if (typeof id === 'string') return;
            descreverAnimal(id);
            const a = (visita.animais || []).find((x) => x.id === id);
            const ia = a && infoAnimal(a);
            if (ia && ia.estado === 'fome' && 'bichos_hoje' in visita && ia.t && livreFeira(ia.t.racao) >= ia.t.racao_qtd) alimentarBichosVizinho([id]);
            else if (ia && ia.estado === 'pronto' && 'abandonada' in visita) coletarBichosVizinho([id]);   // fase 83
            return;
        }
        if (typeof id === 'string' && id.startsWith('h:')) { ajudanteAberto = id.slice(2); return abrirPainel('ajudante'); }   // fase 59
        descreverAnimal(id);
        const a = S.animais.find((x) => x.id === id);
        if (!a) return;
        const i = infoAnimal(a);
        if (i.estado === 'fome') {
            if (naCeleiro(i.t.racao) < i.t.racao_qtd) {
                const r = culturas[i.t.racao];
                return toast(`Falta ${r ? esc(r.nome.toLowerCase()) : 'ração'} no celeiro: plante e colha primeiro.`, 'erro');
            }
            cena.irAteAnimal(id);
            executarAnimal('alimentar', [id]);
        } else if (i.estado === 'pronto') {
            cena.irAteAnimal(id);
            executarAnimal('coletar', [id]);
        } else if (i.estado === 'produzindo' && i.resta && lojaD()) {   // fase 126: coletar já com diamante
            bichoAberto = id;
            abrirPainel('bichoAgora');
        }
    }

    function executarAnimal(acao, ids) {
        const antes = {};
        ids.forEach((id) => { antes[id] = S.animais.find((x) => x.id === id); });
        return enfileirar([], async () => {
            const r = await emLotes(ids, LOTE_BICHOS, (lote) => rpc('fazenda_animal', { p_token: token, p_acao: acao, p_ids: lote }, SEM_BICHO));
            const coleta = acao === 'coletar' || acao === 'agora';   // fase 126: agora = coletar já com diamante
            if (r.feitos) som.tocar(coleta ? 'colher' : 'cuidar');
            ids.forEach((id, n) => {
                const a = antes[id], t = a && tipoAnimal(a.tipo);
                if (!t) return;
                const depois = r.estado.animais.find((x) => x.id === id);
                const mudou = depois && depois.alimentado_em !== a.alimentado_em;
                if (!mudou) return;
                const html = coleta
                    ? `+1 ${itemDe(culturas[t.produto], 20)} +${culturas[t.produto].xp} ${ico('xp', 16)}`
                    : `−${t.racao_qtd} ${itemDe(culturas[t.racao], 20)}`;
                setTimeout(() => {
                    const pos = cena.telaDoAnimal(id);
                    const f = document.createElement('div');
                    f.className = 'flut';
                    f.innerHTML = html;
                    f.style.left = `${pos.x}px`;
                    f.style.top = `${pos.y}px`;
                    el.flut.appendChild(f);
                    setTimeout(() => f.remove(), 1300);
                }, n * 80);
            });
            aplicarEstado(r.estado);
            return r;
        });
    }

    /* ---------- Estado vindo do servidor ---------- */
    let ultimoEstadoEm = 0;
    // Fase 59: o servidor já tem itens que este jogo aberto não conhece (o SQL novo entrou antes de
    // a página recarregar): tudo novo aparecia como pedra. Recarrega uma vez para pegar a versão nova;
    // se mesmo assim faltar (arte ainda não publicada), não fica recarregando.
    function versaoNova(estado) {
        if (!A.conhece) return false;
        const faltam = (estado.itens || []).filter((i) => !A.conhece(i.id)).map((i) => i.id)
            .concat((estado.culturas || []).filter((k) => !A.conhece(k.id, true)).map((k) => k.id));
        if (!faltam.length) return false;
        let tentou = null;
        try { tentou = sessionStorage.getItem('fazenda_versao'); } catch { /* ignora */ }
        if (tentou === faltam.join(',')) return false;
        try { sessionStorage.setItem('fazenda_versao', faltam.join(',')); } catch { return false; }
        location.reload();
        return true;
    }

    const CATALOGOS = ['zonas_venda', 'culturas', 'animais_tipos', 'itens', 'melhorias_tipos', 'conquistas_tipos', 'ajudantes_tipos'];
    // fase 135: os catálogos (~100 KB) ficam guardados no aparelho com a versão: ao abrir o jogo de novo, o carregar
    // manda a versão e o servidor não precisa mandar tudo outra vez (só manda se mudou)
    let catGuardados;
    function catalogosGuardados() {
        if (catGuardados === undefined) {
            try { catGuardados = JSON.parse(store.get(LS.catalogos) || 'null'); } catch { catGuardados = null; }
            if (!catGuardados || !catGuardados.ver || !catGuardados.k || !CATALOGOS.every((k) => k in catGuardados.k)) catGuardados = null;
        }
        return catGuardados;
    }
    function guardarCatalogos(estado) {
        if (!estado.cat_ver || !CATALOGOS.every((k) => estado[k] != null)) return;
        const g = catalogosGuardados();
        if (g && g.ver === estado.cat_ver) return;
        catGuardados = { ver: estado.cat_ver, k: {} };
        CATALOGOS.forEach((k) => { catGuardados.k[k] = estado[k]; });
        store.set(LS.catalogos, JSON.stringify(catGuardados));
    }
    const versaoCatalogos = () => (S && S.cat_ver) || ((catalogosGuardados() || {}).ver) || '';
    function aplicarEstado(estado) {
        const antes = S;
        // longe = primeira carga ou voltou depois de um tempo: aí o relatório dos ajudantes vira aviso
        const longe = !antes || Date.now() - ultimoEstadoEm > 5 * 60 * 1000;
        ultimoEstadoEm = Date.now();
        if (!estado.diario) estado.diario = []; // banco ainda sem o SQL da fase 2
        if (!estado.construcoes) estado.construcoes = [];
        // fase 89: o servidor só manda os catálogos quando mudam; sem eles, valem os que já estão aqui
        if (antes) CATALOGOS.forEach((k) => { if (!(k in estado) && k in antes) estado[k] = antes[k]; });
        else if (!('culturas' in estado)) {   // fase 135: o jogo abriu agora com os catálogos guardados no aparelho
            const g = catalogosGuardados();
            if (g && g.ver === estado.cat_ver) CATALOGOS.forEach((k) => { if (!(k in estado)) estado[k] = g.k[k]; });
            else { store.del(LS.catalogos); catGuardados = null; location.reload(); return; }   // (não bate: busca tudo de novo)
        }
        guardarCatalogos(estado);
        // fase 135: o que a ação não mexe (estado.sem) não veio: fica o que já estava aqui
        if (Array.isArray(estado.sem)) {
            if (!antes) return;   // (saiu do jogo enquanto a resposta vinha)
            estado.sem.forEach((k) => { if (!(k in estado) && k in antes) estado[k] = antes[k]; });
            delete estado.sem;
        }
        S = estado;
        cacheCanos = {};   // fase 73b
        if (versaoNova(estado)) return;
        otimistas.forEach((o) => o.refazer(S));   // fase 56: o que ainda está na fila continua na tela
        offset = Date.parse(estado.agora) - Date.now();
        if (!antes) setTimeout(() => carregarInvasao(), 1500);   // fase 94: a invasão (e o prêmio esperando)
        culturas = {};
        for (const k of estado.culturas) culturas[k.id] = k;
        // fase 121: no inverno, os bichos comem 1 ração a mais por refeição (como fazenda_racao_qtd)
        (estado.animais_tipos || []).forEach((t) => { if (t.racao_base == null) t.racao_base = t.racao_qtd; t.racao_qtd = t.racao_base + (estado.estacao === 'inverno' ? 1 : 0); });
        // fase 107: o Peixe do Velho Chico vale mais a cada nível (o servidor manda o preço de agora)
        if (culturas.velho_chico && estado.jogador && estado.jogador.preco_chico) culturas.velho_chico = { ...culturas.velho_chico, venda: estado.jogador.preco_chico };
        if (!culturas[semente] || culturas[semente].tipo !== 'cultura') semente = 'alface';   // (amora deixou de ser semente)

        if (antes && antes.conquistas && estado.conquistas) {
            const velhas = new Set(antes.conquistas.map((c) => c.id));
            estado.conquistas.filter((c) => !velhas.has(c.id)).forEach((c) => {
                const t = (estado.conquistas_tipos || []).find((x) => x.id === c.id);
                if (!t) return;
                toast(`${ico('medalha', 22)} Conquista: <b>${esc(t.nome)}</b>! +${moeda(t.recompensa)}${t.diamantes ? ` +${t.diamantes} ${ico('diamante', 16)}` : ''}`, 'festa');
                som.tocar('festa');
            });
        }
        if (antes && estado.jogador.nivel > antes.jogador.nivel) som.tocar('festa');
        if (antes && estado.jogador.nivel > antes.jogador.nivel) {
            nivelComemorar = { de: antes.jogador.nivel, ate: estado.jogador.nivel };
            // abre depois da animação da colheita; com outro painel aberto, só avisa
            if (!painelAtual) setTimeout(() => { if (!painelAtual) abrirPainel('nivel'); }, 700);
            else toast(`${ico('xp', 20)} Nível ${estado.jogador.nivel}! Toque no seu perfil (lá em cima) para ver o que liberou.`, 'festa');
        }
        avisarDiario();
        avisarSocial();   // fase 83: o resumo do que os vizinhos fizeram, o alarme sem energia e a sequência
        if (longe) avisarAjudantes(estado);
        else trabalhoDosAjudantes(antes, estado);
        avisarConvites(estado);
        avisarFeira(estado);
        avisarReservas(estado);   // fase 67
        avisarRadiacao(estado);   // fase 68
        avisarClima(estado);   // fase 77
        desenharClima();
        agendarAvisos();
        energiaEm = agora();
        desenharEnergia();
        atualizarBotaoAnuncio();
        atualizarLago();
        atualizarGalinheiro();
        atualizarFeiraMapa();
        atualizarVisitante();
        if (!visita) cena.definirAvatar(estado.jogador.avatar);
        atualizarTerreno();
        desenharHud();
        if (constr.ativo) desenharPaleta();
        // fase 66: o que murchou sem ninguém colher desde a última vez (o servidor manda uma vez só)
        const novasM = (estado.murchas && estado.murchas.novas) || [];
        if (novasM.length) {
            murchasNovas = novasM;
            if (!painelAtual) abrirPainel('murchas');
            else toast(`${ico('sino', 18)} ${textoMurcha(novasM[0].motivo, novasM[0].detalhe, novasM[0].qtd)} Toque numa murcha para ver o motivo.`, undefined, 'importante');
        }
        if (!visita) checarNovidades(estado);   // fase 67
        if (!visita) checarCalendario(estado);   // fase 69: o prêmio de hoje (abre sozinho uma vez por dia)
        checarRecados(estado);   // fase 114: recado particular
        checarDiaEspecial(estado);   // fase 115: o 25/01
        // fase 63: prêmio novo do evento da semana (o servidor manda uma vez só)
        const novosEv = (estado.evento && estado.evento.novos) || [];
        if (novosEv.length) {
            eventoPremios = novosEv;
            som.tocar('festa');
            if (!painelAtual) abrirPainel('eventoPremio');
            else toast(`${itemDe(culturas.trofeu_ouro || { id: 'trofeu_ouro' }, 20)} Evento da semana: você subiu ao pódio em ${novosEv.length === 1 ? '1 categoria' : novosEv.length + ' categorias'}! Os prêmios já estão com você.`, 'festa', 'importante');
        }
        if (['loja', 'celeiro', 'missoes', 'oficina', 'energia', 'canteiro', 'bau', 'ajudante', 'pier', 'mar', 'ilha'].includes(painelAtual)) abrirPainel(painelAtual, true);
        if (mar) { if (!S.mar || visita) fecharMar(); else mar.atualizar(); }   // fase 62

    }

    /* ---------- Diário: quem passou pela sua fazenda ---------- */
    const quando = (d) => Date.parse(d.em);
    const diarioNovos = () => (S ? S.diario.filter((d) => quando(d) > (Number(store.get(LS.diarioVisto)) || 0)) : []);

    function textoDiario(d) {
        const k = culturas[d.cultura];
        const item = k ? `${itemDe(k, 18)}${esc(k.nome.toLowerCase())}` : esc(d.cultura);
        if (d.tipo === 'salvar') return `<b>${esc(d.apelido)}</b> salvou o seu ${item} que tinha murchado!`;
        if (d.tipo === 'bicho') return `<b>${esc(d.apelido)}</b> deu ração (${item}) para um bicho seu.`;
        // fase 83: a roça cuidada pelo vizinho
        if (d.tipo === 'coleta') return `<b>${esc(d.apelido)}</b> coletou ${item} dos seus bichos para você (está no celeiro).`;
        if (d.tipo === 'limpar') return `<b>${esc(d.apelido)}</b> limpou o seu ${item} que tinha murchado.`;
        if (d.tipo === 'arar') return `<b>${esc(d.apelido)}</b> arou um canteiro vazio seu.`;
        if (d.tipo === 'colher') return `<b>${esc(d.apelido)}</b> colheu ${item} para você (está no celeiro).`;
        if (d.tipo === 'plantar') return `<b>${esc(d.apelido)}</b> plantou ${item} na sua fazenda com o dinheiro dele!`;
        return d.tipo === 'roubo'
            ? `<b>${esc(d.apelido)}</b> ${d.luva ? `levou a muda inteira de ${item} (${d.qtd}) da sua fazenda com a luva do Perks!` : `pegou ${d.qtd} ${item} da sua fazenda!`}`
            : `<b>${esc(d.apelido)}</b> cuidou do seu ${item} (${d.qtd} problema${d.qtd > 1 ? 's' : ''}).`;
    }

    // celular: o ☰ mostra a soma dos avisos que ficaram dentro dele (missões e diário)
    function atualizarAlertaMenu() {
        if (!el.menuCont) return;
        const n = [el.missoesCont, el.diarioCont].reduce((soma, b) => soma + (b && !b.hidden ? Number(b.textContent) || 0 : 0), 0)
            + (chatNaoLido() ? 1 : 0) + (calendarioPronto() ? 1 : 0);   // fase 67 e 69
        el.menuCont.textContent = n;
        el.menuCont.hidden = !n;
    }

    function avisarDiario() {
        const novos = diarioNovos();
        el.diarioCont.textContent = novos.length;
        el.diarioCont.hidden = !novos.length;
        atualizarAlertaMenu();
        // Só avisa por toast o que ainda não foi avisado nesta visita à página
        const ineditos = novos.filter((d) => quando(d) > ultimoAvisoDiario);
        if (!ineditos.length) return;
        ultimoAvisoDiario = Math.max(...ineditos.map(quando));
        const d = ineditos[0];
        const linha = (x) => (x.tipo === 'roubo' ? ico('guaxinim', 20) : ico('coracao', 16)) + ' ' + textoDiario(x);
        // cada visita fica no histórico (Importantes); na tela aparece só a mais nova
        for (const x of ineditos.slice(1).reverse()) guardarAviso(linha(x), undefined, true);
        toast(linha(d) + (ineditos.length > 1 ? ` (+${ineditos.length - 1} no diário)` : ''), undefined, 'importante');
    }

    /* ---------- Fase 83: o resumo dos vizinhos, o alarme sem energia e a sequência ---------- */
    const NOME_FEITO = { ajuda: 'cuidou de', salvar: 'salvou', bicho: 'deu ração a', coleta: 'coletou dos bichos', limpar: 'limpou', arar: 'arou', colher: 'colheu', plantar: 'plantou', roubo: 'pegou' };
    const UNID_FEITO = { ajuda: 'problema(s)', salvar: 'planta(s) murcha(s)', bicho: 'bicho(s)', coleta: 'produto(s)', limpar: 'murcha(s)', arar: 'canteiro(s)', colher: 'canteiro(s)', plantar: 'canteiro(s)', roubo: 'item(ns)' };
    let alarmeAvisado = false, ultimaSeq = 0;
    function avisarSocial() {
        if (!S || visita) { atualizarFaixaVisita(); avisarSequencia(); return; }
        const so = S.social || {};
        // o que os vizinhos fizeram desde a última vez (uma vez só)
        const visto = Number(store.get('fazenda_resumo_visto')) || 0;
        const novos = (so.vizinhos_resumo || []).filter((r) => Date.parse(r.em) > visto && r.tipo !== 'roubo');
        if (novos.length >= 2 || (novos.length && novos[0].qtd >= 3)) {
            const linhas = novos.slice(0, 5).map((r) => `<b>${esc(r.apelido)}</b> ${NOME_FEITO[r.tipo] || r.tipo} ${r.qtd} ${UNID_FEITO[r.tipo] || ''}`);
            toast(`${ico('coracao', 16)} Enquanto você estava fora: ${linhas.join('; ')}${novos.length > 5 ? ` e mais ${novos.length - 5}` : ''}.`, 'festa', 'importante');
        }
        if ((so.vizinhos_resumo || []).length) store.set('fazenda_resumo_visto', String(Math.max(...so.vizinhos_resumo.map((r) => Date.parse(r.em)))));
        // o tempo que o alarme ficou desligado desde a última vez (o "relatório da noite")
        const off = so.alarme_off || {}, antes = Number(store.get('fazenda_alarme_off'));
        if (off.seg != null) {
            const dif = Number.isFinite(antes) ? off.seg - antes : 0;
            if (dif >= 300) {
                const pegaram = (S.diario || []).filter((d) => d.tipo === 'roubo' && Date.parse(d.em) > agora() - dif * 1000 - 3600000).reduce((a, d) => a + (d.qtd || 0), 0);
                toast(`${A.htmlItem('alarme', 20)} Seus alarmes ficaram <b>${fmtTempo(dif * 1000)}</b> desligados por falta de energia${pegaram ? `: nesse tempo os vizinhos pegaram ${pegaram} item(ns) dos seus canteiros` : ''}. Gere mais energia (Energia → a conta) para ele não parar.`, 'erro', 'importante');
            }
            store.set('fazenda_alarme_off', String(off.seg));
        }
        // agora: a bateria zerou e tem alarme
        const temAlarme = (S.construcoes || []).some((c) => c.tipo === 'alarme');
        if (temAlarme && temEletrico() && cargaAgora() < 1) {
            if (!alarmeAvisado) toast(`${A.htmlItem('alarme', 20)} <b>Seus alarmes desligaram por falta de energia</b>: os vizinhos podem pegar dos seus canteiros. Gere mais energia ou encha a bateria.`, 'erro', 'importante');
            alarmeAvisado = true;
        } else alarmeAvisado = false;
    }
    // a sequência subiu: avisa (só quando cresce)
    function avisarSequencia() {
        const sq = S && S.social && S.social.sequencia && Date.parse(S.social.sequencia.ate) > agora() ? S.social.sequencia : null;
        const n = sq ? sq.n : 0;
        if (n > ultimaSeq && n > 1) toast(`${ico('xp', 16)} <b>Sequência x${n}</b>: +${Math.round(sq.bonus * 100)}% de XP nas ajudas. Ajude outro vizinho em até 10 minutos para subir mais (até +50%).`, 'festa');
        ultimaSeq = n;
    }

    function marcarDiarioVisto() {
        if (!S || !S.diario.length) return;
        store.set(LS.diarioVisto, String(Math.max(...S.diario.map(quando))));
        avisarDiario();
    }

    /* ---------- Feedback visual ---------- */
    // html: monte com esc() em qualquer texto vindo de jogadores ou do servidor
    /* ---------- Histórico dos avisos ----------
       Todo aviso (toast) fica guardado neste aparelho (os últimos 60) para ler com calma no
       painel Histórico; o contador do menu mostra quantos chegaram desde a última vez. */
    const HIST_MAX = 60;
    let historico = [];
    // (os avisos leves de antes, como "Semente escolhida", saem: o histórico é para o que importa)
    const LEVES = /^(Semente escolhida|Nada pronto ainda|Nenhum canteiro (precisa ser arado|arado livre)|Tudo em ordem por aqui|Escolha um item)/;
    try { historico = JSON.parse(store.get(LS.historico) || '[]').filter((h) => h && h.html && !LEVES.test(h.html)).slice(0, HIST_MAX); } catch { historico = []; }
    let histVisto = Number(store.get(LS.historicoVisto)) || 0;
    const histNovos = () => historico.filter((h) => h.em > histVisto).length;
    // importante = o que aconteceu com você sem você fazer nada: visitas, convites, ajudantes
    function guardarAviso(html, tipo, importante) {
        historico.unshift({ em: Date.now(), html, tipo: tipo || '', ...(importante ? { imp: true } : {}) });
        if (historico.length > HIST_MAX) historico.length = HIST_MAX;
        store.set(LS.historico, JSON.stringify(historico));
        if (painelAtual === 'historico') marcarHistoricoVisto();
        desenharContadorHistorico();
    }
    function marcarHistoricoVisto() {
        histVisto = Date.now();
        store.set(LS.historicoVisto, String(histVisto));
        desenharContadorHistorico();
    }
    function desenharContadorHistorico() {
        const n = histNovos(), c = $('hudHistorico');
        if (c) { c.textContent = n > 99 ? '99+' : n; c.hidden = !n; }
    }
    let abaHistorico = 'importantes';
    function htmlHistorico() {
        if (!historico.length) return '<p class="vazio-msg">Nenhum aviso ainda. Tudo o que aparecer no topo da tela fica guardado aqui.</p>';
        const hoje = new Date().toDateString();
        const imp = historico.filter((h) => h.imp);
        const lista = abaHistorico === 'importantes' ? imp : historico;
        const abas = `<div class="painel-abas" role="tablist">${[['importantes', `Importantes${imp.length ? ` (${imp.length})` : ''}`], ['tudo', 'Tudo']].map(([id, txt]) =>
            `<button type="button" role="tab" data-aba-historico="${id}" class="${abaHistorico === id ? 'ativa' : ''}">${txt}</button>`).join('')}</div>`;
        if (!lista.length) return abas + '<p class="vazio-msg">Nada importante por enquanto. Aqui ficam quem visitou a sua fazenda, quem entrou pelo seu convite e o que os ajudantes fizeram enquanto você estava fora.</p>';
        return abas + '<ul class="historico">' + lista.map((h) => {
            const d = new Date(h.em);
            const quando = d.toDateString() === hoje
                ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
                : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
            return `<li class="${h.tipo === 'erro' ? 'erro-t' : h.tipo === 'festa' ? 'festa' : ''}"><time>${quando}</time><span>${h.html}</span></li>`;
        }).join('') + '</ul>';
    }

    // extra: 'leve' = só aparece (não vai para o histórico); 'importante' = vai para a aba Importantes
    function toast(html, tipo, extra) {
        if (tipo === 'erro') som.tocar('erro');
        if (extra !== 'leve') guardarAviso(html, tipo, extra === 'importante');
        const t = document.createElement('div');
        t.className = 'toast' + (tipo === 'erro' ? ' erro-t' : tipo === 'festa' ? ' festa' : '');
        t.innerHTML = html;
        t.title = 'Toque para ver o histórico de avisos';
        t.addEventListener('click', () => { if (S && !painelAtual) abrirPainel('historico'); });
        el.toasts.appendChild(t);
        while (el.toasts.children.length > (window.innerWidth <= 760 ? 2 : 3)) el.toasts.firstChild.remove();
        setTimeout(() => t.remove(), tipo === 'festa' ? 4600 : 3100);
    }

    function flutuar(p, html, atraso = 0) {
        setTimeout(() => {
            const pos = cena.telaDoCanteiro(p);
            const f = document.createElement('div');
            f.className = 'flut';
            f.innerHTML = html;
            f.style.left = `${pos.x}px`;
            f.style.top = `${pos.y}px`;
            el.flut.appendChild(f);
            setTimeout(() => f.remove(), 1300);
        }, atraso);
    }

    /* ---------- Ações ---------- */
    function enfileirar(posicoes, tarefa) {
        posicoes.forEach((p) => pendentesPos.add(p));
        pendentes++;
        acoesFeitas++;
        clearTimeout(voltaFazendeiro);
        const execucao = fila.then(tarefa).catch(tratarErro).finally(() => {
            pendentes--;
            posicoes.forEach((p) => pendentesPos.delete(p));
            if (!pendentes) voltaFazendeiro = setTimeout(() => (visita && cena.voltarVisita ? cena.voltarVisita() : cena.voltarParaCasa()), 6000);   // (fase 126: na visita, do lado do dono)
        });
        fila = execucao;
        return execucao;
    }

    // Fase 56: colocar, mover e guardar aparecem na hora, mas o servidor confirma um por vez. Cada
    // estado que chega no meio (a resposta do item anterior) é de antes dos que ainda estão na fila:
    // trocar a fazenda por ele fazia o item sumir e voltar. Agora o que ainda não foi confirmado é
    // refeito em cima de cada estado novo (aplicarEstado) até a resposta dele chegar.
    let acoesFeitas = 0;
    const otimistas = new Set();
    function enfileirarOtimista(refazer, chamada) {
        const o = { refazer };
        otimistas.add(o);
        return enfileirar([], async () => {
            let r;
            try { r = await chamada(); } finally { otimistas.delete(o); }
            aplicarEstado(r.estado);
            return r;
        });
    }

    const saiuDoJogo = (e) => e && (e.code === 'token_invalido' || e.code === 'conta_banida');
    function tratarErro(e) {
        if (saiuDoJogo(e)) {
            sair(false);
            mostrarEntrada();
            mostrarErroEntrada(e.message);
            return;
        }
        toast(esc(e.message || 'Algo deu errado.'), 'erro');
    }

    // cuidar dá 1 moeda e o XP segue a regra da planta (inteiro: só sai XP com a planta valendo cheio)
    const textoCuidar = () => `+1 ${ico('xp', 16)} +1 ${ico('moeda', 16)}`;
    const FEEDBACK = {
        arar: () => (S.jogador.nivel <= 5 ? `+1 ${ico('xp', 16)}` : ''),   // arar só dá XP até o nível 5
        plantar: (k) => `−${k.custo} ${ico('moeda', 16)}`,
        erva: (k, c) => textoCuidar(c),
        praga: (k, c) => textoCuidar(c),
        seco: (k, c) => textoCuidar(c),
        arrancar: () => 'arrancou'
    };

    function validarPlantio() {
        const k = culturas[semente];
        if (k && !podeEscolher(k)) {
            abrirPainel('loja');
            toast(`${esc(k.nome)} saiu de época. Escolha outra semente.`);
            return null;
        }
        if (!k || k.nivel_min > S.jogador.nivel) {
            abrirPainel('loja');
            toast('Escolha uma semente na loja.');
            return null;
        }
        return k;
    }

    // pergunta dentro do jogo (no lugar do confirm do navegador, que quebrava a imersão): devolve true no "sim"
    function perguntar(texto, sim = 'Sim', nao = 'Cancelar') {
        return new Promise((ok) => {
            const fundo = document.createElement('div');
            fundo.className = 'pergunta-fundo';
            fundo.innerHTML = `<div class="cartao pergunta" role="alertdialog" aria-modal="true"><p>${esc(texto)}</p>
                <div class="pergunta-botoes"><button type="button" class="botao creme" data-r="0">${esc(nao)}</button><button type="button" class="botao verde" data-r="1">${esc(sim)}</button></div></div>`;
            const fim = (v) => { fundo.remove(); document.removeEventListener('keydown', tecla, true); ok(v); };
            const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fim(false); } else if (e.key === 'Enter') { e.preventDefault(); fim(true); } };
            fundo.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) fim(b.dataset.r === '1'); else if (e.target === fundo) fim(false); });
            document.addEventListener('keydown', tecla, true);
            document.body.appendChild(fundo);
            fundo.querySelector('[data-r="1"]').focus();
        });
    }
    // vender no celeiro: escolhe quantos (começa em tudo o que está livre); devolve o número ou null no cancelar
    // fase 93: com o cofrinho de ouro ligado, +50% do preço de venda no que não veio da feira (o servidor
    // vende primeiro o que veio de lá); lista = [[cultura, quantos], ...]
    function extraCofrinho(lista) {
        const p = premiosJ();
        if (!(p.venda50_ate && Date.parse(p.venda50_ate) > agora())) return 0;
        const feira = p.da_feira || {};
        return Math.floor(lista.reduce((a, [k, n]) => a + Math.max(0, n - (feira[k.id] || 0)) * k.venda, 0) / 2);
    }
    function escolherQuantidade(k, max) {
        const bonus = S.jogador.bonus_venda || 0;
        const valor = (n) => Math.floor(n * k.venda * (100 + bonus) / 100) + extraCofrinho([[k, n]]);
        return new Promise((ok) => {
            const fundo = document.createElement('div');
            fundo.className = 'pergunta-fundo';
            fundo.innerHTML = `<div class="cartao pergunta vender-qtd" role="dialog" aria-modal="true" aria-label="Quanto vender">
                <p>${spr(A.cultura(k.id).item, 32)} Quantas unidades de <b>${esc(k.nome.toLowerCase())}</b> vender?<br><small>${max} para vender · ${moeda(k.venda)} cada${bonus ? ` (+${bonus}% de bônus)` : ''}</small></p>
                <div class="qtd-linha">
                    <button type="button" class="botao mini creme" data-q="-1" aria-label="Menos">−</button>
                    <input type="number" inputmode="numeric" min="1" max="${max}" value="${max}" aria-label="Quantidade">
                    <button type="button" class="botao mini creme" data-q="+1" aria-label="Mais">+</button>
                </div>
                ${max > 2 ? `<input type="range" min="1" max="${max}" value="${max}" aria-label="Quantidade">` : ''}
                <div class="qtd-atalhos">
                    ${[[1, '1'], [10, '10'], [Math.ceil(max / 2), 'Metade'], [max, 'Tudo']].filter(([n], i, l) => n <= max && l.findIndex(([m]) => m === n) === i)
                        .map(([n, t]) => `<button type="button" class="botao pequeno creme" data-q="${n}">${t}</button>`).join('')}
                </div>
                <p class="qtd-total"></p>
                <div class="pergunta-botoes"><button type="button" class="botao creme" data-r="0">Cancelar</button><button type="button" class="botao verde" data-r="1"></button></div>
            </div>`;
            const campo = fundo.querySelector('input[type="number"]'), barra = fundo.querySelector('input[type="range"]'), sim = fundo.querySelector('[data-r="1"]'), total = fundo.querySelector('.qtd-total');
            let n = max;
            const mostrar = (v, deOnde) => {
                n = Math.max(1, Math.min(max, Math.floor(Number(v)) || 1));
                if (deOnde !== campo) campo.value = n;
                if (barra && deOnde !== barra) barra.value = n;
                const cofre = extraCofrinho([[k, n]]);
                total.innerHTML = `${n} × ${moeda(k.venda)}${bonus ? ` + ${bonus}%` : ''}${cofre ? ` + ${itemDe(culturas.cofrinho_ouro || { id: 'cofrinho_ouro' }, 16)} ${cofre}` : ''} = ${ico('moeda', 18)} <b>${valor(n).toLocaleString('pt-BR')}</b>`;
                sim.textContent = `Vender ${n}`;
            };
            const fim = (v) => { fundo.remove(); document.removeEventListener('keydown', tecla, true); ok(v); };
            const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fim(null); } else if (e.key === 'Enter') { e.preventDefault(); mostrar(campo.value); fim(n); } };
            campo.addEventListener('input', () => { if (campo.value !== '') mostrar(campo.value, campo); });
            campo.addEventListener('blur', () => mostrar(campo.value));
            campo.addEventListener('focus', () => campo.select());
            if (barra) barra.addEventListener('input', () => mostrar(barra.value, barra));
            fundo.addEventListener('click', (e) => {
                const q = e.target.closest('[data-q]'), r = e.target.closest('[data-r]');
                if (q) mostrar(/^[+-]/.test(q.dataset.q) ? n + Number(q.dataset.q) : q.dataset.q);
                else if (r) { mostrar(campo.value); fim(r.dataset.r === '1' ? n : null); }
                else if (e.target === fundo) fim(null);
            });
            document.addEventListener('keydown', tecla, true);
            mostrar(max);
            document.body.appendChild(fundo);
            sim.focus();
        });
    }
    async function clicarCanteiro(p) {
        if (!S || painelAtual) return;
        descrever(p);
        if (visita) {
            const av = acaoVisita(canteiro(p));
            if (av === 'pegar_luva' && !await perguntar(`Esse canteiro tem alarme. Usar 1 luva do Perks para levar a muda inteira? (você tem ${luvas()})`)) return;
            if (av) { cena.irAte(p); executarVisita(av, [p]); }
            return;
        }
        const acao = acaoPara(canteiro(p));
        if (!acao) return abrirMenuCanteiro(p);
        // fase 48: murcha e com diamante: pergunta se salva (todas por 1 💎) antes de arar
        if (info(canteiro(p)).fase === 'murcho' && lojaD() && lojaD().murchas && (S.jogador.diamantes || 0) >= precoMurchas()) return abrirMenuCanteiro(p);
        let k = null;
        if (acao === 'plantar') {
            k = validarPlantio();
            if (!k) return;
            if (!daEstacao(k) && !naEstufa(canteiro(p))) {
                toast(`${esc(k.nome)} está fora de época: só cresce perto da estufa elétrica.`, 'erro');
                return;
            }
            if (k.so_ilha && canteiro(p).y < A.Y_ILHA) { toast(`${esc(k.nome)} ${ERROS.so_na_ilha.replace('Isso é da ilha: ', '')}`, 'erro'); return; }   // fase 108
            if (!diaDaFlor(k)) { toast(S.dia_especial === 'namorados' ? ERROS.viih_limite : ERROS.so_no_dia, 'erro'); return; }   // fase 115
            if (S.jogador.moedas < k.custo) {
                toast(`Faltam moedas para ${esc(k.nome.toLowerCase())}. Venda a colheita no celeiro.`, 'erro');
                return;
            }
        }
        cena.irAte(p);
        executar(acao, [p], k);
    }

    // planta crescendo: o toque abre o menu dela (quanto falta, colher agora com diamante, arrancar)
    let menuCanteiro = null;
    function abrirMenuCanteiro(p) {
        if (!['crescendo', 'murcho'].includes(info(canteiro(p)).fase)) return;
        menuCanteiro = p;
        abrirPainel('canteiro');
    }
    const htmlCanteiroAgora = (i) => `<span class="barra-prog"><i style="width:${Math.round(i.prog * 100)}%"></i></span>
        <p class="canteiro-falta">${Math.floor(i.prog * 100)}% · pronto em <b>${fmtTempo(i.resta)}</b></p>`;
    // a semente escolhida dá para plantar no lugar? (null = não mostra o botão de trocar)
    function sementeParaTrocar(c) {
        const k = culturas[semente];
        return k && k.tipo === 'cultura' && k.id !== c.cultura && podeEscolher(k) && k.nivel_min <= S.jogador.nivel ? k : null;
    }
    function trocarPlanta(p) {
        const c = canteiro(p), nova = validarPlantio();
        if (!c || !nova) return;
        if (!daEstacao(nova) && !naEstufa(c)) return toast(`${esc(nova.nome)} está fora de época: só cresce perto da estufa elétrica.`, 'erro');
        if (S.jogador.moedas < nova.custo) return toast(`Faltam moedas para ${esc(nova.nome.toLowerCase())}.`, 'erro');
        cena.irAte(p);
        som.tocar('cuidar');
        executar('arrancar', [p]).then(() => executar('plantar', [p], nova));
    }

    // O servidor aceita até 100 canteiros (e 20 bichos) por chamada. Com mais que isso (130 canteiros
    // arados, por exemplo), a ação em massa voltava "Ação inválida": os canteiros piscavam e nada era
    // feito. Agora vai em lotes do mesmo tamanho, um depois do outro, e as respostas viram uma só.
    // (Lotes iguais, nunca um de 1: com um canteiro só o servidor devolve o erro em vez de pular.)
    const LOTE_CANTEIROS = 100, LOTE_BICHOS = 20;
    async function emLotes(lista, tam, chamar) {
        if (lista.length <= tam) return chamar(lista);
        const cada = Math.ceil(lista.length / Math.ceil(lista.length / tam));
        let r = null;
        for (let n = 0; n < lista.length; n += cada) {
            let parte;
            try { parte = await chamar(lista.slice(n, n + cada)); }
            catch (e) { if (r) aplicarEstado(r.estado); throw e; }   // os lotes que já foram continuam valendo
            r = r ? juntarLotes(r, parte) : parte;
        }
        return r;
    }
    // soma os números (feitos, coletado, erros por motivo) e junta os por canteiro; estado e vizinho: o do último
    function juntarLotes(a, b) {
        const j = { ...a };
        for (const [chave, v] of Object.entries(b)) {
            if (typeof v === 'number' && typeof a[chave] === 'number') j[chave] = a[chave] + v;
            else if (chave !== 'estado' && chave !== 'vizinho' && v && typeof v === 'object' && !Array.isArray(v)
                && a[chave] && typeof a[chave] === 'object') j[chave] = juntarLotes(a[chave], v);
            else j[chave] = v;
        }
        return j;
    }

    function executar(acao, posicoes, k) {
        const colhe = acao === 'colher' || acao === 'agora';   // agora = colher na hora com diamante
        return enfileirar(posicoes, async () => {
            const antes = colhe ? Object.fromEntries(posicoes.map((p) => [p, { ...canteiro(p) }])) : null;
            let perdas = '';
            const r = await emLotes(posicoes, LOTE_CANTEIROS, (lote) => rpc('fazenda_acao', {
                p_token: token,
                p_acao: acao,
                p_posicoes: lote,
                p_cultura: acao === 'plantar' ? k.id : null
            }));
            if (colhe) {
                const sol = climaAgora() === 'sol';
                Object.entries(r.colhido).forEach(([pos, qtd], n) => {
                    const c = canteiro(Number(pos));
                    const kc = c && culturas[c.cultura];
                    const ia = antes[pos] && info(antes[pos]);
                    const diam = acao === 'agora' && ia && ia.fase === 'crescendo' ? ` −${precoAgora(ia)} ${ico('diamante', 14)}` : '';
                    const xp = kc ? xpDaColheita(c, kc) : 0;
                    if (kc) flutuar(Number(pos), `+${qtd} ${itemDe(kc, 20)}${sol ? ` (+1 ${ico('sol', 14)})` : ''}${xp ? ` +${xp} ${ico('xp', 16)}` : ''}${diam}`, n * 80);
                });
                perdas = textoPerdas(antes, r.colhido);
            } else if (r.feitos > 0) {
                const feitos = posicoes.length === 1 ? posicoes : posicoes.filter((p) => !mesmoEstado(p, r.estado));
                feitos.forEach((p, n) => {   // (o canteiro ainda é o de antes: dá para saber a planta)
                    const fb = FEEDBACK[acao](k, canteiro(p));
                    if (fb) flutuar(p, fb, n * 60);
                });
            }
            if (r.feitos > 0 || Object.keys(r.colhido || {}).length) som.tocar(SOM_DA_ACAO[acao]);
            aplicarEstado(r.estado);
            tutorialEvento(acao);
            if (posicoes.length > 1 && r.erros && Object.keys(r.erros).length) {
                toast((r.feitos ? 'Alguns não deram: ' : 'Nada feito: ') + motivoErros(r.erros), r.feitos ? undefined : 'erro');
            }
            if (posicoes.length > 1) resumoMassa(acao, r, k, perdas);
            else {
                descrever(posicoes[0]);
                if (perdas) toast(perdas);
            }
            return r;
        });
    }

    // colheu menos que o normal? diz por quê (problemas deixados e o que vizinhos pegaram)
    function textoPerdas(antes, colhido) {
        let probs = 0, pegos = 0;
        for (const pos of Object.keys(colhido || {})) {
            const c = antes && antes[pos], kc = c && culturas[c.cultura];
            if (!kc) continue;
            const p = (c.erva ? 1 : 0) + (c.praga ? 1 : 0) + (c.seco ? 1 : 0);
            const perdeu = Math.min(p + (c.roubado || 0), kc.rendimento - 1);   // sempre sobra 1
            const doProb = Math.min(p, perdeu);
            probs += doProb;
            pegos += perdeu - doProb;
        }
        if (!probs && !pegos) return '';
        return `Veio ${probs + pegos} a menos: ${[probs && `${probs} por erva, praga ou seca`, pegos && `${pegos} que vizinhos pegaram`].filter(Boolean).join(' e ')}.${probs ? ' Cuide dos canteiros antes de colher!' : ''}`;
    }

    function mesmoEstado(p, novo) {
        const a = canteiro(p), b = novo.canteiros.find((c) => c.posicao === p);
        return a && b && a.estado === b.estado && a.cultura === b.cultura && a.erva === b.erva && a.praga === b.praga && a.seco === b.seco;
    }

    function resumoMassa(acao, r, k, perdas) {
        if (!r.feitos) return;
        if (acao === 'colher' || acao === 'agora') {
            const total = Object.values(r.colhido).reduce((a, b) => a + b, 0);
            toast(`${spr(35, 22)} Colheu ${total} itens de ${r.feitos} canteiro(s)!${perdas ? ' ' + perdas : ''}`);
        } else if (acao === 'plantar') {
            toast(`${itemDe(k)} Plantou ${r.feitos} × ${esc(k.nome.toLowerCase())}`);
        } else if (acao === 'arar') {
            toast(`${spr(86, 22)} Arou ${r.feitos} canteiro(s)`);
        }
    }

    // fase 92: nas ações em massa o servidor conta o motivo de cada canteiro que não deu ({codigo: quantos});
    // vira um aviso com o motivo mais comum
    function motivoErros(erros) {
        const lista = Object.entries(erros || {}).sort((a, b) => b[1] - a[1]);
        if (!lista.length) return '';
        const [codigo, n] = lista[0];
        const outros = lista.slice(1).reduce((t, [, q]) => t + q, 0);
        return `${esc(ERROS[codigo] || `Algo deu errado (código: ${codigo})`)} (${n === 1 ? '1 canteiro' : `${n} canteiros`}${outros ? `; mais ${outros} por outro motivo` : ''})`;
    }

    function posicoesOnde(filtro) {
        return S.canteiros.filter((c) => filtro(c, info(c))).map((c) => c.posicao);
    }

    // Colher tudo com diamantes: cada planta crescendo pelo preço dela (fase 72: 1 a cada 4 h que
    // faltam) fica pronta na hora e já colhe; as maduras vão junto, de graça. Se os diamantes não dão
    // para todas, vão as que mais demoram (as que não cabem ficam, e as mais baratas ainda entram).
    function planoColherTudo() {
        const lista = S.canteiros.map((c) => ({ c, i: info(c) }));
        const maduros = lista.filter((x) => x.i.fase === 'maduro').map((x) => x.c.posicao);
        const cresc = lista.filter((x) => x.i.fase === 'crescendo').sort((a, b) => b.i.resta - a.i.resta);
        let sobra = S.jogador.diamantes || 0, da = 0, custoTodas = 0;
        const escolhidos = [];
        cresc.forEach((x) => {
            const p = precoAgora(x.i);
            custoTodas += p;
            if (p <= sobra) { sobra -= p; da += p; escolhidos.push(x.c.posicao); }
        });
        return { maduros, crescendo: cresc.map((x) => x.c.posicao), da, custoTodas, escolhidos };
    }
    function htmlColherTudo() {
        const p = planoColherTudo(), d = S.jogador.diamantes || 0, n = p.crescendo.length;
        if (!n) return `<p>Nenhuma planta crescendo agora.</p>
            <div class="rodape-painel"><span></span><button type="button" class="botao creme" data-fechar>Fechar</button></div>`;
        return `<p><b>${n}</b> planta${n === 1 ? '' : 's'} ainda crescendo. Com diamante, cada uma fica pronta na hora (sem erva, praga ou seca) e já vai para o celeiro: ${horasAgora() ? `1 ${ico('diamante', 14)} a cada ${horasAgora()} h que faltam (pelo menos 1 por planta); todas custam <b>${p.custoTodas}</b>` : `1 ${ico('diamante', 14)} por planta`}${p.maduros.length ? `; as ${p.maduros.length} maduras vão junto, de graça` : ''}.</p>
            <p>Você tem <b>${d}</b> ${ico('diamante', 14)}.${p.escolhidos.length && p.escolhidos.length < n ? ` Dá para <b>${p.escolhidos.length}</b>: vão as que mais demoram, e as outras continuam crescendo.` : ''}</p>
            ${p.da ? `<p class="aviso">Quer mesmo colher tudo agora? Vai gastar <b>${p.da} diamante${p.da === 1 ? '' : 's'}</b>.</p>` : `<p class="aviso">Sem diamantes para isso agora.</p>`}
            <div class="rodape-painel">
                <button type="button" class="botao creme" data-fechar>Não, deixa crescer</button>
                ${p.da ? `<button type="button" class="botao verde" data-colher-tudo-agora>Sim, gastar ${ico('diamante', 16)} ${p.da}</button>`
                    : (S.pacotes_diamantes || []).length ? `<button type="button" class="botao verde" data-ir-diamantes>${ico('diamante', 16)} Comprar diamantes</button>` : '<span></span>'}
            </div>`;
    }
    function colherTudoAgora() {
        const p = planoColherTudo();
        fecharPainel();
        if (!p.da) return;
        executar('agora', [...p.escolhidos, ...p.maduros]);   // (mais de 100 vai em lotes: emLotes)
    }

    /* ---------- fase 103: o modo gerente — todos os canteiros numa grade, com o tempo que falta ----------
       Cada quadradinho é um canteiro (na ordem da fazenda: de cima para baixo, da esquerda para a direita).
       Tocar leva a câmera até ele. Em cima, quantos estão em cada fase e as ações em lote de sempre. */
    let gerenteFiltro = 'todos';
    function htmlGerente() {
        if (!S) return '';
        const lista = (S.canteiros || []).map((c) => ({ c, i: info(c) })).sort((a, b) => a.c.y - b.c.y || a.c.x - b.c.x);
        const conta = (f) => lista.filter(f).length;
        const nPronto = conta((x) => x.i.fase === 'maduro'), nCresce = conta((x) => x.i.fase === 'crescendo');
        const nCuidar = conta((x) => x.i.probs && x.i.probs.length), nArar = conta((x) => x.i.fase === 'vazio' || x.i.fase === 'murcho'), nArado = conta((x) => x.i.fase === 'arado');
        const filtros = { todos: () => true, prontos: (x) => x.i.fase === 'maduro', crescendo: (x) => x.i.fase === 'crescendo',
                          atencao: (x) => x.i.fase === 'vazio' || x.i.fase === 'arado' || x.i.fase === 'murcho' || (x.i.probs && x.i.probs.length) };
        const abas = [['todos', `Todos ${lista.length}`], ['prontos', `Prontos ${nPronto}`], ['crescendo', `Crescendo ${nCresce}`], ['atencao', `Precisam de você ${nArar + nArado + nCuidar}`]];
        const cartoes = lista.filter(filtros[gerenteFiltro] || filtros.todos).map(({ c, i }) => {
            const prob = i.probs && i.probs.length;
            const pct = i.fase === 'maduro' ? 100 : i.fase === 'crescendo' ? Math.floor(i.prog * 100) : 0;
            const txt = i.fase === 'maduro' ? 'Pronto!' : i.fase === 'crescendo' ? fmtTempo(i.resta) : i.fase === 'vazio' ? 'Vazio' : i.fase === 'arado' ? 'Arado' : i.fase === 'murcho' ? 'Murchou' : '';
            const arte = i.k ? itemDe(i.k, 26) : A.htmlItem('canteiro', 26);
            const nome = i.k ? i.k.nome : txt;
            return `<button type="button" class="gerente-card g-${i.fase}${prob ? ' g-prob' : ''}" data-gerente-ir="${c.x},${c.y}" title="${esc(nome)}${prob ? ' · precisa de cuidado' : ''}">
                <span class="g-arte">${arte}</span><span class="g-barra"><i style="width:${pct}%"></i></span><small>${txt}</small></button>`;
        }).join('');
        const sem = culturas[semente];
        return `<div class="chips gerente-resumo">
                <span class="chip">${ico('xp', 14)} <b>${nPronto}</b> prontos</span><span class="chip"><b>${nCresce}</b> crescendo</span>
                ${nCuidar ? `<span class="chip g-alerta"><b>${nCuidar}</b> precisam de cuidado</span>` : ''}${nArar ? `<span class="chip"><b>${nArar}</b> para arar</span>` : ''}${nArado ? `<span class="chip"><b>${nArado}</b> arados vazios</span>` : ''}
            </div>
            <div class="gerente-acoes">
                <button type="button" class="botao verde" data-gerente-massa="colher"${nPronto ? '' : ' disabled'}>Colher ${nPronto || ''}</button>
                <button type="button" class="botao creme" data-gerente-massa="cuidar"${nCuidar ? '' : ' disabled'}>Cuidar ${nCuidar || ''}</button>
                <button type="button" class="botao creme" data-gerente-massa="arar"${nArar ? '' : ' disabled'}>Arar ${nArar || ''}</button>
                <button type="button" class="botao creme" data-gerente-massa="plantar"${nArado ? '' : ' disabled'}>Plantar ${sem ? itemDe(sem, 16) : ''} ${nArado || ''}</button>
            </div>
            <div class="painel-abas" role="tablist">${abas.map(([id, t]) => `<button type="button" role="tab" data-gerente-filtro="${id}" class="${gerenteFiltro === id ? 'ativa' : ''}">${t}</button>`).join('')}</div>
            ${cartoes ? `<div class="gerente-grade">${cartoes}</div>` : '<p class="vazio-msg">Nenhum canteiro aqui.</p>'}
            <p class="det">Toque num canteiro para ir até ele na fazenda.</p>`;
    }
    setInterval(() => { if (painelAtual === 'gerente' && !document.hidden) abrirPainel('gerente', true); }, 1500);

    async function acaoEmMassa(tipo) {
        if (!S) return;
        if (tipo === 'agora') return abrirPainel('colherTudo');   // colher tudo com diamantes (pergunta antes)
        if (tipo === 'colher') {
            // colhe os canteiros maduros e coleta os produtos dos animais
            const ps = posicoesOnde((c, i) => i.fase === 'maduro');
            const prontos = (S.animais || []).filter((a) => infoAnimal(a).estado === 'pronto').map((a) => a.id);
            // nada pronto, mas tem planta crescendo e diamante: pergunta se quer colher tudo agora
            if (!ps.length && !prontos.length && planoColherTudo().crescendo.length && (S.jogador.diamantes || 0) > 0) return abrirPainel('colherTudo');
            if (!ps.length && !prontos.length) return toast('Nada pronto ainda.', undefined, 'leve');
            if (ps.length) executar('colher', ps);
            if (prontos.length) {
                const r = await executarAnimal('coletar', prontos);
                if (r && r.coletado) toast(`Coletou ${r.coletado} produto(s) dos animais!`);
            }
        } else if (tipo === 'arar') {
            const ps = posicoesOnde((c, i) => i.fase === 'vazio' || i.fase === 'murcho');
            if (!ps.length) return toast('Nenhum canteiro precisa ser arado.', undefined, 'leve');
            executar('arar', ps);
        } else if (tipo === 'plantar') {
            let ps = posicoesOnde((c, i) => i.fase === 'arado');
            if (!ps.length) return toast('Nenhum canteiro arado livre.', undefined, 'leve');
            const k = validarPlantio();
            if (!k) return;
            if (!daEstacao(k)) {   // fora de época: só os canteiros da estufa
                ps = ps.filter((p) => naEstufa(canteiro(p)));
                if (!ps.length) return toast(`${esc(k.nome)} está fora de época: nenhum canteiro arado perto da estufa elétrica.`);
            }
            if (k.so_ilha) {   // fase 108: a semente da ilha só nos canteiros da ilha
                ps = ps.filter((p) => canteiro(p).y >= A.Y_ILHA);
                if (!ps.length) return toast(`${esc(k.nome)} só cresce na ilha: nenhum canteiro arado lá.`);
            }
            if (k.so_dia) {   // fase 115: a Viih só no 25/01 e até as que restam do ano
                if (!diaDaFlor(k)) return toast(S.dia_especial === 'namorados' ? ERROS.viih_limite : ERROS.so_no_dia, 'erro');
                ps = ps.slice(0, S.viih_restam || 0);
            }
            if (S.jogador.moedas < k.custo) return toast(`Faltam moedas para ${esc(k.nome.toLowerCase())}.`, 'erro');
            executar('plantar', ps, k);
        } else if (tipo === 'cuidar') {
            let algum = false, total = 0;
            for (const prob of ['erva', 'praga', 'seco']) {
                const ps = posicoesOnde((c, i) => (i.fase === 'crescendo' || i.fase === 'maduro') && c[prob]);
                if (ps.length) {
                    algum = true;
                    const r = await executar(prob, ps);
                    if (r) total += r.feitos;
                }
            }
            // alimenta os animais com fome, até onde a ração do celeiro der
            const estoque = { ...S.celeiro };
            const famintos = (S.animais || []).filter((a) => {
                const i = infoAnimal(a);
                if (i.estado !== 'fome' || !i.t) return false;
                if ((estoque[i.t.racao] || 0) < i.t.racao_qtd) return false;
                estoque[i.t.racao] -= i.t.racao_qtd;
                return true;
            }).map((a) => a.id);
            if (famintos.length) {
                algum = true;
                const r = await executarAnimal('alimentar', famintos);
                if (r && r.feitos) toast(`Alimentou ${r.feitos} animal(is).`);
            }
            if (!algum) toast('Tudo em ordem por aqui.', undefined, 'leve');
            else if (total) toast(`${spr(84, 22)} Resolveu ${total} problema(s)!`);
        }
    }

    /* ---------- Visitas aos vizinhos ---------- */
    function mostrarVisita(v) {
        if (constr.ativo) fecharConstrucao();
        visita = v;
        atualizarTerreno();
        atualizarGalinheiro();
        atualizarFeiraMapa();
        atualizarVisitante();
        // fase 126: na visita você anda com o seu boneco; o dono (se estiver jogando) aparece onde ele está
        const trocouDono = !presencaDe || presencaDe !== v.id;
        cena.definirAvatar(S.jogador.avatar);
        if (trocouDono) { cena.definirOutros([]); if (cena.chegarVisita) cena.chegarVisita(); presencaDono = null; presencaDe = v.id; setTimeout(pingPresenca, 300); }
        const va = document.getElementById('visitaAvatar');
        if (va) va.innerHTML = A.htmlAvatar(v.avatar, 28);
        offset = Date.parse(v.agora) - Date.now();
        document.body.classList.add('visitando');
        el.faixaVisita.hidden = false;
        el.visitaApelido.textContent = v.apelido;
        const vs = document.getElementById('visitaSelos');   // fase 127: os selos (fase 132: fora do nome, que encolhe com "…" no celular)
        if (vs) vs.innerHTML = htmlSelos(v.selos);
        el.visitaNivel.textContent = v.nivel;
        atualizarFaixaVisita();
        el.acoesVisita.hidden = false;
        el.acoesCasa.hidden = true;
        el.btnSemente.hidden = true;
    }

    // fase 83: na faixa da visita, a fazenda abandonada (+50%) e a sua sequência de vizinhos
    function atualizarFaixaVisita() {
        const ex = document.getElementById('visitaExtra');
        if (!ex || !visita) return;
        const sq = S && S.social && S.social.sequencia && Date.parse(S.social.sequencia.ate) > agora() ? S.social.sequencia : null;
        // fase 85: o XP de ajuda do dia (até o teto vale cheio; fase 122: depois, só as moedas). Fase 86: sem as 30 ajudas por fazenda
        const ah = S && S.social && S.social.ajuda_hoje;
        const on = { casa: 'Na fazenda agora', mar: 'Pescando no alto-mar', fora: 'Online, visitando alguém' }[presencaDono];   // fase 126
        ex.innerHTML = (on ? ` <span class="chip-online"><i></i>${on}</span>` : '')
            + (visita.abandonada ? ' <span class="chip-abandonada">Abandonada: +25% XP</span>' : '')
            + (ah ? ` <span class="chip-sequencia"${ah.xp >= ah.teto ? ' style="background:#e9c8b8;color:#5a2a1a"' : ''}>XP de ajuda hoje: ${Math.round(Math.min(100, ah.xp / Math.max(1, ah.teto) * 100))}%${ah.xp >= ah.teto ? ' (acabou: agora só moedas)' : ''}</span>` : '')
            + (sq && sq.n > 1 ? ` <span class="chip-sequencia">Sequência x${sq.n}: +${Math.round(sq.bonus * 100)}%</span>` : '');
    }
    function visitar(id) {
        fecharPainel();
        return enfileirar([], async () => {
            const v = await rpc('fazenda_visitar', { p_token: token, p_vizinho: id || null });
            const trocou = !visita || visita.id !== v.id;
            mostrarVisita(v);
            if (trocou && v.abandonada) {   // fase 83
                mostrarStatus(`<b>${esc(v.apelido)}</b> sumiu há mais de 3 dias e a roça está largada: aqui toda ajuda vale <b>+25% de XP</b>. Dá para limpar as murchas, colher para o dono, arar e até <b>plantar com o seu dinheiro</b> (Ajudar tudo faz tudo).`);
            } else if (trocou) {
                const prontos = v.canteiros.filter((c) => podePegar(c, info(c))).length;
                mostrarStatus(prontos
                    ? `<b>${esc(v.apelido)}</b> tem ${prontos} canteiro(s) maduro(s). Pegue um pouquinho… ou ajude!`
                    : `Você está na fazenda de <b>${esc(v.apelido)}</b>. Ajude com ${probsHtml(['erva', 'praga', 'seco'])} para ganhar ${ico('xp', 14)}.`);
            }
        });
    }

    // fase 92: atualiza a fazenda do vizinho que está aberta (sem passar pela fila de ações)
    async function recarregarVisita(dono) {
        try {
            const v = await rpc('fazenda_visitar', { p_token: token, p_vizinho: dono });
            if (visita && visita.id === dono) mostrarVisita(v);
        } catch { /* a próxima busca acerta */ }
    }

    /* ---------- fase 126: quem está jogando junto ----------
       A cada poucos segundos o jogo conta ao servidor onde você está (no alto-mar, ou numa fazenda: a sua ou a
       que está visitando, com o lugar do boneco) e recebe quem mais está ali: no mar, os barcos lá no fundo; na
       fazenda, os bonecos com o nome em cima. Quem fecha o jogo some em uns 25 s. Com a aba escondida, não avisa. */
    let presencaRelogio = null, presencaIndo = false, presencaPeixe = null, presencaDono = null, presencaDe = null, presencaFalhas = 0;
    let presencaOutros = [];
    const presencaVistos = new Set();
    const presencaLugar = () => (!S || !token ? null : mar ? 'mar' : visita ? visita.id : S.jogador.id);
    async function pingPresenca() {
        clearTimeout(presencaRelogio);
        if (presencaIndo) { presencaRelogio = setTimeout(pingPresenca, 1000); return; }
        const onde = presencaLugar();
        if (onde && !document.hidden && presencaFalhas < 5) {
            presencaIndo = true;
            const pos = onde !== 'mar' && cena.posicao ? cena.posicao() : null;
            try {
                const r = await rpc('fazenda_presenca', { p_token: token, p_onde: onde, p_x: pos ? pos.x : null, p_y: pos ? pos.y : null,
                    p_acao: onde === 'mar' && mar && mar.acao ? mar.acao() : null, p_peixe: presencaPeixe });
                presencaPeixe = null; presencaFalhas = 0;
                if (presencaLugar() === onde) aplicarPresenca(onde, r);
            } catch (e) {
                presencaFalhas++;   // (o banco ainda sem a fase 126, ou sem internet: tenta mais devagar e depois desiste)
            }
            presencaIndo = false;
        }
        // fase 128: menos vezes (no mar 6 s, na visita 8 s, em casa com visita 10 s e sozinho 30 s)
        const espera = presencaFalhas ? 60000 : onde === 'mar' ? 6000 : visita ? 8000 : presencaOutros.length ? 10000 : 30000;
        presencaRelogio = setTimeout(pingPresenca, espera);
    }
    function aplicarPresenca(onde, r) {
        presencaOutros = (r && r.outros) || [];
        if (onde === 'mar') { if (mar && mar.definirOutros) mar.definirOutros(presencaOutros); return; }
        cena.definirOutros(presencaOutros);
        if (visita) {
            const antes = presencaDono;
            presencaDono = r.dono || null;
            if (antes !== presencaDono) atualizarFaixaVisita();
            return;
        }
        // na sua fazenda: avisa quem acabou de chegar
        for (const o of presencaOutros) {
            if (presencaVistos.has(o.id)) continue;
            presencaVistos.add(o.id);
            toast(`${A.htmlAvatar(o.avatar, 22)} <b>${esc(o.apelido)}</b> está visitando a sua fazenda agora!`);
        }
        for (const id of [...presencaVistos]) if (!presencaOutros.some((o) => o.id === id)) presencaVistos.delete(id);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden && S) setTimeout(pingPresenca, 200); });

    function voltarCasa() {
        visita = null;
        atualizarTerreno();
        atualizarGalinheiro();
        atualizarFeiraMapa();
        if (S) cena.definirAvatar(S.jogador.avatar);
        cena.definirOutros([]); presencaDono = null; presencaDe = null; setTimeout(pingPresenca, 300);   // fase 126
        document.body.classList.remove('visitando');
        el.faixaVisita.hidden = true;
        el.acoesVisita.hidden = true;
        el.acoesCasa.hidden = false;
        el.btnSemente.hidden = false;
        mostrarStatus('De volta à sua fazenda.');
        cena.voltarParaCasa();
        recarregar();
    }

    function executarVisita(acao, posicoes) {
        const dono = visita.id;
        return enfileirar(posicoes, async () => {
            let r;
            try {
                r = await emLotes(posicoes, LOTE_CANTEIROS, (lote) => rpc('fazenda_acao_vizinho', {
                    p_token: token, p_vizinho: dono, p_acao: acao, p_posicoes: lote
                }));
            } catch (e) {
                // fase 92: o canteiro mostrava erva/praga/seca, mas os ajudantes ou as máquinas do vizinho já
                // tinham cuidado dele: diz isso e atualiza a fazenda do vizinho na hora
                if (e.code === 'nada_a_fazer' && acao === 'ajudar') {
                    recarregarVisita(dono);
                    throw Object.assign(new Error('Esse canteiro já foi cuidado (pelos ajudantes ou pelas máquinas do vizinho). A fazenda dele foi atualizada.'), { code: e.code });
                }
                throw e;
            }
            if (posicoes.length > 1 && !r.feitos && r.erros && Object.keys(r.erros).length) toast('Nada feito: ' + motivoErros(r.erros), 'erro');
            const pegando = acao === 'pegar' || acao === 'pegar_luva';   // fase 66: com a luva é pegar também
            if (r.feitos) som.tocar(pegando ? 'colher' : 'cuidar');
            if (acao === 'pegar_luva' && r.feitos) toast(`${itemDe(culturas.luva_perks || { id: 'luva_perks' }, 18)} Levou ${r.feitos === 1 ? 'a muda inteira' : `${r.feitos} mudas inteiras`} com a luva do Perks!`);
            Object.entries(r.resultado).forEach(([pos, qtd], n) => {
                const c = canteiro(Number(pos));
                const k = c && culturas[c.cultura];
                flutuar(Number(pos), pegando
                    ? `+${qtd} ${k ? itemDe(k, 20) : ''}`
                    : acao === 'salvar' ? `Salvou! ${qtd ? `+${qtd} ${ico('xp', 16)}` : ''}`
                    : acao === 'colher' ? `Pro dono!${qtd ? ` +${qtd} ${ico('xp', 16)}` : ''}`   // (fase 86: 0 = o canteiro já deu XP hoje)
                    : acao.startsWith('plantar') ? `Plantou!${qtd ? ` +${qtd} ${ico('xp', 16)}` : ''}`
                    : qtd ? `+${qtd} ${ico('xp', 16)}` : `${ico('coracao', 16)}`, n * 70);   // (fase 48: o XP de ajudar vem do servidor)
            });
            aplicarEstado(r.estado);
            if (visita && visita.id === dono) mostrarVisita(r.vizinho);
            if (posicoes.length > 1 && r.feitos) {
                const total = Object.values(r.resultado).reduce((a, b) => a + b, 0);
                toast(pegando
                    ? `${ico('mao', 18)} Pegou ${total} itens de ${r.feitos} canteiro(s)!`
                    : acao === 'salvar'
                    ? `${ico('coracao', 16)} Salvou ${r.feitos} planta(s) murcha(s) do vizinho: +${total} ${ico('xp', 14)}`
                    : acao === 'limpar' ? `${ico('coracao', 16)} Limpou ${r.feitos} planta(s) murcha(s): +${total} ${ico('xp', 14)}`
                    : acao === 'arar' ? `${ico('coracao', 16)} Arou ${r.feitos} canteiro(s) do vizinho: +${total} ${ico('xp', 14)}`
                    : acao === 'colher' ? `${ico('coracao', 16)} Colheu ${r.feitos} canteiro(s) para o dono: +${total} ${ico('xp', 14)}`
                    : acao.startsWith('plantar') ? `${ico('coracao', 16)} Plantou ${r.feitos} canteiro(s) na fazenda abandonada: +${total} ${ico('xp', 14)}`
                    : `${ico('coracao', 16)} Ajudou em ${r.feitos} canteiro(s) do vizinho: +${total} ${ico('xp', 14)}`);
            } else if (posicoes.length === 1) {
                descrever(posicoes[0]);
            }
            return r;
        });
    }

    // fase 86: o Ajudar tudo numa chamada só (eram até 8, cada uma com o estado inteiro: o servidor travava)
    const TEXTO_AJUDA = {
        ajudar: (n) => `cuidou de ${n} canteiro(s)`, colher: (n) => `colheu ${n} para o dono`,
        salvar: (n) => `salvou ${n} murcha(s)`, limpar: (n) => `limpou ${n} murcha(s)`, arar: (n) => `arou ${n}`,
        plantar: (n) => `plantou ${n}`, bicho: (n) => `deu ração a ${n} bicho(s)`, coleta: (n) => `coletou de ${n} bicho(s)`
    };
    function ajudarTudoVizinho(lista) {
        const dono = visita.id;
        const posicoes = ['ajudar', 'colher', 'salvar', 'limpar', 'arar', 'plantar'].flatMap((a) => lista[a] || []);
        return enfileirar(posicoes, async () => {
            const r = await rpc('fazenda_ajudar_tudo', { p_token: token, p_vizinho: dono, p_lista: lista });
            const feitos = Object.keys(TEXTO_AJUDA).filter((a) => r.feitos && r.feitos[a]).map((a) => [a, r.feitos[a]]);
            if (feitos.length) som.tocar('cuidar');
            let n = 0, semXp = 0;
            Object.entries(r.resultado || {}).forEach(([acao, porPos]) => {
                if (acao === 'bicho' || acao === 'coleta') return;
                Object.entries(porPos).forEach(([pos, xp]) => {
                    if (!xp && acao !== 'salvar') semXp++;
                    flutuar(Number(pos), acao === 'colher' ? `Pro dono!${xp ? ` +${xp} ${ico('xp', 16)}` : ''}`
                        : acao === 'plantar' ? `Plantou!${xp ? ` +${xp} ${ico('xp', 16)}` : ''}`
                        : xp ? `+${xp} ${ico('xp', 16)}` : ico('coracao', 16), Math.min(n++, 40) * 50);
                });
            });
            const total = Object.values(r.xp || {}).reduce((a, b) => a + b, 0);
            if (feitos.length) {
                toast(`${ico('coracao', 16)} No vizinho: ${feitos.map(([a, q]) => TEXTO_AJUDA[a](q)).join(', ')}. +${total} ${ico('xp', 14)}`
                    + (semXp ? ` (${semXp} canteiro(s) já tinham dado XP hoje)` : ''));
            } else if (r.erros && Object.keys(r.erros).length) {
                toast('Não deu para ajudar: ' + motivoErros(r.erros), undefined, 'leve');   // fase 92
            } else {
                toast('Não deu para ajudar agora: a fazenda do vizinho mudou. Tente de novo.', undefined, 'leve');
            }
            aplicarEstado(r.estado);
            if (visita && visita.id === dono) mostrarVisita(r.vizinho);
            return r;
        });
    }

    // fase 83: coleta o produto pronto dos bichos do vizinho (vai para o celeiro dele; você ganha o XP da ajuda)
    function coletarBichosVizinho(ids) {
        const dono = visita.id;
        return enfileirar([], async () => {
            const r = await rpc('fazenda_vizinho_coletar', { p_token: token, p_vizinho: dono, p_animais: ids });
            if (r.feitos) {
                som.tocar('colher');
                toast(`${ico('coracao', 16)} Coletou o produto de ${r.feitos} bicho(s) para o vizinho: +${r.xp} ${ico('xp', 14)}`);
            }
            aplicarEstado(r.estado);
            if (visita && visita.id === dono) mostrarVisita(r.vizinho);
        });
    }
    // fase 48: o visitante dá ração aos bichos com fome (fase 83: a ração sai do SEU celeiro, sem limite)
    function alimentarBichosVizinho(ids) {
        const dono = visita.id;
        return enfileirar([], async () => {
            const r = await rpc('fazenda_vizinho_bicho', { p_token: token, p_vizinho: dono, p_animais: ids });
            if (r.feitos) {
                som.tocar('cuidar');
                toast(`${ico('coracao', 16)} Deu ração a ${r.feitos} bicho(s) do vizinho: +${r.xp} ${ico('xp', 14)}`);
            }
            aplicarEstado(r.estado);
            if (visita && visita.id === dono) mostrarVisita(r.vizinho);
        });
    }

    async function acaoVisitaEmMassa(tipo) {
        if (tipo === 'casa') return voltarCasa();
        if (tipo === 'outro') return visitar(null);
        if (!visita) return;
        const ps = visita.canteiros.filter((c) => {
            const i = info(c);
            return tipo === 'pegar' ? podePegar(c, i) : (i.fase === 'crescendo' || i.fase === 'maduro') && i.probs.length > 0;
        }).map((c) => c.posicao);
        if (tipo === 'ajudar') {   // fase 48: ajudar tudo também salva as murchas do dia (até 2) e dá ração aos bichos
            const salvos = visita.salvos_hoje != null ? visita.salvos_hoje : (visita.pode_salvar ? 0 : 2);
            const vagasSalvar = Math.max(0, 2 - salvos);
            const murchas = vagasSalvar > 0 && visita.pode_salvar !== false ? visita.canteiros.filter((c) => info(c).fase === 'murcho').slice(0, vagasSalvar) : [];
            // fase 83: a ração sai do seu celeiro (só os que você tem ração para dar) e os prontos você coleta para o dono
            const sobra = {};
            const famintos = (visita.animais || []).filter((a) => {
                const t = infoAnimal(a).t;
                if (infoAnimal(a).estado !== 'fome' || !t) return false;
                const livre = (sobra[t.racao] != null ? sobra[t.racao] : livreFeira(t.racao));
                if (livre < t.racao_qtd) return false;
                sobra[t.racao] = livre - t.racao_qtd;
                return true;
            }).map((a) => a.id);
            const prontos = (visita.animais || []).filter((a) => infoAnimal(a).estado === 'pronto').map((a) => a.id);
            const nova = 'abandonada' in visita;   // (o servidor já tem a fase 83)
            const outras = new Set(murchas.map((c) => c.posicao));
            const limpar = nova ? visita.canteiros.filter((c) => info(c).fase === 'murcho' && !outras.has(c.posicao)).slice(0, Math.max(0, 2 - (visita.limpos_hoje || 0))) : [];
            const colher = nova ? visita.canteiros.filter((c) => info(c).fase === 'maduro').map((c) => c.posicao) : [];
            const arar = nova ? visita.canteiros.filter((c) => info(c).fase === 'vazio').map((c) => c.posicao) : [];
            const k = nova && visita.abandonada ? sementeVizinho() : null;
            let plantar = k ? visita.canteiros.filter((c) => info(c).fase === 'arado').map((c) => c.posicao) : [];
            if (k) plantar = plantar.slice(0, Math.floor(S.jogador.moedas / Math.max(1, k.custo)));
            if (!ps.length && !murchas.length && !famintos.length && !prontos.length && !limpar.length && !colher.length && !arar.length && !plantar.length) {
                return toast('A fazenda do vizinho está em ordem.', undefined, 'leve');
            }
            if (plantar.length && !await perguntar(`Plantar ${plantar.length} canteiro(s) de ${k.nome.toLowerCase()} com o seu dinheiro (${moeda(plantar.length * k.custo).replace(/<[^>]+>/g, '')} moedas)? Cada um vale 2 ajudas de XP.`, 'Plantar', 'Não plantar')) plantar = [];
            // fase 86: tudo numa chamada só (o servidor faz na mesma ordem de antes)
            const lista = {};
            if (ps.length) lista.ajudar = ps;
            if (colher.length) lista.colher = colher;
            if (murchas.length) lista.salvar = murchas.map((c) => c.posicao);
            if (limpar.length) lista.limpar = limpar.map((c) => c.posicao);
            if (arar.length) lista.arar = arar;
            if (plantar.length) { lista.plantar = plantar; lista.semente = k.id; }
            if (famintos.length) lista.bicho = famintos;
            if (prontos.length) lista.coleta = prontos;
            if (Object.keys(lista).length) ajudarTudoVizinho(lista);
            return;
        }
        // fase 66: os canteiros com alarme, se tiver luva do Perks (pergunta antes de gastar)
        const comAlarme = tipo === 'pegar' ? visita.canteiros.filter((c) => podeLuva(c, info(c))).map((c) => c.posicao) : [];
        const usar = comAlarme.length && await perguntar(`${comAlarme.length} canteiro(s) com alarme. Usar ${Math.min(comAlarme.length, luvas())} luva(s) do Perks para levar essas mudas inteiras? (você tem ${luvas()})`)
            ? comAlarme.slice(0, luvas()) : [];
        if (!ps.length && !usar.length) return toast('Nada pra pegar aqui agora.', undefined, 'leve');
        if (ps.length) executarVisita(tipo, ps);
        if (usar.length) executarVisita('pegar_luva', usar);
    }

    // Uma busca de cada vez (com o servidor lento elas se acumulavam) e, com ele falhando, cada vez
    // mais devagar; parada há 5 min, a aba busca de 5 em 5 min (mexeu, volta ao normal na hora).
    let buscando = false, buscasFalhas = 0, mexeuEm = Date.now();
    function intervaloBusca() {
        const base = Date.now() - mexeuEm > 5 * 60000 ? POLL_PARADO_MS : POLL_MS;
        return base * 2 ** Math.min(buscasFalhas, 3);
    }
    ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => { mexeuEm = Date.now(); }, { passive: true }));
    async function recarregar() {
        if (!token || pendentes || buscando) return;
        buscando = true;
        const acoesAntes = acoesFeitas;
        try {
            // fase 86: visitando, só a fazenda do vizinho (as ações já trazem o seu estado; ao voltar, busca tudo)
            if (visita) {
                const v = await rpc('fazenda_visitar', { p_token: token, p_vizinho: visita.id });
                if (acoesFeitas !== acoesAntes || !visita) return;
                mostrarVisita(v);
                buscasFalhas = 0;
                return;
            }
            const estado = await rpc('fazenda_carregar', { p_token: token, p_cat: versaoCatalogos() });
            if (acoesFeitas !== acoesAntes) return;   // fase 56: chegou depois de uma ação: é de antes dela
            aplicarEstado(estado);
            buscasFalhas = 0;
        } catch (e) {
            if (saiuDoJogo(e)) tratarErro(e);
            else if (e.code === 'vizinho_invalido') voltarCasa();
            else buscasFalhas++;
        } finally {
            buscando = false;
        }
    }

    /* ---------- Painéis ---------- */
    /* ---------- Instalar como app (assets/app/instalar.js) ---------- */
    const instalador = window.INSTALAR;
    function htmlInstalar() {
        if (!instalador || instalador.estado() === 'instalado') return '';
        return `<h3 class="secao-titulo">Jogar como app</h3>
                <p>Instale a fazenda: ela ganha um ícone na tela inicial e abre em tela cheia, sem a barra do navegador.</p>
                <p><button type="button" class="botao verde" data-instalar>${spr(109, 22)} Instalar a fazenda</button></p>
                <p class="aviso" data-instalar-dica hidden></p>`;
    }
    if (instalador) instalador.aoMudar(() => { if (painelAtual === 'conta') abrirPainel('conta', true); });

    // as abas do painel (loja, feira...) ficam presas logo abaixo do título enquanto a lista rola
    if (window.ResizeObserver) {
        const cab = el.painelTitulo.closest('header');
        new ResizeObserver(() => cab.parentElement.style.setProperty('--abas-topo', `${Math.max(0, cab.offsetHeight - 20)}px`)).observe(cab);
    }
    function abrirPainel(nome, soAtualizar, boasVindas) {
        if (!soAtualizar) ultimoFoco = document.activeElement;
        painelAtual = nome;
        const corpo = el.painelCorpo;
        if (nome === 'loja') {
            if (!soAtualizar) tutorialEvento('loja');
            el.painelTitulo.innerHTML = `${spr(9, 32)} Loja`;
            const abas = `<div class="painel-abas" role="tablist">
                ${[['sementes', 'Sementes'], ['animais', 'Animais'], ['ajudantes', 'Ajudantes'], ['terrenos', 'Terrenos'], ['melhorias', 'Melhorias'], ['baus', 'Baús'], ['diamantes', 'Diamantes']].map(([id, txt]) =>
                    `<button type="button" role="tab" data-aba-loja="${id}" class="${abaLoja === id ? 'ativa' : ''}">${txt}${abaLoja === id ? '' : novos.ponto('loja', id)}</button>`).join('')}
            </div>`;
            if (abaLoja === 'animais') corpo.innerHTML = abas + htmlLojaAnimais();
            else if (abaLoja === 'terrenos') corpo.innerHTML = abas + htmlLojaTerrenos();
            else if (abaLoja === 'melhorias') corpo.innerHTML = abas + htmlLojaMelhorias();
            else if (abaLoja === 'ajudantes') corpo.innerHTML = abas + htmlLojaAjudantes();
            else if (abaLoja === 'diamantes') corpo.innerHTML = abas + htmlLojaDiamantes();
            else if (abaLoja === 'baus') corpo.innerHTML = abas + htmlLojaBaus();
            else corpo.innerHTML = abas + htmlLojaSementes();
            novos.contadores();
        } else if (nome === 'missoes') {
            el.painelTitulo.innerHTML = `${ico('missao', 26)} Missões do dia`;
            corpo.innerHTML = htmlMissoes();
        } else if (nome === 'celeiro') {
            el.painelTitulo.innerHTML = `${spr(11, 32)} Celeiro`;
            // o que tem no celeiro + a ração dos seus animais (mesmo zerada, para dar para reservar antes)
            const todos = S.culturas.filter((k) => S.celeiro[k.id] > 0 || quemCome(k.id));
            // produtos finais = o que sai das oficinas (salada, queijo, bolo...)
            const finais = new Set(produtosFinais());
            const nFinais = todos.filter((k) => finais.has(k.id) && S.celeiro[k.id] > 0).length;
            const abas = `<div class="painel-abas" role="tablist">
                <button type="button" role="tab" data-aba-celeiro="tudo" class="${abaCeleiro === 'tudo' ? 'ativa' : ''}">Tudo</button>
                <button type="button" role="tab" data-aba-celeiro="finais" class="${abaCeleiro === 'finais' ? 'ativa' : ''}">Produtos finais${nFinais ? ` (${nFinais})` : ''}</button>
            </div>`;
            const soFinais = abaCeleiro === 'finais';
            const itens = soFinais ? todos.filter((k) => finais.has(k.id)) : todos;
            if (!todos.some((k) => S.celeiro[k.id] > 0)) {
                corpo.innerHTML = `<p class="vazio-msg">${spr(76, 48)}<br>Seu celeiro está vazio.<br>Colha algo e volte aqui para vender!</p>`;
            } else if (!itens.some((k) => S.celeiro[k.id] > 0)) {
                corpo.innerHTML = abas + `<p class="vazio-msg">${spr(76, 48)}<br>Nenhum produto final no celeiro.<br>As oficinas transformam a colheita em salada, queijo, bolo, geleia...</p>`;
            } else {
                const bonusVenda = S.jogador.bonus_venda || 0;
                const livreDe = (k) => Math.max(0, naCeleiro(k.id) - reservaDe(k.id));
                const pede = pedidoNavio();   // fase 109
                const vende = itens.filter((k) => k.tipo !== 'raro' && !k.so_dia);   // fase 60: material raro só vende na feira (fase 115: a Viih vira diamante)
                const cofre = extraCofrinho(vende.map((k) => [k, livreDe(k)]));   // fase 93
                const total = Math.floor(vende.reduce((a, k) => a + livreDe(k) * k.venda, 0) * (100 + bonusVenda) / 100) + cofre;
                const xpTotal = Math.floor(vende.reduce((a, k) => a + livreDe(k) * k.venda * xpVendaDe(k), 0) / XP_VENDA);
                corpo.innerHTML = abas + htmlBonusLigados() + '<div class="lista">' + itens.map((k) => {
                    const livre = livreDe(k), come = quemCome(k.id);
                    if (k.tipo === 'raro') return htmlRaroCeleiro(k, pede[k.id]);
                    if (k.so_dia) return htmlFlorCeleiro(k);   // fase 115
                    return `<div class="item">
                        <span class="ico">${spr(A.cultura(k.id).item, 44)}</span>
                        <span>
                            <span class="nome">${esc(k.nome)} × ${naCeleiro(k.id)}</span>
                            <span class="det"><span>${moeda(k.venda)} cada</span><span>${!reservaDe(k.id) ? `total ${moeda(livre * k.venda)}` : livre ? `vende ${livre}: ${moeda(livre * k.venda)}` : 'tudo guardado'}</span></span>
                            ${k.tipo === 'cultura' ? `<span class="conta-semente">1 semente (${moeda(k.custo)}) rende ${k.rendimento} = ${moeda(k.rendimento * k.venda)}</span>` : ''}
                            ${come ? htmlReserva(k, come) : ''}
                            ${!come && ehPecaPier(k.id) && !(S.pier && S.pier.pronto) ? htmlGuardarPier(k) : !come && pede[k.id] ? htmlGuardarNavio(k, pede[k.id]) : ''}
                        </span>
                        <button type="button" class="botao pequeno verde" data-vender="${esc(k.id)}"${livre ? '' : ' disabled'}>${livre || !naCeleiro(k.id) ? 'Vender' : 'Guardado'}</button>
                    </div>`;
                }).join('') + `</div>
                    <div class="rodape-painel">
                        <span class="preco">Valor total: ${ico('moeda', 16)} ${total}${bonusVenda || cofre ? ` <small class="bonus-txt">(${[bonusVenda && `+${bonusVenda}% de bônus`, cofre && `+${cofre} do cofrinho`].filter(Boolean).join(' e ')})</small>` : ''}${xpTotal ? ` · +${xpTotal} ${ico('xp', 14)}` : ''}</span>
                        <button type="button" class="botao verde" data-vender="${soFinais ? 'finais' : '*'}"${total ? '' : ' disabled'}>${soFinais ? 'Vender produtos finais' : 'Vender tudo'}</button>
                    </div>`;
            }
        } else if (nome === 'feira') {
            el.painelTitulo.innerHTML = `${ico('moeda', 26)} Feira`;
            corpo.innerHTML = htmlFeira();
            if (abaFeira === 'comprar' && !soAtualizar) carregarFeira();
        } else if (nome === 'admin') {
            el.painelTitulo.innerHTML = `${ico('escudo', 26)} Admin`;
            corpo.innerHTML = htmlAdmin();
            if (!soAtualizar) carregarAdmin();
        } else if (nome === 'metas') {
            el.painelTitulo.innerHTML = `${ico('medalha', 26)} Metas de nível`;
            corpo.innerHTML = htmlMetas();
        } else if (nome === 'colherTudo') {
            el.painelTitulo.innerHTML = `${ico('diamante', 26)} Colher tudo agora?`;
            corpo.innerHTML = htmlColherTudo();
        } else if (nome === 'canteiro') {
            const c = canteiro(menuCanteiro), i = info(c);
            const diam = S.jogador.diamantes || 0;
            el.painelTitulo.innerHTML = i.k ? `${itemDe(i.k, 32)} ${esc(i.k.nome)}` : 'Canteiro';
            if (i.fase === 'crescendo') {
                const troca = sementeParaTrocar(c), pa = precoAgora(i);
                corpo.innerHTML = `
                    <div data-canteiro-agora>${htmlCanteiroAgora(i)}</div>
                    <div class="menu-canteiro">
                        <button type="button" class="botao verde" data-canteiro="agora"${diam < pa ? ' disabled' : ''}>${ico('diamante', 18)} Colher agora · ${pa} diamante${pa === 1 ? '' : 's'}</button>
                        ${planoColherTudo().crescendo.length > 1 ? `<button type="button" class="botao creme" data-colher-tudo${diam < 1 ? ' disabled' : ''}>${ico('diamante', 18)} Colher todas as ${planoColherTudo().crescendo.length} crescendo</button>` : ''}
                        <p class="aviso">Fica pronta na hora, sem erva, praga ou seca, e já vai para o celeiro${horasAgora() ? `: 1 ${ico('diamante', 14)} a cada ${horasAgora()} h que faltam` : ''}. Você tem <b>${diam}</b> ${ico('diamante', 14)} e ganha 5 a cada nível.</p>
                        ${diam < 1 && (S.pacotes_diamantes || []).length ? `<button type="button" class="botao creme" data-ir-diamantes>${ico('diamante', 18)} Comprar diamantes</button>` : ''}
                        ${troca ? `<button type="button" class="botao creme" data-canteiro="trocar">Arrancar e plantar ${itemDe(troca, 18)} ${esc(troca.nome.toLowerCase())} (${moeda(troca.custo)})</button>` : ''}
                        <button type="button" class="botao creme" data-canteiro="arrancar">Arrancar (a planta se perde)</button>
                    </div>`;
            } else if (i.fase === 'murcho') {
                const n = S.canteiros.filter((x) => info(x).fase === 'murcho').length;
                const pq = S.murchas && S.murchas.canteiros && S.murchas.canteiros[String(c.posicao)];   // fase 66: o motivo
                corpo.innerHTML = `${pq ? `<p class="aviso"><b>Por que murchou:</b> ${textoMurcha(pq.motivo, pq.detalhe)} ${DICA_MURCHA[pq.motivo] || ''}</p>` : ''}
                    <p>${esc(i.k.nome)} murchou${n > 1 ? ` (e mais ${n - 1} murcha${n > 2 ? 's' : ''})` : ''}. Com ${precoMurchas(n)} ${ico('diamante', 14)} ${n > 1 ? `as ${n} voltam` : 'ela volta'} madura${n > 1 ? 's' : ''}, sem erva, praga ou seca, pronta${n > 1 ? 's' : ''} para colher${lojaD() && lojaD().murchas && lojaD().murchas.por ? ` (1 ${ico('diamante', 14)} a cada ${lojaD().murchas.por} plantas)` : ''}.</p>
                    <div class="menu-canteiro">
                        ${botaoDiamante('murchas', precoMurchas(n), n > 1 ? `Salvar as ${n} murchas` : 'Salvar a murcha')}
                        <button type="button" class="botao creme" data-canteiro="arar">Arar (a planta se perde)</button>
                    </div>`;
            } else if (i.fase === 'maduro') {
                corpo.innerHTML = `<p>${esc(i.k.nome)} pronto para colher!</p>
                    <div class="rodape-painel"><span></span><button type="button" class="botao verde" data-canteiro="colher">Colher</button></div>`;
            } else {
                corpo.innerHTML = '<p>Esse canteiro não tem nada crescendo agora.</p>';
            }
        } else if (nome === 'produtorAgora') {   // fase 126
            const c = produtorAberto && (S.construcoes || []).find((k) => k.x === produtorAberto.x && k.y === produtorAberto.y);
            const p = c && infoProducao(c), diam = S.jogador.diamantes || 0;
            el.painelTitulo.innerHTML = p ? `${A.htmlItem(c.tipo, 32)} ${esc(p.it.nome)}` : 'Pomar';
            if (!p || p.falta <= 0) corpo.innerHTML = `<p>${p ? 'Pronto para colher: toque no pé.' : 'Esse pé não está mais aqui.'}</p>`;
            else {
                const pa = precoAgoraMs(p.falta), prog = Math.max(0, Math.min(1, 1 - p.falta / (p.it.produz_seg * 1000)));
                corpo.innerHTML = `
                    <span class="barra-prog"><i style="width:${Math.round(prog * 100)}%"></i></span>
                    <p class="canteiro-falta">${p.it.produz_qtd ? `${p.it.produz_qtd}× ` : ''}${itemDe(p.produto, 18)} ${esc((p.produto.nome || '').toLowerCase())} · pronto em <b>${fmtTempo(p.falta)}</b></p>
                    <div class="menu-canteiro">
                        <button type="button" class="botao verde" data-produtor-agora${diam < pa ? ' disabled' : ''}>${ico('diamante', 18)} Colher já · ${pa} diamante${pa === 1 ? '' : 's'}</button>
                        <p class="aviso">As frutas ficam prontas na hora e vão para o celeiro${horasAgora() ? `: 1 ${ico('diamante', 14)} a cada ${horasAgora()} h que faltam` : ''}. Você tem <b>${diam}</b> ${ico('diamante', 14)}.</p>
                        ${diam < pa && (S.pacotes_diamantes || []).length ? `<button type="button" class="botao creme" data-ir-diamantes>${ico('diamante', 18)} Comprar diamantes</button>` : ''}
                    </div>`;
            }
        } else if (nome === 'bichoAgora') {   // fase 126
            const a = (S.animais || []).find((x) => x.id === bichoAberto), i = a && infoAnimal(a), diam = S.jogador.diamantes || 0;
            const t = a && tipoAnimal(a.tipo), produto = t && culturas[t.produto];
            el.painelTitulo.innerHTML = a ? `${spr(A.ANIMAL[a.tipo], 32)} ${esc(t ? t.nome : a.tipo)}` : 'Bicho';
            if (!i || i.estado !== 'produzindo') corpo.innerHTML = `<p>${i && i.estado === 'pronto' ? 'Pronto: toque no bicho para coletar.' : 'Esse bicho não está produzindo agora.'}</p>`;
            else {
                const pa = precoAgoraMs(i.resta), todos = bichosProduzindo(), total = todos.reduce((s2, x) => s2 + precoAgoraMs(x.i.resta), 0);
                corpo.innerHTML = `
                    <span class="barra-prog"><i style="width:${Math.round((i.prog || 0) * 100)}%"></i></span>
                    <p class="canteiro-falta">${produto ? `${itemDe(produto, 18)} ${esc(produto.nome.toLowerCase())}` : ''} · pronto em <b>${fmtTempo(i.resta)}</b></p>
                    <div class="menu-canteiro">
                        <button type="button" class="botao verde" data-bicho-agora="um"${diam < pa ? ' disabled' : ''}>${ico('diamante', 18)} Coletar já · ${pa} diamante${pa === 1 ? '' : 's'}</button>
                        ${todos.length > 1 ? `<button type="button" class="botao creme" data-bicho-agora="todos"${diam < total ? ' disabled' : ''}>${ico('diamante', 18)} Coletar já os ${todos.length} bichos produzindo · ${total} diamantes</button>` : ''}
                        <p class="aviso">O que o bicho está produzindo fica pronto na hora e vai para o celeiro${horasAgora() ? `: 1 ${ico('diamante', 14)} a cada ${horasAgora()} h que faltam (no mínimo 1 por bicho)` : ''}. Você tem <b>${diam}</b> ${ico('diamante', 14)}.</p>
                        ${diam < pa && (S.pacotes_diamantes || []).length ? `<button type="button" class="botao creme" data-ir-diamantes>${ico('diamante', 18)} Comprar diamantes</button>` : ''}
                    </div>`;
            }
        } else if (nome === 'conta') {
            el.painelTitulo.innerHTML = boasVindas ? `${spr(83, 32)} Bem-vindo(a) à fazenda!` : `${A.htmlAvatar(S.jogador.avatar, 32)} Perfil`;
            const codigo = store.get(LS.codigo);
            const minhas = (S.conquistas || []).map((c) => c.id);
            corpo.innerHTML = `
                <div class="perfil-avatar">
                    ${A.htmlAvatar(S.jogador.avatar, 64)}
                    <div>
                        <p>Fazendeiro(a): <b>${esc(S.jogador.apelido)}</b>${htmlSelos(S.jogador.selos)} · Nível ${S.jogador.nivel}${S.criado_em ? ` · desde ${desde(S.criado_em)}` : ''}</p>
                        <button type="button" class="botao pequeno verde" data-avatar-editar>Personalizar avatar</button>
                        ${boasVindas ? '' : `<button type="button" class="botao pequeno creme" data-trocar-nome>Trocar nome · ${ico('diamante', 12)} ${APELIDO_PRECO}</button>`}
                        ${trocandoNome ? `<span class="trocar-nome"><input id="novoApelido" type="text" maxlength="20" autocomplete="off" value="${esc(S.jogador.apelido)}" aria-label="Novo nome">
                            <button type="button" class="botao pequeno verde" data-trocar-nome-ok>Trocar por ${ico('diamante', 12)} ${APELIDO_PRECO}</button></span>` : ''}
                    </div>
                </div>
                ${boasVindas ? '' : `<p><button type="button" class="botao pequeno creme" data-painel-ir="niveis">${ico('xp', 14)} Ver o caminho dos níveis</button></p>
                <p>${spr(83, 18)} Beleza da fazenda: <b>${S.jogador.beleza || 0}</b> · bônus nas vendas: <b>+${S.jogador.bonus_venda || 0}%</b> <small>(+1% a cada 5 de beleza, até 70%; o caixote dá +10)</small>${S.jogador.nivel <= 33 ? ` <small>(com a ajuda de +${Math.max(0, Math.min(50, 50 - 10 * (S.jogador.nivel - 29)))}% para quem está até o nível 29, que cai 10 por nível do 30 ao 34)</small>` : ''}</p>`}
                ${boasVindas ? '' : `
                <h3 class="secao-titulo">Conquistas (${minhas.length}/${(S.conquistas_tipos || []).length})</h3>
                ${htmlConquistas(minhas)}
                <h3 class="secao-titulo">Evento da semana</h3>
                ${htmlTrofeus(S.evento && S.evento.trofeus)}
                <h3 class="secao-titulo">Seus números</h3>
                ${htmlEstatisticas(S.estatisticas)}`}
                <h3 class="secao-titulo">Código de recuperação</h3>
                ${codigo ? `<div class="codigo-box"><code>${esc(codigo)}</code><button type="button" class="botao pequeno creme" data-copiar>Copiar</button></div>` : '<p class="aviso">O código não está salvo neste aparelho. Se você anotou, ele continua valendo.</p>'}
                <p class="aviso">Guarde esse código: ${GOOGLE_CLIENT_ID ? 'com ele, ou com a conta Google aqui embaixo, você abre' : 'é o único jeito de abrir'} sua fazenda em outro aparelho ou se o navegador for limpo.</p>
                ${htmlGoogle()}
                ${htmlInstalar()}
                ${boasVindas ? '' : htmlAvisos()}
                ${boasVindas ? '' : htmlConvite()}
                ${boasVindas ? `<p class="aviso">${ico('ajuda', 14)} Ficou com dúvida? No menu tem <b>Ajuda</b>, com tudo o que dá para fazer na fazenda.</p>` : ''}
                <p class="aviso"><a href="privacidade.html" target="_blank" rel="noopener">Política de privacidade</a>: o que a fazenda guarda e como funcionam os anúncios.</p>
                <div class="rodape-painel">
                    ${boasVindas
                        ? '<span></span><button type="button" class="botao verde" data-fechar>Começar a jogar</button>'
                        : `<button type="button" class="botao creme" data-painel-ir="ajuda">${ico('ajuda', 16)} Como jogar</button>
                    <button type="button" class="botao creme" data-painel-ir="som">${ico('som', 16)} Som e Música</button>
                    <a class="botao creme" href="indexversao2.html">Voltar ao portfólio</a>
                    <button type="button" class="botao vermelho" data-sair>Sair desta fazenda</button>`}
                </div>`;
            botaoGoogle(corpo.querySelector('[data-google-botao]'), 'ligar');
        } else if (nome === 'pier') {   // fase 61
            el.painelTitulo.innerHTML = `${itemDe(culturas.ancora || { id: 'ancora' }, 30)} Píer`;
            corpo.innerHTML = htmlPier();
        } else if (nome === 'invasao') {   // fase 94: a Invasão de Varginha
            el.painelTitulo.innerHTML = `${ico('et', 28)} ${esc((regrasInvasao() && regrasInvasao().nome) || 'Invasão de Varginha')}`;
            corpo.innerHTML = htmlInvasao();
            if (!soAtualizar) carregarInvasao();
        } else if (nome === 'invasaoArmas') {
            el.painelTitulo.innerHTML = `${ico('forcado', 26)} Armas contra os ETs`;
            corpo.innerHTML = htmlInvasaoArmas();
        } else if (nome === 'invasaoPremio') {
            el.painelTitulo.innerHTML = `${ico('et', 28)} Você ganhou!`;
            corpo.innerHTML = htmlInvasaoPremio();
            carregarInvasao(true);
        } else if (nome === 'gerente') {   // fase 103: o modo gerente
            el.painelTitulo.innerHTML = `${ico('gerente', 28)} Modo gerente`;
            const rolou = soAtualizar ? corpo.scrollTop : 0;
            corpo.innerHTML = htmlGerente();
            corpo.scrollTop = rolou;
        } else if (nome === 'funcionarios') {   // fase 97: os funcionários
            el.painelTitulo.innerHTML = `${ico('funcionario', 28)} Funcionários`;
            corpo.innerHTML = htmlFuncionarios();
        } else if (nome === 'itens') {   // fase 96: os itens especiais
            el.painelTitulo.innerHTML = `${ico('mochila', 28)} Itens especiais`;
            corpo.innerHTML = htmlItens();
        } else if (nome === 'evento') {   // fase 63: o evento da semana
            el.painelTitulo.innerHTML = `${itemDe(culturas.trofeu_ouro || { id: 'trofeu_ouro' }, 30)} Evento da semana`;
            corpo.innerHTML = htmlEvento();
            if (!soAtualizar) carregarEvento();
        } else if (nome === 'chat') {   // fase 67: o chat global
            const txt = ($('chatTexto') || {}).value || '';
            el.painelTitulo.innerHTML = `${ico('chat', 26)} Chat`;
            corpo.innerHTML = htmlChat();
            if ($('chatTexto')) $('chatTexto').value = txt;
            desenharChat(true);
            if (!soAtualizar) { carregarChat(true); agendarChat(); }
        } else if (nome === 'calendario') {   // fase 69: o calendário de resgate diário
            el.painelTitulo.innerHTML = `${ico('calendario', 26)} Calendário`;
            corpo.innerHTML = htmlCalendario();
        } else if (nome === 'novidades') {   // fase 67: o que mudou no jogo
            const lista = novidadesVer || NOVIDADES;
            novidadesVer = null;
            store.set(LS.novidades, NOVIDADES[0].id);
            el.painelTitulo.innerHTML = `${ico('brilho', 26)} Novidades`;
            corpo.innerHTML = lista.map((n) => `<h3 class="secao-titulo">${esc(n.titulo)} <small class="qtd">${esc(n.data)}</small></h3>
                <ul class="ajuda">${n.itens.map((t) => `<li>${t}</li>`).join('')}</ul>`).join('')
                + `<div class="rodape-painel">${lista === NOVIDADES ? '<span></span>' : '<button type="button" class="botao creme" data-painel-ir="novidades">Ver todas</button>'}<button type="button" class="botao verde" data-fechar>Entendi</button></div>`;
        } else if (nome === 'murchas') {   // fase 66: o relatório
            const total = murchasNovas.reduce((a, m) => a + m.qtd, 0);
            el.painelTitulo.innerHTML = `${ico('sino', 28)} Plantas murchas`;
            corpo.innerHTML = `<p class="fala">Enquanto você estava fora, ${total === 1 ? '1 planta murchou' : `${total} plantas murcharam`} sem ninguém colher. O porquê:</p>
                ${htmlMurchas(murchasNovas)}
                <div class="rodape-painel"><span></span><button type="button" class="botao verde" data-fechar>Entendi</button></div>`;
        } else if (nome === 'namorados') {   // fase 115
            el.painelTitulo.innerHTML = `${ico('coracao', 28)} Dia dos Namorados da Fazendinha`;
            corpo.innerHTML = htmlNamorados();
        } else if (nome === 'recado') {   // fase 114
            el.painelTitulo.innerHTML = `${ico('coracao', 28)} ${recadosAbertos.length > 1 ? 'Recados para você' : 'Um recado para você'}`;
            corpo.innerHTML = htmlRecados();
            marcarRecadosLidos();
        } else if (nome === 'eventoPremio') {
            el.painelTitulo.innerHTML = `${itemDe(culturas.trofeu_ouro || { id: 'trofeu_ouro' }, 30)} Você ganhou!`;
            corpo.innerHTML = htmlEventoPremio();
        } else if (nome === 'mar') {   // fase 62: as melhorias do alto-mar
            el.painelTitulo.innerHTML = `${itemDe(culturas.marlim || { id: 'marlim' }, 30)} Alto-mar`;
            if (!soAtualizar) pinturaBarco = null;
            corpo.innerHTML = htmlMarMelhorias();
            const cv = corpo.querySelector('[data-barco-previa]');   // fase 65: a prévia da pintura
            if (cv && window.FazendaMar && window.FazendaMar.previa) {
                window.FazendaMar.previa(cv, { nivel: (S.mar && S.mar.barco && S.mar.barco.valor) || 1, visual: pinturaBarco || visualBarco(), pecas: pecasMar(),
                    navio: cena.navioCanvas ? (info) => cena.navioCanvas(info) : null });   // fase 105: a prévia com o navio
            }
        } else if (nome === 'ilha') {   // fase 106: as obras da ilha
            el.painelTitulo.innerHTML = `${itemDe(culturas.leme_dourado || { id: 'leme_dourado' }, 30)} Ilha da Caveira Dourada`;
            corpo.innerHTML = htmlIlhaObras();
        } else if (nome === 'caverna') {   // fase 118: dentro da caverna
            el.painelTitulo.innerHTML = `${spr(1224, 32)} Caverna da Caveira Dourada`;
            if (!soAtualizar) { cavernaEscolha = null; cavernaAchado = null; }
            corpo.innerHTML = htmlCaverna();
            animarCaverna();
        } else if (nome === 'capitao') {   // fase 117: o Capitão do cais
            el.painelTitulo.innerHTML = `${spr(1204, 32)} O Capitão`;
            if (!soAtualizar) { capitaoDados = null; carregarCapitao(); }
            corpo.innerHTML = htmlCapitao();
        } else if (nome === 'cachorro') {   // fase 111: o cachorro da ilha
            const c = S.jogador.cachorro;
            el.painelTitulo.innerHTML = c ? `${caoIco(c.raca, 30)} ${esc(c.nome)}` : `${caoIco(caoEscolhido || 'golden', 30)} Escolha seu cachorro`;
            corpo.innerHTML = htmlCachorro();
        } else if (nome === 'ajudante') {   // fase 59
            const t = tipoAjudante(ajudanteAberto), h = meuAjudante(ajudanteAberto);
            if (!t || !h) { fecharPainel(); return; }
            el.painelTitulo.innerHTML = `${retratoAjudante(t.id, 32)} ${esc(t.nome)}`;
            corpo.innerHTML = htmlAjudante(t, h);
        } else if (nome === 'som') {
            el.painelTitulo.innerHTML = `${ico('som', 26)} Som e Música`;
            corpo.innerHTML = `
                <div class="painel-som">
                    <div class="som-bloco">
                        <div class="som-linha-titulo">
                            <b>Música de Fundo</b>
                            <span id="txtVolMusica">${som.volMusica}%</span>
                        </div>
                        <p class="det">Trilha sonora relaxante da sua fazenda.</p>
                        <div class="som-controle-range">
                            <input type="range" id="rngVolMusica" min="0" max="100" value="${som.volMusica}" aria-label="Volume da música">
                        </div>
                    </div>

                    <div class="som-bloco">
                        <div class="som-linha-titulo">
                            <b>Efeitos Sonoros (SFX)</b>
                            <span id="txtVolEfeitos">${som.volEfeitos}%</span>
                        </div>
                        <p class="det">Sons 8-bit de colheita, arar, plantar e moedas.</p>
                        <div class="som-controle-range">
                            <input type="range" id="rngVolEfeitos" min="0" max="100" value="${som.volEfeitos}" aria-label="Volume dos efeitos">
                        </div>
                    </div>

                    <div class="som-bloco">${htmlFaixas()}</div>

                    <div class="som-bloco som-linha-mudo">
                        <button type="button" class="botao ${som.mudo ? 'vermelho' : 'verde'}" data-som-silenciar>
                            ${ico(som.mudo ? 'mudo' : 'som', 20)} ${som.mudo ? 'Áudio Mudo (Ativar Som)' : 'Silenciar Tudo'}
                        </button>
                    </div>
                </div>
                <div class="rodape-painel">
                    <span></span>
                    <button type="button" class="botao verde" data-fechar>Pronto</button>
                </div>`;
        } else if (nome === 'avatar') {
            el.painelTitulo.innerHTML = `${A.htmlAvatar(rascunhoAvatar, 32)} Seu avatar`;
            corpo.innerHTML = htmlEditorAvatar();
        } else if (nome === 'visitante') {
            const v = visitaAgora();
            if (!v) { fecharPainel(); return; }
            el.painelTitulo.innerHTML = `${spr(VISITAS[v.tipo].sprite, 32, 'dungeon')} Visita na porteira`;
            corpo.innerHTML = htmlVisitante(v);
        } else if (nome === 'radio') {   // fase 107: o rádio da feira
            el.painelTitulo.innerHTML = `${ico('radio', 30)} Rádio da fazenda`;
            corpo.innerHTML = htmlRadio();
        } else if (nome === 'oficinas') {   // fase 105: administrar todas as oficinas
            el.painelTitulo.innerHTML = `${ico('engrenagem', 28)} Oficinas`;
            const rolou = soAtualizar ? corpo.scrollTop : 0;
            corpo.innerHTML = htmlOficinas();
            corpo.scrollTop = rolou;
        } else if (nome === 'oficina') {
            const c = oficinaDoPainel(), o = c && infoOficina(c);
            if (!o) { fecharPainel(); return; }
            el.painelTitulo.innerHTML = `${A.htmlItem(c.tipo, 32)} ${esc(o.it.nome)}`;
            corpo.innerHTML = htmlOficina(c, o);
        } else if (nome === 'energia') {
            el.painelTitulo.innerHTML = `${ico('raio', 26)} Energia e máquinas`;
            corpo.innerHTML = htmlEnergia();
        } else if (nome === 'clima') {   // fase 77: a tela do clima
            el.painelTitulo.innerHTML = `${ico(iconeClima(climaVisto()), 26)} Clima`;
            corpo.innerHTML = htmlClima();
            if (!soAtualizar && Date.now() - climaInfoEm > 60000) carregarClimaInfo();
        } else if (nome === 'conserto') {   // fase 77: gerador em sobrecarga
            el.painelTitulo.innerHTML = `${ico('tempestade', 26)} Sobrecarga`;
            corpo.innerHTML = htmlConserto();
        } else if (nome === 'bau') {
            const b = bauAberto && (S.construcoes || []).find((k) => k.x === bauAberto.x && k.y === bauAberto.y && k.tipo === 'bau');
            el.painelTitulo.innerHTML = `${A.htmlItem('bau', 32)} Baú`;
            corpo.innerHTML = b ? htmlBau(b) : '<p class="vazio-msg">Esse baú não está mais aqui.</p>';
        } else if (nome === 'historico') {
            el.painelTitulo.innerHTML = `${ico('sino', 26)} Histórico de avisos`;
            corpo.innerHTML = htmlHistorico() + (historico.length ? `<div class="rodape-painel">
                    <span class="aviso">Os últimos ${HIST_MAX} avisos ficam guardados neste aparelho.</span>
                    <button type="button" class="botao creme" data-historico-limpar>Limpar</button>
                </div>` : '');
            marcarHistoricoVisto();
        } else if (nome === 'ajuda') {
            el.painelTitulo.innerHTML = `${ico('ajuda', 26)} Como jogar`;
            corpo.innerHTML = `
                <p><button type="button" class="botao pequeno creme" data-painel-ir="novidades">${ico('brilho', 14)} Novidades do jogo</button></p>
                <ul class="ajuda">
                    <li>Toque num canteiro e ele faz a ação certa: <b>arar</b>, <b>plantar</b>, <b>cuidar</b> ou <b>colher</b>.</li>
                    <li><b>XP das plantas:</b> colher dá o XP de cada planta (aparece na loja), em qualquer nível. O mesmo canteiro dá XP de colheita no máximo uma vez a cada 8 minutos: a alface, que cresce em 5, dá XP de 2 em 2 colheitas. O que os ajudantes, robôs e baús colhem dá metade do XP. Cuidar dá +1 XP. Arar dá XP só até o nível 5.</li>
                    <li>No <b>Calendário</b> (no menu) tem um prêmio por dia, por 28 dias: moedas, XP, café dos ajudantes, XP em dobro e diamantes nos dias 7, 14, 21 e 28. Faltou um dia? Não perde nada: pega o seguinte. A <b>trilha dourada</b>, liberada com diamantes, dá um prêmio a mais todo dia e, no dia 28, o Fazendeiro de ouro.</li>
                    <li>No <b>Chat</b> (no menu) você conversa com todos os jogadores; as mensagens somem em 1 hora. Do nível 5 em diante dá para escrever e <b>pedir um item</b> (quantos e quanto paga cada): quem tiver toca em <b>Vender</b> e o lote vai para a barraca dele, separado para você por 2 horas (depois vira anúncio normal). Sem palavrão e sem link; dá para silenciar alguém.</li>
                    <li>Na <b>Feira</b> (no menu) os jogadores vendem uns para os outros: anuncie um lote do celeiro com o seu preço (entre metade e o triplo da venda normal) e compre de outros o que falta para as suas receitas. Quem vende recebe tudo; o anúncio dura 2 dias. Toda fazenda já tem uma <b>barraca na feira</b>, na clareira da mata à esquerda do celeiro: cada barraca dá 2 anúncios e mostra em cima o que você vende. Do nível 5 em diante dá para comprar mais 3 no painel da Feira.</li>
                    <li>Em <b>Metas</b> (no menu) está tudo o que o seu nível libera: construir cada oficina, máquina e cercado, ter cada bicho, contratar cada ajudante, comprar os terrenos e ocupar os canteiros. Com tudo em dia, <b>+50% de XP</b> até o próximo nível (do nível 20 em diante, a <b>fazenda completa</b>: <b>+75%</b>, e cada colheita sua dá +2 XP, o de arar e plantar); o que ficou dos níveis de trás também aparece lá.</li>
                    <li>Na loja, aba <b>Melhorias</b> (do nível 23 em diante): compras caras que valem para sempre. Adubo premium (plantas mais rápidas), pomar fértil (árvores mais rápidas) e mais pés de fruta.</li>
                    <li>Toque numa planta crescendo para abrir o menu dela: quanto falta, <b>colher agora</b> com diamante (1 ${ico('diamante', 14)} a cada 4 h que faltam, pelo menos 1; fica pronta na hora e vai para o celeiro), <b>arrancar</b>, ou arrancar e plantar a semente escolhida. Você começa com 10 diamantes e ganha 5 a cada nível. Em <b>Loja → Diamantes</b> eles também compram <b>XP em dobro</b> por 1 hora, um <b>pacote de XP</b> (até 3 por dia), o <b>café dos ajudantes</b> (em dobro por 2 horas), <b>energia</b> cheia na hora, uma <b>oficina terminando agora</b> e <b>personagens especiais</b> para o avatar.</li>
                    <li>As plantas crescem em tempo real, mesmo com a página fechada.</li>
                    <li>Aparecem ${ico('erva', 14)} ervas, ${ico('praga', 14)} pragas e ${ico('seco', 12)} seca: cada problema deixado custa 1 item na colheita.</li>
                    <li>Depois de madura, a planta <b>murcha</b> se ficar tempo demais sem colher.</li>
                    <li>Toque no <b>celeiro</b> para vender a colheita, compre sementes melhores e suba de nível para ganhar canteiros. <b>Vender produtos também dá XP</b>: 1 a cada 25 moedas (o que sai das oficinas, dos bichos, do lago e do pomar). A planta vendida não dá XP: ela já deu na colheita.</li>
                    <li>Os canteiros ficam onde você quiser: <b>Construir → Plantação</b> para colocar, <b>Mover</b> para mudar de lugar. Lado a lado eles viram fileiras.</li>
                    <li>Na loja, aba <b>Terrenos</b>, compre pedaços da mata em volta para a fazenda crescer (e ganhar mais canteiros). São 7 em volta da fazenda (o 7º é o Litoral, com a praia) e, do nível 29 em diante, mais 3 à direita.</li>
                    <li>Todo item do Construir faz alguma coisa: evita seca, praga ou erva, adianta o crescimento, dá itens e XP extras, protege dos vizinhos ou aumenta a <b>beleza</b> (bônus nas vendas). Toque num item para ver o que ele faz.</li>
                    <li>Na loja, aba <b>Ajudantes</b>: contrate pessoas que aram, plantam, cuidam, colhem e tratam dos animais sozinhas (12 tarefas por hora no nível 1, 30 no 2, 90 no 3, 150 no 4 e 240 no 5; o 4 libera no nível 35 e o 5 no 42). Os cuidadores de bicho (Dona Cida, Nina, Bento, Pedrinho, Lia e Tonho) deixam a espécie deles mais rápida: −10% no tempo por nível, somando com o fardo de feno. O <b>Seu Zé</b> também aduba os canteiros crescendo: +1 item na colheita; o <b>Juca</b> colhe também o pomar. A <b>Dona Lurdes</b> (operária, nível 12) cuida das oficinas: leva o que ficou pronto para o celeiro e enche o estoque delas; o <b>Faísca</b> (eletricista, nível 17) faz tudo o que é elétrico gastar menos. Ajudante não gasta energia. Com a fazenda aberta, dá para ver cada um indo até onde trabalhou.</li>
                    <li>Em <b>Construir → Oficinas</b> tem uma oficina para cada matéria-prima: padaria, queijaria, conservas, prensa de óleo, peixaria, defumadouro, casa de sucos, sorveteria, ateliê de penas, cozinha de moqueca, empório (que usa o óleo da prensa), adega e outras. Toque nela para abrir o painel: guarde ingredientes no <b>estoque</b> (até 10 receitas) e ela trabalha sozinha, uma receita atrás da outra. O painel mostra quanto valem os ingredientes, quanto vale o produto e o <b>lucro</b>. Quando aparecer o balão, toque para pegar.</li>
                    <li>Fruta só dá no pé: em <b>Construir → Pomar</b> tem amoreira, laranjeira, limoeiro, goiabeira e, do nível 26 ao 29, mangueira, abacateiro, cacaueiro e jabuticabeira. Cada árvore dá frutas sozinha: quando aparecer o balão, toque nela para colher. Cada fruta tem <b>1 pé</b>, e mais 1 a cada 2 terrenos comprados (até 4 de cada; com a melhoria <b>Mais pés de fruta</b>, até 6): quanto mais terreno, maior o pomar. Para colher sozinho: um <b>baú</b> encostado na árvore, com energia, colhe e guarda (e manda pela rede de canos); ou o <b>Juca</b> (colhedor) colhe as que não têm baú e leva para o celeiro.</li>
                    <li>Em <b>Construir → Máquinas</b>: irrigador, pulverizador e robô capinador evitam seca, pragas e ervas por perto; o alarme protege dos vizinhos; trator e colheitadeira ajudam na fazenda toda.</li>
                    <li>Na loja tem <b>animais</b> (até 5 de cada; cada um sai 50% mais caro que o anterior). Cada bicho mora no <b>cercado</b> dele: construa o cercado da espécie em <b>Construir → Bichos</b> antes de comprar (quem já tinha bicho sem cercado ganha o primeiro de graça, e os bichos ficam no galinheiro ou no pasto antigo até ele ficar pronto). Cercado com bicho dentro não dá para desmanchar, só mudar de lugar. Dê ração (sai do celeiro) e colete ovos, leite e lã. No celeiro, <b>Reservar</b> guarda a ração deles para não ir junto no "Vender tudo".</li>
                    <li>No botão <b>Construir</b> você coloca cercas, caminhos, árvores, flores e objetos onde quiser. Toque em <b>Pronto</b> para fechar.</li>
                    <li>Toque num item já colocado para ver o que ele faz; o <b>alcance</b> dele (irrigador, alarme, estufa...) aparece marcado no chão. <b>Segure o dedo 3 segundos</b> num item ou canteiro para pegar e levar para outro lugar.</li>
                    <li>A semana tem as 4 <b>estações</b> (42 horas cada), e cada uma muda a cara da fazenda (pétalas na primavera, grama quente no verão, folhas caindo no outono, neve no inverno) e tem uma semente só dela: morango, melancia, abóbora e repolho. O <b>clima</b> muda várias vezes por dia: sol dá +1 na colheita, chuva rega tudo, onda de calor seca mais, nublado não traz problema novo e ventania espalha pragas. De vez em quando a chuva vira <b>tempestade</b> com raios e a ventania vira <b>furacão</b>: em cada um, cada painel solar e turbina tem 1 chance em 250 de entrar em sobrecarga (para até o conserto) e, no furacão, cada canteiro tem 1 em 250 de ser arrancado. Toque no clima, lá em cima, para ver a tela do clima: as próximas horas e o que cada um faz.</li>
                    <li>O jogo tem o próprio <b>dia e noite</b>: eles se revezam a cada 2 horas (12 horas de dia e 12 de noite em cada dia de verdade). De noite o mapa escurece, as janelas, os lampiões e as oficinas acendem, aparecem vaga-lumes, e o painel solar não gera energia. Toque no clima para ver quando amanhece.</li>
                    <li>O <b>baú</b> guarda em si (até 200 itens) o que recolhe sozinho, com energia, do que estiver encostado nele: o bloco de canteiros, um cercado (coleta e dá ração), uma árvore do pomar e o cesto do lago (1,6 ⚡ cada). Toque no baú para ver o que tem.</li>
                    <li>No nível 16 chegam os <b>canos de vidro</b> (Construir → Energia, 25 cada). Canos encostados formam uma <b>rede</b>, e tudo o que encosta num cano dela (baús, oficinas, o celeiro, a fábrica automática) trabalha junto: a rede <b>enche sozinha o estoque das oficinas</b> (até 10 receitas, 1,6 ⚡ cada) com o que tem nos baús e no celeiro da rede, dividindo entre todas; o produto vai para outra oficina que usa ele (o óleo da prensa vai para o empório), para o celeiro ou para um baú; e o que nenhuma oficina usa sai do baú para o celeiro (1,6 ⚡ por viagem). Para o celeiro fazer parte, o cano tem que encostar no próprio prédio do celeiro. Nada anda sem estar ligado. Como saber se está funcionando: a <b>luz no meio do cano</b> fica verde pulsando quando a rede liga duas coisas ou mais (vermelha piscando = sem energia), a oficina na rede ganha um selinho de cano no balão, o baú mostra uma barrinha de quanto está cheio, e cada item aparece passando pelo cano quando viaja.</li>
                    <li>Do nível 16 em diante vem a <b>energia</b> ${ico('raio', 14)}: painel solar, turbina, gerador a biomassa e reator enchem as baterias, e as máquinas elétricas (estufa, triturador, fábrica automática, robô, aspersor, baús e a rede de canos) trabalham sozinhas gastando energia. O <b>eletricista</b> (ajudante, nível 17) faz tudo gastar menos, e dá para encher as baterias com diamantes. Toque no ${ico('raio', 12)} lá em cima (ou no botão abaixo) para ver o que cada uma faz.</li>
                    ${ANUNCIO.ligado || ehLocal ? `<li>Quando aparecer o botão <b>+30 min</b>, assista a um anúncio até o fim e tudo o que está em andamento (plantas, animais, oficinas, ajudantes e energia) adianta 30 minutos. Cada anúncio também dá 1 ${ico('diamante', 14)} diamante.</li>` : ''}
                    <li>No Perfil (ou em Vizinhos) tem o seu <b>link de convite</b>: quem criar uma fazenda por ele ganha moedas, e você também.</li>
                    <li>No <b>Vale do sudeste</b> (terreno 3) tem um lago: o pescador <b>Bira</b> tira um peixe a cada 30 minutos, até 16 no cesto. Toque no lago para pegar. Quanto mais raro, mais vale, e o lendário <b>Peixe do Velho Chico</b> sai em 1% das vezes (2% com a estátua do nível 30).</li>
                    <li>A cada 10 minutos chega uma <b>visita na porteira</b>, do lado da casa (do nível 3 em diante): o feirante, a doceira e o caminhoneiro compram algo da fazenda pagando bem mais que o celeiro, e a mascate vende adubo. Toque nela para conversar. Os pedidos crescem com o seu nível, e do nível 5 em diante às vezes pedem algo que você ainda não faz: compre na feira ou peça no chat, que eles pagam o dobro. Bem de vez em quando (mais ou menos a cada 12 dias) vem o <b>mercador</b>, que troca um material raro do píer por frutos fora de época.</li>
                    <li>No nível 31 chega o <b>Litoral</b> (Loja → Terrenos): areia para construir e plantar e o mar. Na areia fica o lugar do <b>píer</b>: toque nele para ver a receita (9 peças difíceis e 100 mil moedas). Peça que falta dá para comprar com diamantes. Guarde o peixe do Velho Chico para o píer, no celeiro, para ele não ir no "Vender tudo".</li>
                    <li>Com o píer pronto, toque no <b>barco</b> para ir para o <b>alto-mar</b>: toque na água para lançar a linha, espere a boia <b>afundar de verdade</b> (às vezes o peixe só belisca) e toque de novo na hora para fisgar. Cada lançada usa 1 peixe do <b>cardume</b>, que enche sozinho com o tempo. Em <b>Melhorar</b>: barco maior (cardume maior e peixes novos), vara melhor (mais tempo para fisgar e peixes maiores) e o marinheiro <b>Seu Nonato</b>, que pesca sozinho por até 8 horas (toque no barquinho dele para recolher). 1 em cada 200 peixes vem com uma <b>pérola negra</b>.</li>
                    <li>De vez em quando (mais ou menos uma vez a cada 18 horas) aparece o <b>Perks</b>, o 1º do ranking: ele pede muita planta fácil (tipo 1000 milhos) e paga com 4 <b>luvas do Perks</b>. Visitando um vizinho, cada luva leva a muda inteira de 1 canteiro com alarme, e o canteiro dele fica arado (só gasta no canteiro protegido). E quando uma planta murcha sem ninguém colher, o jogo diz por quê: sem colhedor, o Juca dormindo, a fazenda fechada mais de 8 h ou canteiro demais para o nível dele.</li>
                    <li>Em <b>Melhorar</b>, no alto-mar, também dá para <b>tunar o barco</b> com peças que pedem moedas e materiais raros (os do mercador, a pérola negra e o marlim-azul): <b>motor</b> (o cardume enche mais rápido), <b>sonar</b> (mais peixe grande e mais pérola), <b>porão</b> (às vezes 2 peixes numa fisgada), <b>rede de arrasto</b> (o marinheiro pesca mais rápido) e o <b>kit de expedição</b>, que deixa o barco oceânico pronto para as ilhas do nível 46. A <b>pintura</b> muda a cor do casco, da faixa e a bandeira.</li>
                    <li>Toda semana tem o <b>evento</b> (no menu): de sexta às 22h até a sexta seguinte às 22h, os 3 primeiros de cada categoria ganham diamantes (30, 18 e 10) e cada um tem 50% de chance de levar um item raro: o 1º, o item que só sai do evento; o 2º e o 3º, um material do píer (no ranking, os troféus de prata e bronze). As categorias: XP ganho na semana (troféus de ouro, prata e bronze), níveis subidos, moedas ganhas, vendas e compras na barraca da feira e amigos convidados que chegaram ao nível 10 (o 1º pode levar o <b>leme dourado</b>, a peça do píer). O XP comprado com diamantes não conta no ranking nem em níveis (em níveis vale o nível do jogo; conta nova, do 10 em diante), e na barraca uma mesma pessoa do outro lado vale no máximo 25% do total. Os troféus e as conquistas do evento ficam no perfil.</li>
                    <li>Cumpra as <b>missões do dia</b> para ganhar moedas e XP extras.</li>
                    <li>Cada nível libera coisas novas e dá um presente de moedas. Toque no seu nome, lá em cima, para abrir o <b>Perfil</b>: lá estão o <b>caminho dos níveis</b>, as conquistas, o seu convite e o botão de <b>personalizar o avatar</b> (fazendeiro, fazendeira, rapaz, mago, viking ou cavaleiro, com as cores que quiser).</li>
                    <li>Em <b>Vizinhos</b> você visita outras fazendas: <b>pega</b> um pouco da colheita madura ou <b>ajuda</b> com os problemas e ganha XP.</li>
                </ul>
                <div class="rodape-painel">
                    <button type="button" class="botao creme" data-tutorial>Ver o tutorial</button>
                    <button type="button" class="botao creme" data-painel-ir="energia">${ico('raio', 14)} Energia e máquinas</button>
                    <button type="button" class="botao verde" data-fechar>Entendi</button>
                </div>`;
        } else if (nome === 'nivel' && nivelComemorar) {
            const { de, ate } = nivelComemorar;
            el.painelTitulo.innerHTML = `${ico('xp', 26)} Nível ${ate}!`;
            let novos = [], canteiros = 0, moedas = 0, diamantes = 0;
            for (let n = de + 1; n <= ate; n++) {
                novos = novos.concat(liberaNoNivel(n));
                const x = extrasDoNivel(n);
                canteiros += x.canteiros; moedas += x.moedas; diamantes += x.diamantes;
            }
            const proximo = ate < NIVEL_MAX ? liberaNoNivel(ate + 1) : [];
            corpo.innerHTML = `
                <div class="nivel-festa"><span class="nivel-numero">${ate}</span><p>Sua fazenda subiu de nível!</p></div>
                <div class="nivel-ganhos">
                    ${moedas ? `<span class="ganho">${ico('moeda', 18)} Presente: <b>+${moedas}</b> moedas</span>` : ''}
                    ${diamantes ? `<span class="ganho">${ico('diamante', 18)} <b>+${diamantes}</b> diamantes (toque numa planta crescendo para colher na hora)</span>` : ''}
                    ${canteiros ? `<span class="ganho">${A.htmlItem('canteiro', 20)} <b>+${canteiros}</b> canteiros para colocar (Construir → Plantação)</span>` : ''}
                </div>
                ${novos.length ? `<h3 class="secao-titulo">Liberado agora</h3><div class="chips">${chipsHtml(novos)}</div>` : ''}
                ${proximo.length ? `<h3 class="secao-titulo">No nível ${ate + 1}</h3><div class="chips chips-futuro">${chipsHtml(proximo)}</div>` : ''}
                <div class="rodape-painel">
                    <button type="button" class="botao creme" data-painel-ir="niveis">Ver todos os níveis</button>
                    <button type="button" class="botao verde" data-fechar>Bora jogar!</button>
                </div>`;
        } else if (nome === 'lendario') {
            const k = culturas.velho_chico || { id: 'velho_chico', nome: 'Peixe do Velho Chico', venda: 2500 };
            el.painelTitulo.innerHTML = `${itemDe(k, 32)} Peixe do Velho Chico!`;
            corpo.innerHTML = `
                <div class="lendario">
                    <div class="lendario-peixe">${itemDe(k, 96)}</div>
                    <p><b>LENDÁRIO!</b> O peixe dourado do Velho Chico caiu no anzol do Bira. Só 1 em cada ${S.lago && S.lago.estatua ? 50 : 100} peixes é ele.</p>
                    <p>Ele já está no celeiro e vale ${moeda(k.venda)}.</p>
                </div>
                <div class="rodape-painel"><span></span><button type="button" class="botao verde" data-fechar>Que pescaria!</button></div>`;
        } else if (nome === 'niveis') {
            const j = S.jogador;
            el.painelTitulo.innerHTML = `${ico('xp', 26)} Caminho dos níveis`;
            const falta = j.xp_proximo - j.xp;
            corpo.innerHTML = `
                <p>Você está no nível <b>${j.nivel}</b>${j.trava ? `. O XP já dá para subir, mas falta ter na fazenda: <b>${esc(nomesFaltam(j.trava).join(', '))}</b>.` : j.nivel < NIVEL_MAX ? `: faltam <b>${falta}</b> ${ico('xp', 14)} para o próximo.` : '. Fazenda completa!'}</p>
                <p class="aviso">Para passar de um nível, além do XP, é preciso ter na fazenda tudo o que conta daquele nível e dos de baixo: as oficinas, os cercados, as máquinas, a energia e as árvores do pomar (enfeites, caminhos e casas não contam).</p>
                <p class="aviso">Colher, cuidar dos canteiros, os animais, as missões e vender produtos dão XP. Cada nível traz um presente de moedas e 5 diamantes. Do nível 10 em diante cada nível pede mais XP que o anterior (do 16 ao 25, 35% a mais a cada nível; do 25 em diante, 7%), e do 11 em diante o presente dobra. Do 46 ao 60, cada nível libera uma obra na <b>Ilha da Caveira Dourada</b> (com o kit de expedição no barco). O 60 é o último nível.</p>
                <ol class="caminho">${Array.from({ length: NIVEL_MAX }, (_, i) => i + 1).map((n) => {
                    const x = extrasDoNivel(n);
                    const lista = liberaNoNivel(n);
                    const estado = n < j.nivel ? 'feito' : n === j.nivel ? 'atual' : 'futuro';
                    return `<li class="degrau ${estado}">
                        <span class="degrau-nv">${n < j.nivel ? ico('check', 14) : n}</span>
                        <div class="chips">${chipsHtml(lista)}
                            ${x.canteiros ? `<span class="chip extra">${A.htmlItem('canteiro', 18)}<span>+${x.canteiros} canteiros</span></span>` : ''}
                            ${x.moedas ? `<span class="chip extra">${ico('moeda', 14)}<span>+${x.moedas}</span></span>` : ''}
                            ${x.diamantes ? `<span class="chip extra">${ico('diamante', 14)}<span>+${x.diamantes}</span></span>` : ''}
                        </div>
                    </li>`;
                }).join('')}</ol>`;
            // começa mostrando o nível atual
            requestAnimationFrame(() => {
                const a = corpo.querySelector('.degrau.atual'), cartao = corpo.closest('.cartao');
                if (a && cartao) cartao.scrollTop += a.getBoundingClientRect().top - cartao.getBoundingClientRect().top - cartao.clientHeight / 3;
            });
        } else if (nome === 'perfilVizinho' && visita) {
            const p = visita.perfil || {};
            el.painelTitulo.innerHTML = `${A.htmlAvatar(visita.avatar, 32)} ${esc(visita.apelido)}`;
            corpo.innerHTML = `
                <p>Nível <b>${visita.nivel}</b>${p.criado_em ? ` · fazendeiro(a) desde ${desde(p.criado_em)}` : ''}</p>
                <h3 class="secao-titulo">Conquistas (${(p.conquistas || []).length}/${(S.conquistas_tipos || []).length})</h3>
                ${htmlConquistas(p.conquistas || [])}
                <h3 class="secao-titulo">Evento da semana</h3>
                ${htmlTrofeus(p.trofeus)}
                <h3 class="secao-titulo">Números</h3>
                ${htmlEstatisticas(p.estatisticas)}
                ${S.jogador.admin ? `<p><button type="button" class="botao pequeno creme" data-admin-perfil="${esc(visita.id)}" data-apelido="${esc(visita.apelido)}">${ico('escudo', 14)} Banir esta fazenda</button></p>` : ''}`;
        } else if (nome === 'vizinhos') {
            el.painelTitulo.innerHTML = `${spr(108, 32)} Vizinhos`;
            const novos = diarioNovos().length;
            corpo.innerHTML = `
                <div class="painel-abas" role="tablist">
                    <button type="button" role="tab" data-aba-viz="ranking" class="${abaVizinhos === 'ranking' ? 'ativa' : ''}">Ranking</button>
                    <button type="button" role="tab" data-aba-viz="diario" class="${abaVizinhos === 'diario' ? 'ativa' : ''}">Diário${novos ? ` (${novos})` : ''}</button>
                </div>
                <div id="vizConteudo"></div>
                <div class="rodape-painel">
                    <button type="button" class="botao creme" data-convite-abrir>Convidar amigos</button>
                    <button type="button" class="botao verde" data-visitar="">Visitar alguém</button>
                </div>`;
            preencherVizinhos();
        }
        if (!soAtualizar) {
            el.painel.classList.add('aberto');
            el.painelFechar.focus();
        }
    }

    /* ---- perfil: conquistas e números ---- */
    function htmlConquistas(obtidas) {
        const tipos = (S && S.conquistas_tipos) || [];
        if (!tipos.length) return '<p class="det">As conquistas aparecem quando o banco estiver atualizado.</p>';
        // as já obtidas aparecem primeiro
        const ordenadas = [...tipos].sort((a, b) => obtidas.includes(b.id) - obtidas.includes(a.id));
        return '<div class="medalhas">' + ordenadas.map((t) => {
            const ok = obtidas.includes(t.id);
            return `<div class="medalha${ok ? '' : ' trancada'}">
                ${ico(ok ? 'medalha' : 'medalha_off', 24)}
                <span><b>${esc(t.nome)}</b><small>${esc(t.descricao)}${ok ? '' : ` · prêmio ${moeda(t.recompensa)}${t.diamantes ? ` e ${t.diamantes} ${ico('diamante', 12)}` : ''}`}</small></span>
            </div>`;
        }).join('') + '</div>';
    }

    function htmlEstatisticas(e) {
        e = e || {};
        const linhas = [
            ['colher', 'itens colhidos'], ['plantar', 'sementes plantadas'], ['cuidar', 'problemas resolvidos'],
            ['vender', 'moedas em vendas'], ['animal', 'produtos dos animais'], ['ajudar', 'ajudas a vizinhos'],
            ['pegar', 'itens pegos de vizinhos'], ['anuncios', 'anúncios assistidos']
        ].filter(([k]) => k !== 'anuncios' || e.anuncios);
        return '<div class="estatisticas">' + linhas.map(([k, txt]) => `<div><b title="${numero(e[k] || 0)}">${curto(e[k] || 0)}</b><span>${txt}</span></div>`).join('') + '</div>';   // fase 94: 1k, 1M
    }

    const desde = (iso) => iso ? new Date(iso).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) : '';

    /* ---- conteúdo da loja e das missões ---- */
    function htmlLojaSementes() {
        return '<div class="lista">' + S.culturas.filter((k) => k.tipo === 'cultura' && naLojaAgora(k)).map((k) => {   // (fase 60: nem produto nem raro; fase 131: a Viih só perto do 25/01)
            const travada = k.nivel_min > S.jogador.nivel || !podeEscolher(k);
            const lucro = k.venda * k.rendimento - k.custo;
            return `<button type="button" class="item${k.id === semente ? ' selecionada' : ''}${travada ? ' travada' : ''}" data-semente="${esc(k.id)}" ${travada ? 'aria-disabled="true"' : ''}>
                <span class="ico${k.nivel_min <= S.jogador.nivel && travada ? ' fora' : ''}">${k.nivel_min > S.jogador.nivel ? ico('cadeado', 28) : spr(A.cultura(k.id).item, 44)}</span>
                <span>
                    <span class="nome">${esc(k.nome)}${novos.selo('c:' + k.id, k.nivel_min <= S.jogador.nivel)}${k.so_ilha ? ' <small class="tag-estacao agora">só na ilha</small>' : ''}${k.estacao_boa && !k.so_dia ? (bonusEstacao(k) ? ` <small class="tag-estacao agora">rende +${bonusEstacao(k)} agora!</small>` : ` <small class="tag-estacao">rende mais ${naEstacao(k.estacao_boa)}</small>`) : ''}${k.so_dia ? ` <small class="tag-estacao${diaDaFlor(k) ? ' agora' : ''}">${S.dia_especial === 'namorados' ? `hoje! restam ${S.viih_restam || 0} de 25` : `só no 25/01 · faltam ${diasAte2501()} dias`}</small>` : ''}${k.estacao ? ` <small class="tag-estacao${daEstacao(k) ? ' agora' : temEstufa() ? ' estufa' : ''}">${daEstacao(k) ? 'da estação!' : temEstufa() ? 'só na estufa' : 'só ' + naEstacao(k.estacao) + (faltaParaEstacao(k.estacao) ? ' · em ' + fmtTempo(faltaParaEstacao(k.estacao)) : '')}</small>` : ''}</span>
                    <span class="det">
                        <span>cresce em ${fmtDuracao(k.tempo_seg)}</span>
                        <span>+${k.xp} ${ico('xp', 13)} por colheita</span>
                    </span>
                    <span class="conta-semente">${k.so_dia ? `1 semente (${moeda(k.custo)}) → colhe 1 flor → <b>1 ${ico('diamante', 12)}</b> no celeiro (ou ouro na feira)` : `1 semente (${moeda(k.custo)}) → colhe ${k.rendimento} × ${moeda(k.venda)} = ${moeda(k.rendimento * k.venda)} → <b>lucro +${lucro}</b>`}</span>
                </span>
                <span class="preco">${k.nivel_min > S.jogador.nivel ? `Nível ${k.nivel_min}` : !diaDaFlor(k) ? (S.dia_especial === 'namorados' ? 'Ano que vem' : 'Só no 25/01') : !podeEscolher(k) ? 'Fora de época' : `${ico('moeda', 16)} ${k.custo}`}</span>
            </button>`;
        }).join('') + '</div><p class="aviso">Uma semente planta um canteiro, que colhe vários. Cada erva, praga ou seca deixada no canteiro tira 1 da colheita. Escolha uma semente e toque nos canteiros arados (ou em “Plantar tudo”).</p>';
    }

    // cada bicho da mesma espécie sai 50% mais caro que o anterior (igual a fazenda_comprar)
    const precoAnimal = (t, tem) => Math.round(t.custo * Math.pow(1.5, tem));
    const cercadoDe = (bicho) => Object.keys(A.CERCADOS).find((id) => A.CERCADOS[id].bicho === bicho);
    const temCercado = (bicho) => (S.construcoes || []).some((c) => c.tipo === cercadoDe(bicho));
    function htmlLojaAnimais() {
        const tipos = S.animais_tipos || [];
        if (!tipos.length) return '<p class="vazio-msg">Os animais chegam em breve.</p>';
        return '<div class="lista">' + tipos.map((t) => {
            const tem = S.animais.filter((a) => a.tipo === t.id).length;
            const travado = t.nivel_min > S.jogador.nivel;
            const cheio = tem >= t.maximo;
            const racao = culturas[t.racao], produto = culturas[t.produto];
            return `<div class="item${travado ? ' travada' : ''}">
                <span class="ico">${travado ? ico('cadeado', 28) : spr(A.ANIMAL[t.id], 44)}</span>
                <span>
                    <span class="nome">${esc(t.nome)}${novos.selo('a:' + t.id, !travado)} <small class="qtd">${tem}/${t.maximo}</small></span>
                    <span class="det">
                        <span>come ${t.racao_qtd} ${racao ? itemDe(racao, 16) + esc(nomeRacao(racao, t.racao_qtd)) : ''}</span>
                        <span>dá ${produto ? itemDe(produto, 16) + esc(produto.nome.toLowerCase()) : ''} a cada ${fmtDuracao(t.tempo_seg)}</span>
                        <span>vende ${moeda(produto ? produto.venda : 0)}</span>
                    </span>
                    ${travado ? '' : `<span class="det"><span${temCercado(t.id) ? '' : ' class="txt"'}>${temCercado(t.id) ? `${A.htmlItem(cercadoDe(t.id), 16)} tem cercado próprio` : `<b>precisa do cercado primeiro</b>: ${esc(((tipoItem(cercadoDe(t.id)) || {}).nome || 'cercado').toLowerCase())} (${cercadoGratis(tipoItem(cercadoDe(t.id))) ? 'o seu sai de graça' : moeda((tipoItem(cercadoDe(t.id)) || {}).custo || 0)}) em Construir → Bichos`}</span>${tem && !cheio ? `<span>o próximo sai 50% mais caro</span>` : ''}</span>`}
                </span>
                ${travado ? `<span class="preco">Nível ${t.nivel_min}</span>`
                    : cheio ? '<span class="preco">Completo</span>'
                    : !temCercado(t.id) ? `<button type="button" class="botao pequeno creme" data-construir-cercado="${esc(cercadoDe(t.id))}">Construir<br>o cercado</button>`
                    : `<button type="button" class="botao pequeno verde" data-comprar="animal:${esc(t.id)}">${ico('moeda', 14)} ${precoAnimal(t, tem).toLocaleString('pt-BR')}</button>`}
            </div>`;
        }).join('') + '</div>' + htmlRacoes() + '<p class="aviso">Toque no animal com fome para dar a ração (sai do seu celeiro) e volte para coletar o produto. Cada bicho mora no cercado dele: construa o cercado (Construir → Bichos) antes de comprar. Até 5 de cada; cada um sai 50% mais caro que o anterior.</p>';
    }
    // "1 alface", "2 alfaces", "2 beterrabas"...
    const nomeRacao = (k, n) => { const nome = k.nome.toLowerCase(); return n === 1 || /s$/.test(nome) ? nome : nome + 's'; };
    // a comida dos seus bichos: quanto tem no celeiro e quanto está guardado só para eles
    function htmlRacoes() {
        const itens = [...new Set((S.animais_tipos || []).filter((t) => S.animais.some((a) => a.tipo === t.id)).map((t) => t.racao))];
        if (!itens.length) return '';
        return `<h3 class="secao-titulo">Comida dos seus bichos</h3>
            <p class="det">Reservar guarda a comida no celeiro só para eles: o "Vender tudo" e as oficinas não levam.</p>
            <div class="lista">${itens.map((id) => {
                const k = culturas[id], come = quemCome(id);
                if (!k || !come) return '';
                return `<div class="item">
                    <span class="ico">${spr(A.cultura(id).item, 40)}</span>
                    <span><span class="nome">${esc(k.nome)} <small class="qtd">${naCeleiro(id)} no celeiro</small></span>
                        <span class="det"><span>${esc(come.nomes)} ${/^1 /.test(come.nomes) && !come.nomes.includes(' e ') ? 'come' : 'comem'} ${come.porRefeicao} por refeição</span></span>
                        ${htmlReserva(k, come)}</span>
                </div>`;
            }).join('')}</div>`;
    }

    function htmlLojaAjudantes() {
        const tipos = S.ajudantes_tipos || [];
        if (!tipos.length) return '<p class="vazio-msg">Os ajudantes chegam em breve.</p>';
        return `<p><button type="button" class="botao pequeno creme" data-painel-ir="funcionarios">${ico('funcionario', 16)} Gerenciar todos os funcionários</button></p><div class="lista">` + tipos.map((t) => {
            const h = meuAjudante(t.id), nivel = h ? h.nivel : 0;
            const travado = !h && t.nivel_min > S.jogador.nivel;
            const estrelas = [1, 2, 3, 4, 5].map((n) => (n <= nivel ? '★' : '☆')).join('');
            const ritmo = efeitoAjudante(t, nivel || 1) + (nivel && nivel < NIVEL_MAX_AJUDANTE ? ` (nível ${nivel + 1}: ${efeitoAjudante(t, nivel + 1).split(' ')[0]})` : '');
            const precisa = nivel && EVOLUIR_NIVEL[nivel + 1] > S.jogador.nivel ? EVOLUIR_NIVEL[nivel + 1] : 0;   // fase 74
            const ver = h ? `<button type="button" class="botao pequeno creme" data-ajudante-ver="${esc(t.id)}">Ver</button>` : '';   // fase 59
            const botao = nivel >= NIVEL_MAX_AJUDANTE ? '<span class="preco">Nível máximo</span>'
                : precisa ? `<span class="preco">Nível ${nivel + 1} no ${precisa}</span>`
                : `<button type="button" class="botao pequeno verde" data-contratar="${esc(t.id)}">${nivel ? 'Evoluir' : 'Contratar'}<br>${ico('moeda', 14)} ${custoAjudante(t, nivel)}</button>`;
            const acao = travado ? `<span class="preco">Nível ${t.nivel_min}</span>` : ver ? `<span class="admin-botoes">${botao}${ver}</span>` : botao;
            return `<div class="item${travado ? ' travada' : ''}">
                <span class="ico">${travado ? ico('cadeado', 28) : retratoAjudante(t.id, 44)}</span>
                <span>
                    <span class="nome">${esc(t.nome)}${novos.selo('j:' + t.id, t.nivel_min <= S.jogador.nivel)} <small class="qtd">${esc(t.papel)}</small></span>
                    <span class="det"><span>${esc(t.descricao)}</span></span>
                    <span class="det"><span class="estrelas">${nivel ? estrelas : ''}</span><span>${ritmo}</span></span>
                </span>
                ${acao}
            </div>`;
        }).join('') + `</div><p class="aviso">Ajudantes trabalham sozinhos, até com a fazenda fechada (guardam até ${turnoH()} h de trabalho), e não gastam energia elétrica: são a mão de obra de graça ao lado das máquinas. Eles têm a própria energia: a barra cheia dura ${turnoH()} h de trabalho${turnoH() > 8 ? ' (com o turno de diamante)' : ''}; acabou, descansam 2 h numa cama (cada casinha dá camas) ou 4 h na sombra. Toque num ajudante (ou em Ver) para ver o que ele fez e mandar descansar. O que eles colhem dá metade do XP. Quem cuida de animais precisa de ração no celeiro.</p>`
            + (lojaD() && (S.ajudantes || []).length ? `<p class="det">${ativoAte(S.jogador.cafe_ate) ? `<b>Café servido:</b> trabalhando em dobro até ${hora(S.jogador.cafe_ate)}. ` : `Café dos ajudantes: todos em dobro por ${lojaD().cafe.horas} horas. `}${botaoDiamante('cafe', lojaD().cafe.preco, ativoAte(S.jogador.cafe_ate) ? `+${lojaD().cafe.horas} horas` : 'Servir café')}</p>` : '');
    }

    function htmlLojaTerrenos() {
        const lista = zonasVenda();
        if (!lista.length) return '<p class="vazio-msg">Os terrenos chegam em breve.</p>';
        // uma lista só; os da direita (fase 78) são comprados em ordem entre eles, sem precisar dos da fazenda
        const proximos = [proximaDoLado(false), proximaDoLado(true), ilhaPode() ? proximaDoLado('ilha') : null].filter(Boolean).map((z) => z.n);
        return '<div class="lista">' + lista.map((z) => {
            const comprado = zonaComprada(z);
            const proximo = proximos.includes(z.n);
            const travado = !comprado && (!proximo || S.jogador.nivel < z.nivel);
            return `<div class="item${travado ? ' travada' : ''}">
                <span class="ico">${travado ? ico('cadeado', 28) : spr(comprado ? 1 : 39, 44)}</span>
                <span>
                    <span class="nome">${esc(z.nome)}</span>
                    <span class="det"><span>${z.w}×${z.h} quadrados</span><span>+${z.canteiros || 6} canteiros</span>${z.lago ? '<span>com lago e pescador!</span>' : ''}${z.mar ? '<span>praia e mar: o lugar do píer!</span>' : ''}${ehDireita(z) ? '<span>à direita da fazenda</span>' : ''}${ehIlha(z) ? '<span>na Ilha da Caveira Dourada (com o kit de expedição)</span>' : ''}${!comprado && !proximo ? '<span>depois do anterior</span>' : ''}</span>
                </span>
                ${comprado ? '<span class="preco">Comprado</span>'
                    : !proximo || S.jogador.nivel < z.nivel ? `<span class="preco">Nível ${z.nivel}</span>`
                    : `<button type="button" class="botao pequeno verde" data-comprar="terreno:${z.n}"${S.jogador.moedas < z.custo ? ' disabled' : ''}>${ico('moeda', 14)} ${z.custo.toLocaleString('pt-BR')}</button>`}
            </div>`;
        }).join('') + '</div><p class="aviso">Cada terreno abre um pedaço da mata em volta: mais espaço para canteiros, cercados, máquinas e enfeites, e mais canteiros no seu limite. Os 3 à direita da fazenda (do nível 29) não precisam do litoral: são comprados em ordem entre eles. Os 3 da ilha (do nível 46) pedem o kit de expedição no barco. Também dá para tocar na placa no mapa.</p>';
    }

    /* ---------- Baús da sorte (fase 73): para gastar as moedas que sobram ----------
       O servidor sorteia (fazenda_abrir_bau_sorte); vem de tudo, mas o que é bom vem pouco. */
    const ICONE_BAU = { madeira: 1143, prata: 1144, ouro: 1145 };
    let ultimoBau = null;   // o que saiu no último baú (aparece em cima da lista)
    function textoPremioBau(p) {
        if (!p) return '';
        if (p.tipo === 'moedas' || p.tipo === 'grande') return `${ico('moeda', 18)} <b>${p.moedas.toLocaleString('pt-BR')}</b> moedas${p.tipo === 'grande' ? ': o prêmio grande!' : ''}`;
        if (p.tipo === 'diamantes') return `${ico('diamante', 18)} <b>${p.diamantes}</b> diamantes`;
        const k = culturas[p.item] || { id: p.item, nome: p.item };
        return `${itemDe(k, 22)} <b>${p.qtd}</b> ${esc(k.nome.toLowerCase())}${p.tipo === 'raro' ? ': item raro!' : ''}`;
    }
    function htmlLojaBaus() {
        const b = S.baus_sorte;
        if (!b) return '<p class="vazio-msg">Os baús chegam em breve.</p>';
        return (ultimoBau ? `<p class="aviso">Saiu do ${esc(ultimoBau.nome.toLowerCase())}: ${textoPremioBau(ultimoBau.premio)}.</p>` : '')
            + '<div class="lista">' + Object.entries(b).sort((x, y) => x[1].preco - y[1].preco).map(([id, t]) => {
                const travado = S.jogador.nivel < t.nivel;
                return `<div class="item${travado ? ' travada' : ''}">
                    <span class="ico">${travado ? ico('cadeado', 28) : spr(ICONE_BAU[id] || 1143, 44)}</span>
                    <span><span class="nome">${esc(t.nome)}</span>
                        <span class="det"><span>De tudo um pouco; raro é difícil</span></span></span>
                    ${travado ? `<span class="preco">Nível ${t.nivel}</span>`
                        : `<button type="button" class="botao pequeno verde" data-bau-sorte="${id}"${S.jogador.moedas < t.preco ? ' disabled' : ''}>Abrir<br>${ico('moeda', 14)} ${t.preco.toLocaleString('pt-BR')}</button>`}
                </div>`;
            }).join('') + `</div><p class="aviso">Um jeito de gastar as moedas que sobram, sem limite. É sorte: quase sempre volta menos do que custou, e só de vez em quando vem algo bem bom. O que vem dos baús não conta nas moedas do evento, e vendido no celeiro dá as moedas, mas não o XP.</p>`;
    }

    /* ---------- Melhorias (fase 57): compras caras e permanentes para o fim de jogo ----------
       O catálogo vem do servidor (estado.melhorias_tipos); cada uma tem níveis, comprados em ordem. */
    function htmlLojaMelhorias() {
        const tipos = (S.melhorias_tipos || []).filter((m) => !m.mar);   // fase 62: as do mar ficam na tela do alto-mar
        if (!tipos.length) return '<p class="vazio-msg">As melhorias chegam em breve.</p>';
        const fmt = (v) => v.toLocaleString('pt-BR');
        return '<div class="lista">' + tipos.map((m) => {
            const tem = melhoriaNivel(m.id), prox = m.niveis[tem];
            const travado = prox && S.jogador.nivel < prox.nivel;
            const cadeado = travado && !tem;   // já tem um nível: o cartão fica normal, só o próximo espera
            const passos = m.niveis.map((k, i) => `<span${i < tem ? ' class="feito"' : ''}>${i < tem ? '✓' : ''}${k.texto ? esc(k.texto) : m.id === 'pes' ? '+' + k.valor + ' pé' + (k.valor > 1 ? 's' : '') : Math.round(k.valor * 100) + '%'}${k.nivel > 1 ? ` (nível ${k.nivel})` : ''}</span>`).join('');
            const falta = !prox ? null : m.id === 'cesto_bira' && (S.jogador.zonas || 0) < 3 ? 'Precisa do lago' : m.id === 'cesto_nonato' && !(S.mar && S.mar.cesto) ? 'Precisa do Seu Nonato'
                : m.id === 'barraca' && barracas() < 4 ? 'Antes, as 4 barracas' : null;   // fase 82
            const icone = { turno: retratoAjudante('colhedor', 40), cesto_bira: A.htmlTile(120, 40, 'factory'), cesto_nonato: A.htmlTile(120, 40, 'factory'),
                fila: A.htmlItem('queijaria', 40), barraca: A.htmlItem('barraca', 40) }[m.id];
            return `<div class="item${cadeado ? ' travada' : ''}">
                <span class="ico">${cadeado ? ico('cadeado', 28) : icone || A.htmlItem(m.id === 'adubo' ? 'canteiro' : 'laranjeira', 40)}</span>
                <span>
                    <span class="nome">${esc(m.nome)}${tem ? ` · ${tem}/${m.niveis.length}` : ''}</span>
                    <span class="det"><span class="txt">${esc(m.descricao)}</span></span>
                    <span class="det">${passos}</span>
                </span>
                ${!prox ? '<span class="preco">Completa</span>'
                    : travado ? `<span class="preco">${tem ? 'Próximo no n' : 'N'}ível ${prox.nivel}</span>`
                    : falta ? `<span class="preco">${falta}</span>`
                    : prox.diamantes ? `<button type="button" class="botao pequeno verde" data-comprar="melhoria:${esc(m.id)}"${(S.jogador.diamantes || 0) >= prox.diamantes ? '' : ' disabled'}>${ico('diamante', 14)} ${prox.diamantes}</button>`
                    : `<button type="button" class="botao pequeno verde" data-comprar="melhoria:${esc(m.id)}">${ico('moeda', 14)} ${fmt(prox.custo)}</button>`}
            </div>`;
        }).join('') + '</div><p class="aviso">Melhorias valem para sempre e para a fazenda toda. Cada uma tem níveis, comprados um depois do outro. As do fim são pagas com diamante. Para deixar uma oficina mais rápida, toque nela.</p>';
    }

    /* ---------- Diamantes à venda (Mercado Pago) ----------
       A Edge Function fazenda-diamantes cria a compra e devolve a página de pagamento; o
       Mercado Pago traz a pessoa de volta em fazenda.html?compra=ID e avisa a função, que
       credita os diamantes. Os pacotes e preços vêm do servidor (estado.pacotes_diamantes). */
    const reais = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',');
    /* fase 127: os selos ao lado do nome. "live": o Pedruu, o primeiro a fazer live da Fazendinha; "apoiador": quem
       comprou diamantes na vaquinha do Google Play */
    const SELOS = {
        live: { txt: '🎥 1ª live', dica: 'O primeiro a fazer live da Fazendinha' },
        apoiador: { txt: '🌱 Apoiador', dica: 'Ajudou a colocar a Fazendinha no Google Play' }
    };
    const htmlSelos = (selos) => (selos || []).filter((k) => SELOS[k]).map((k) => ` <span class="selo-nome selo-${k}" title="${esc(SELOS[k].dica)}">${SELOS[k].txt}</span>`).join('');
    // fase 127: a vaquinha do Google Play (na loja de diamantes); vem do servidor quando a aba abre
    let vaquinha = null, vaquinhaEm = 0;
    function htmlVaquinha() {
        if (!vaquinha) {
            if (Date.now() - vaquinhaEm > 60000) {
                vaquinhaEm = Date.now();
                rpc('fazenda_vaquinha', {}).then((v) => { vaquinha = v; if (painelAtual === 'loja' && abaLoja === 'diamantes') abrirPainel('loja', true); }).catch(() => {});
            }
            return '';
        }
        const meta = Number(vaquinha.meta) || 1, tem = Number(vaquinha.arrecadado) || 0, pct = Math.min(100, Math.round(tem / meta * 100));
        const eu = (S.jogador.selos || []).includes('apoiador');
        return `<div class="vaquinha">
            <p class="vaquinha-tit">🌱 Vaquinha: <b>${esc(vaquinha.titulo || 'Fazendinha no Google Play')}</b></p>
            <span class="barra-prog"><i style="width:${pct}%"></i></span>
            <p class="det">${tem >= meta ? '<b>Meta batida!</b> Obrigado a todo mundo que ajudou.' : `<b>${reais(tem)}</b> de ${reais(meta)} · ${vaquinha.apoiadores || 0} apoiador${vaquinha.apoiadores === 1 ? '' : 'es'}`}</p>
            <p class="aviso">Para a Fazendinha chegar na loja do Google Play é preciso pagar a conta de desenvolvedor do Google. Toda compra de diamantes daqui até a meta ajuda, e quem comprar ganha o selo <span class="selo-nome selo-apoiador">🌱 Apoiador</span> ao lado do nome, para sempre.${eu ? ' <b>Você já é apoiador(a): obrigado!</b>' : ''}</p>
        </div>`;
    }
    /* ---------- O que fazer com os diamantes (fase 43; preços vêm de estado.loja_diamantes) ---------- */
    const lojaD = () => (S && S.loja_diamantes) || null;
    const ativoAte = (iso) => (iso && Date.parse(iso) > agora() ? iso : null);
    // encher a energia: 1 diamante a cada 150 ⚡ que faltam (null = sem nada de energia; 0 = cheia)
    function precoEnergiaDiamantes() {
        const l = lojaD();
        if (!l || !temEletrico()) return null;
        const falta = (S.energia.capacidade || 50) - cargaAgora();
        return falta < 1 ? 0 : Math.max(1, Math.ceil(falta / l.energia.por));
    }
    const precoOficinaDiamantes = (o) => Math.max(1, Math.ceil(o.falta / 3600000) * (lojaD() ? lojaD().oficina.por_hora : 1));
    // fase 72: colher agora, 1 diamante a cada 4 h que faltam; salvar murchas, 1 a cada 25 plantas
    const horasAgora = () => (lojaD() && lojaD().agora && lojaD().agora.horas) || 0;
    const precoAgora = (i) => (horasAgora() ? Math.max(1, Math.ceil(i.resta / (horasAgora() * 3600000))) : 1);
    const nMurchas = () => S.canteiros.filter((x) => info(x).fase === 'murcho').length;
    const precoMurchas = (n = nMurchas()) => {
        const m = lojaD() && lojaD().murchas;
        return !m ? 1 : m.por ? m.preco * Math.ceil(n / m.por) : m.preco;
    };
    // botão de gastar diamantes (o primeiro toque pede para confirmar)
    const botaoDiamante = (item, preco, texto, xy = '') => `<button type="button" class="botao pequeno verde" data-usar-diamante="${item}" data-preco="${preco}"${xy}${(S.jogador.diamantes || 0) >= preco ? '' : ' disabled'}>${texto}<br>${ico('diamante', 14)} ${preco}</button>`;
    function htmlUsarDiamantes() {
        const l = lojaD();
        if (!l) return '';
        const j = S.jogador;
        const xp2 = ativoAte(j.xp2_ate), cafe = ativoAte(j.cafe_ate);
        const pacoteXp = Math.ceil(((j.xp_proximo || 0) - (j.xp_nivel || 0)) * l.xp.pct / 100);
        const hoje = j.xp_compras_hoje || 0;
        const pe = precoEnergiaDiamantes();
        const info = (txt) => `<span class="preco">${txt}</span>`;
        const linha = (icone, nome, det, acao) => `<div class="item"><span class="ico">${icone}</span>
            <span><span class="nome">${nome}</span><span class="det"><span class="txt">${det}</span></span></span>${acao || '<span></span>'}</div>`;
        const pacoteMoedas = l.moedas ? l.moedas.por_nivel * (j.nivel || 1) : 0;   // fase 79: cresce com o nível
        return `<h3 class="secao-titulo">Usar diamantes</h3><div class="lista">
            ${l.moedas ? linha(ico('moeda', 36), `Trocar por moedas: +${pacoteMoedas.toLocaleString('pt-BR')}`, `${l.moedas.preco} ${ico('diamante', 12)} viram ${l.moedas.por_nivel.toLocaleString('pt-BR')} moedas por nível seu: quanto mais alto o nível, maior o pacote.`,
                botaoDiamante('moedas', l.moedas.preco, 'Trocar')) : ''}
            ${linha(ico('xp', 36), 'XP em dobro', xp2 ? `<b>Ligado até ${hora(xp2)}</b>: todo XP vem dobrado. Comprar de novo soma mais ${l.xp2.horas} hora.`
                : `Por ${l.xp2.horas} hora, todo XP que você ganha (colher, bichos, vender, missões) vem dobrado.`, botaoDiamante('xp2', l.xp2.preco, xp2 ? '+1 hora' : 'Ligar'))}
            ${linha(ico('xp', 36), `Pacote de XP: +${pacoteXp}`, `${l.xp.pct}% do seu nível, na hora. Até ${l.xp.por_dia} por dia (hoje: ${hoje}).`,
                j.nivel >= NIVEL_MAX ? info('Nível máximo') : hoje >= l.xp.por_dia ? info('Amanhã tem mais') : botaoDiamante('xp', l.xp.preco, 'Pegar'))}
            ${linha(retratoAjudante('colhedor', 36), 'Café dos ajudantes', cafe ? `<b>Em dobro até ${hora(cafe)}</b>. Comprar de novo soma mais ${l.cafe.horas} horas.`
                : `Por ${l.cafe.horas} horas, todos os seus ajudantes trabalham em dobro.`, (S.ajudantes || []).length ? botaoDiamante('cafe', l.cafe.preco, cafe ? `+${l.cafe.horas} horas` : 'Servir') : info('Sem ajudantes'))}
            ${linha(ico('raio', 36), 'Encher a energia', `Baterias cheias na hora: 1 ${ico('diamante', 12)} a cada ${l.energia.por} ⚡ que faltam.`,
                pe == null ? info('Sem energia ainda') : pe === 0 ? info('Já está cheia') : botaoDiamante('energia', pe, 'Encher'))}
            ${linha(A.htmlItem('prensa_oleo', 36), 'Oficina na hora', `Na oficina trabalhando, toque em <b>Terminar agora</b>: ${l.oficina.por_hora} ${ico('diamante', 12)} por hora que falta.`)}
            ${l.murchas ? linha(ico('diamante', 36), 'Salvar as plantas murchas', `Todas as murchas voltam maduras, sem erva, praga ou seca: ${l.murchas.por ? `${l.murchas.preco} ${ico('diamante', 12)} a cada ${l.murchas.por} plantas` : `${l.murchas.preco} ${ico('diamante', 12)} por todas`}.`,
                nMurchas() ? botaoDiamante('murchas', precoMurchas(), 'Salvar') : info('Nada murcho')) : ''}
            ${linha(itemDe(culturas.tomate || { id: 'tomate' }, 36), 'Colher agora', `Toque numa planta crescendo e ela fica pronta na hora: ${horasAgora() ? `1 ${ico('diamante', 12)} a cada ${horasAgora()} h que faltam (pelo menos 1)` : `1 ${ico('diamante', 12)} por planta`}. Ou colha todas de uma vez.`,
                planoColherTudo().crescendo.length ? `<button type="button" class="botao pequeno verde" data-colher-tudo${j.diamantes > 0 ? '' : ' disabled'}>Colher todas<br>${ico('diamante', 14)} ${planoColherTudo().custoTodas}</button>` : info('Nada crescendo'))}
            ${linha(A.htmlAvatar({ tipo: 'fantasma' }, 36), 'Personagens especiais', 'Soldado, bárbaro, guarda, feiticeiro, fantasma, ciclope, diabinho e morcego: só com diamantes.',
                '<button type="button" class="botao pequeno creme" data-avatar-editar>Ver</button>')}
        </div>`;
    }
    /* ---------- A feira entre jogadores (fase 50) ----------
       Anunciar tira o lote do celeiro na hora; outro jogador compra o lote inteiro e você recebe na
       hora, tudo (fase 51: sem taxa). Preço por unidade entre metade e o triplo do preço de venda; o
       anúncio vale 2 dias (vencido, volta para o celeiro). Quantos anúncios: 2 por barraca; as
       barracas ficam numa pracinha na mata (A.MAPA.feira): 1 de saída, compra até 4. As ofertas vêm
       de fazenda_feira_lista. */
    let abaFeira = 'comprar', feiraDados = null, feiraFiltro = null, feiraItem = null;
    const regrasFeira = () => (S && S.feira && S.feira.regras)
        || { taxa: 0, min: 0.5, max: 3, horas: 48, por_barraca: 2, barracas_max: 4, barraca_nivel: 5, barraca_precos: [800, 1600, 2400], compras_dia: 50, qtd_max: 99 };
    const limiteFeira = () => (S.feira && S.feira.limite) || 2;
    const barracas = () => (S.feira && S.feira.barracas) || 1;
    // comprar mais uma barraca na feira (até 4)
    function dicaBarraca() {
        const r = regrasFeira(), n = barracas(), max = r.barracas_max || 4;
        if (n >= 6) return '';
        if (n >= max) return `<p class="det"><span class="txt">${A.htmlItem('barraca', 16)} Você tem ${n} barracas. A 5ª e a 6ª são com diamante: Loja → Melhorias.</span></p>`;   // fase 82
        const preco = (r.barraca_precos || [])[n - 1] || 0, nivel = r.barraca_nivel || 5;
        return S.jogador.nivel < nivel
            ? `<p class="det"><span class="txt">${A.htmlItem('barraca', 16)} No nível ${nivel} dá para comprar mais barracas na feira: cada uma dá mais ${r.por_barraca || 2} anúncios.</span></p>`
            : `<p class="det"><span class="txt">${A.htmlItem('barraca', 16)} Você tem ${n} de ${max} barracas na feira. Cada barraca nova dá mais ${r.por_barraca || 2} anúncios e mostra o que você vende.</span></p>
               <button type="button" class="botao pequeno verde" data-feira-barraca${S.jogador.moedas >= preco ? '' : ' disabled'}>Comprar barraca (${ico('moeda', 14)} ${preco})</button>`;
    }
    // fase 51: as barracas na pracinha da mata (na visita, só a primeira, sem o que está à venda)
    function atualizarFeiraMapa() {
        const f = !visita && S && S.feira;
        cena.definirFeira({ barracas: f ? f.barracas || 1 : 1, vende: f ? (f.meus || []).map((a) => A.cultura(a.item).item) : [], vagas: !!f });
    }
    // a peça do píer que também vende no celeiro (o peixe do Velho Chico) tem preço de peça na feira
    const precoPecaFeira = (id) => (S && S.pier && S.pier.receita && S.pier.receita.feira && S.pier.receita.feira[id]) || 0;
    const faixaFeira = (k) => {
        if (k.tipo === 'raro') return [k.venda, k.venda * 3];   // fase 60: igual a fazenda_feira_faixa
        if (precoPecaFeira(k.id)) return [precoPecaFeira(k.id), precoPecaFeira(k.id) * 3];   // fase 61 (a tela não sabia: só o servidor)
        const r = regrasFeira(); return [Math.max(1, Math.floor(k.venda * r.min)), Math.max(1, Math.ceil(k.venda * r.max))];
    };
    // o que dá para anunciar: o que tem no celeiro (fora a ração reservada) e vale alguma coisa
    const livreFeira = (id) => Math.max(0, naCeleiro(id) - reservaDe(id));
    const itensFeira = () => Object.keys(S.celeiro || {}).filter((id) => culturas[id] && culturas[id].venda > 0 && livreFeira(id) > 0)
        .sort((a, b) => culturas[a].nome.localeCompare(culturas[b].nome));
    function carregarFeira() {
        enfileirar([], async () => {
            feiraDados = await rpc('fazenda_feira_lista', { p_token: token, p_item: feiraFiltro });
            if (painelAtual === 'feira') abrirPainel('feira', true);
        });
    }
    function htmlFeira() {
        const r = regrasFeira();
        const abas = `<div class="painel-abas" role="tablist">${[['comprar', 'Comprar'], ['vender', 'Vender'], ['meus', `Meus anúncios (${(S.feira && S.feira.meus.length) || 0}/${limiteFeira()})`]].map(([id, txt]) =>
            `<button type="button" role="tab" data-aba-feira="${id}" class="${abaFeira === id ? 'ativa' : ''}">${txt}</button>`).join('')}</div>`;
        const nomeK = (id) => esc((culturas[id] || { nome: id }).nome);
        const resta = (ate) => fmtTempo(Date.parse(ate) - agora());
        let corpo = '';
        if (abaFeira === 'comprar') {
            if (!feiraDados) corpo = '<p class="vazio-msg">Abrindo a feira…</p>';
            else {
                const filtros = feiraDados.itens.length ? `<div class="feira-filtros">${[null, ...feiraDados.itens].map((id) =>
                    `<button type="button" class="botao pequeno ${feiraFiltro === id ? 'verde' : 'creme'}" data-feira-filtro="${id || ''}">${id ? `${itemDe(culturas[id] || { id }, 16)} ${nomeK(id)}` : 'Tudo'}</button>`).join('')}</div>` : '';
                corpo = filtros + (feiraDados.ofertas.length ? '<div class="lista">' + feiraDados.ofertas.map((o) => {
                    const total = o.qtd * o.preco, k = culturas[o.item] || { id: o.item, nome: o.item, venda: 0 };
                    return `<div class="item"><span class="ico">${itemDe(k, 36)}</span>
                        <span><span class="nome">${o.qtd} × ${nomeK(o.item)}</span>
                            <span class="det"><span>${moeda(numero(o.preco))} cada (na venda normal, ${numero(k.venda)})</span><span>de ${A.htmlAvatar(o.avatar, 16)} <span class="feira-vendedor">${esc(o.vendedor)}</span></span><span>acaba em ${resta(o.ate)}</span>${o.reservado_ate ? `<span class="feira-reservado">separado pra você até ${hora(o.reservado_ate)}</span>` : ''}</span></span>
                        <button type="button" class="botao pequeno verde" data-feira-comprar="${o.id}"${S.jogador.moedas >= total ? '' : ' disabled'}>Comprar<br>${ico('moeda', 14)} ${numero(total)}</button></div>`;
                }).join('') + '</div>' : '<p class="vazio-msg">Ninguém está vendendo isso agora. Volte daqui a pouco!</p>');
            }
        } else if (abaFeira === 'vender') {
            const itens = itensFeira();
            if (!itens.length) corpo = '<p class="vazio-msg">O seu celeiro não tem nada para anunciar agora (a ração reservada fica).</p>';
            else if (((S.feira && S.feira.meus) || []).length >= limiteFeira()) {
                corpo = `<p class="vazio-msg">Os seus ${limiteFeira() === 1 ? 'lugar' : `${limiteFeira()} lugares`} na feira ${limiteFeira() === 1 ? 'está ocupado' : 'estão ocupados'}. Espere vender ou cancele um em Meus anúncios.</p>` + dicaBarraca();
            } else {
                if (!itens.includes(feiraItem)) feiraItem = itens[0];
                const k = culturas[feiraItem], [min, max] = faixaFeira(k), livre = livreFeira(feiraItem);
                corpo = `<div class="feira-form">
                    <label>Item <select data-feira-item>${itens.map((id) => `<option value="${esc(id)}"${id === feiraItem ? ' selected' : ''}>${nomeK(id)} (${livreFeira(id)})</option>`).join('')}</select></label>
                    <label>Quantidade <input type="number" id="feiraQtd" min="1" max="${Math.min(livre, r.qtd_max)}" value="${Math.min(livre, 10)}"></label>
                    <label>Preço de cada <input type="number" id="feiraPreco" min="${min}" max="${max}" value="${Math.min(max, Math.max(min, Math.round(k.venda * 1.2)))}"></label>
                    <p class="det"><span class="txt">${itemDe(k, 16)} ${ehRaro(k) ? `Item raro: não vende no celeiro. Na feira, entre ${numero(min)} e ${numero(max)}, e você recebe tudo.`
                        : precoPecaFeira(k.id) ? `Na venda normal, ${moeda(k.venda)} cada. Na feira tem preço de peça do píer: entre ${numero(min)} e ${numero(max)}, e você recebe tudo.`
                        : `Na venda normal, ${moeda(k.venda)} cada. Na feira, entre ${numero(min)} e ${numero(max)}, e você recebe tudo.`}</span></p>
                    <button type="button" class="botao verde" data-feira-anunciar>Anunciar</button>
                </div>`;
            }
        } else {
            const meus = (S.feira && S.feira.meus) || [], vendidos = (S.feira && S.feira.vendidos) || [];
            corpo = meus.length ? '<div class="lista">' + meus.map((a) => `<div class="item"><span class="ico">${itemDe(culturas[a.item] || { id: a.item }, 36)}</span>
                <span><span class="nome">${a.qtd} × ${nomeK(a.item)}</span><span class="det"><span>${moeda(numero(a.preco))} cada · total ${numero(a.qtd * a.preco)}</span><span>acaba em ${resta(a.ate)}</span>${a.para ? `<span class="feira-reservado">separado para ${esc(a.para)} até ${hora(a.reservado_ate)}</span>` : ''}</span></span>
                <button type="button" class="botao pequeno creme" data-feira-cancelar="${a.id}">Cancelar</button></div>`).join('') + '</div>'
                : '<p class="vazio-msg">Nenhum anúncio aberto. Na aba Vender você coloca um lote do celeiro à venda.</p>';
            corpo += dicaBarraca();
            // fase 51: quem comprou (os últimos 7 dias)
            if (vendidos.length) corpo += '<h3 class="secao-titulo">Vendidos</h3><div class="lista">' + vendidos.map((v) => `<div class="item"><span class="ico">${itemDe(culturas[v.item] || { id: v.item }, 28)}</span>
                <span><span class="nome"><b>${esc(v.comprador || 'Alguém')}</b> comprou ${v.qtd} × ${nomeK(v.item)}</span><span class="det"><span>+${moeda(v.total)}</span><span>há ${fmtTempo(agora() - Date.parse(v.em))}</span></span></span></div>`).join('') + '</div>';
        }
        const lim = limiteFeira();
        return abas + corpo + `<p class="aviso">Na feira você compra de outros jogadores o que falta para as suas receitas e vende o que sobra, recebendo tudo. Preço entre metade e o triplo da venda normal (os itens raros vão do mínimo deles, de 50 mil para cima, até o triplo; o peixe do Velho Chico, peça do píer, de 50 a 150 mil); o anúncio dura ${r.horas / 24} dias (vencido, volta para o celeiro). O que você compra aqui serve para receitas, entregas e missões; revendido ao jogo, dá as moedas mas não o XP. Você pode ter ${lim} anúncios: ${r.por_barraca || 2} por barraca (as suas ficam na mata, à esquerda do celeiro).</p>`;
    }
    /* ---------- Calendário de resgate diário (fase 69) ----------
       28 dias: um resgate por dia (de Brasília); faltou, não perde (pega o seguinte). A trilha dourada
       (com diamantes) dá um prêmio a mais por dia e, no dia 28, o Fazendeiro de ouro. */
    const calendarioPronto = () => !!(S && S.calendario && S.calendario.pode);
    const hojeBrasilia = () => new Date(agora() - 3 * 3600e3).toISOString().slice(0, 10);
    let calendarioChecado = false;
    function checarCalendario(estado) {
        if (calendarioChecado || !estado.calendario) return;
        calendarioChecado = true;
        if (!estado.calendario.pode || store.get(LS.calendarioVisto) === hojeBrasilia()) return;
        store.set(LS.calendarioVisto, hojeBrasilia());   // abre sozinho uma vez por dia
        if (!painelAtual) abrirPainel('calendario');
        else paineisDepois.push('calendario');
    }
    const tempoCal = (m) => (m % 60 ? `${m} min` : `${m / 60} h`);
    // um prêmio da tabela (moedas por nível): a figura, o texto curto (na casinha) e o longo
    function premioCal(p) {
        const n = (S && S.jogador.nivel) || 1;
        if ((p.tipo === 'xp' || p.tipo === 'xp2') && n >= NIVEL_MAX) p = { tipo: 'moedas', qtd: 50 };   // igual ao servidor
        const k = p.item ? culturas[p.item] || { id: p.item, nome: p.item } : null;
        switch (p.tipo) {
            case 'moedas': { const m = p.qtd * Math.max(Math.floor(presenteNivel(n) / 10), 1);   // fase 70: um décimo do presente do nível
                return { html: ico('moeda', 16), curto: numero(m), longo: `${numero(m)} moedas` }; }
            case 'diamantes': return { html: ico('diamante', 16), curto: String(p.qtd), longo: `${p.qtd} diamantes` };
            case 'xp': return { html: ico('xp', 16), curto: `${p.qtd}%`, longo: `${p.qtd}% do XP do nível` };
            case 'xp2': return { html: ico('xp', 16), curto: `vale ×2 ${tempoCal(p.qtd)}`, longo: `vale de XP em dobro por ${tempoCal(p.qtd)} (use quando quiser)` };   // fase 84
            case 'cafe': return { html: itemDe(culturas.cafe || { id: 'cafe' }, 16), curto: `vale ${tempoCal(p.qtd)}`, longo: `vale de café dos ajudantes por ${tempoCal(p.qtd)} (use quando quiser)` };
            case 'item': return { html: itemDe(k, 16), curto: String(p.qtd), longo: `${p.qtd} ${nomeQtd(k, p.qtd)}` };
            case 'avatar': return { html: A.htmlAvatar({ tipo: p.avatar }, 18), curto: 'novo!', longo: `o ${(A.AVATAR_TIPOS[p.avatar] || {}).nome || 'personagem'} (exclusivo)` };
            default: return { html: '', curto: '', longo: '' };
        }
    }
    // o que o servidor entregou de fato (moedas já vezes o nível)
    function textoGanho(g) {
        if (!g) return '';
        const k = g.item ? culturas[g.item] || { id: g.item, nome: g.item } : null;
        return g.tipo === 'moedas' ? `${ico('moeda', 14)} ${numero(g.qtd)}`
            : g.tipo === 'diamantes' ? `${ico('diamante', 14)} ${g.qtd}`
            : g.tipo === 'xp' ? `+${numero(g.qtd)} ${ico('xp', 14)}`
            : g.tipo === 'vale' ? `vale de ${g.vale === 'xp2' ? 'XP em dobro' : 'café dos ajudantes'} por ${tempoCal(g.qtd)} (guardado: use quando quiser)`   // fase 84
            : g.tipo === 'xp2' ? `XP em dobro por ${tempoCal(g.qtd)}`
            : g.tipo === 'cafe' ? `café dos ajudantes por ${tempoCal(g.qtd)}`
            : g.tipo === 'item' ? `${g.qtd} ${itemDe(k, 14)} ${esc(nomeQtd(k, g.qtd))}`
            : g.tipo === 'avatar' ? `${A.htmlAvatar({ tipo: g.avatar }, 16)} ${esc((A.AVATAR_TIPOS[g.avatar] || {}).nome || 'personagem novo')}!` : '';
    }
    function htmlCalendario() {
        const c = S.calendario;
        if (!c) return '<p class="vazio-msg">O calendário chega com a próxima atualização do servidor.</p>';
        const total = c.regras.dias, proximo = c.dia + 1;
        const casa = (dia) => {
            const p = c.premios[dia - 1], g = p.g.map(premioCal), d = p.d.map(premioCal);
            const estado = dia <= c.dia ? 'feito' : dia === proximo && c.pode ? 'hoje' : 'futuro';
            const titulo = `Dia ${dia}: ${g.map((x) => x.longo).join(' + ')}. Dourada: ${d.map((x) => x.longo).join(' + ')}`;
            return `<div class="cal-dia ${estado}${dia % 7 === 0 ? ' grande' : ''}" title="${esc(titulo)}" data-cal-dia="${dia}">
                <span class="cal-num">${dia}</span>
                <span class="cal-g">${g.map((x) => x.html).join('')}<span class="cal-q">${g.map((x) => esc(x.curto)).join(' ')}</span></span>
                <span class="cal-d${c.dourado ? '' : ' trancado'}">${d.map((x) => x.html).join('')}</span>
            </div>`;
        };
        const meiaNoite = () => { const b = new Date(agora() - 3 * 3600e3); return Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate() + 1) + 3 * 3600e3 - agora(); };
        const acao = c.pode
            ? `<button type="button" class="botao verde" data-cal-resgatar>Pegar o prêmio do dia ${proximo}</button>`
            : `<p class="det">Prêmio de hoje já pego. O dia ${proximo > total ? 1 : proximo} libera em ${fmtTempo(meiaNoite())}.</p>`;
        const preco = c.regras.dourado, tem = (S.jogador.diamantes || 0) >= preco;
        const dourado = c.dourado
            ? `<p class="cal-dourado-ok">${ico('brilho', 14)} Trilha dourada liberada neste ciclo: você ganha os dois prêmios todo dia.</p>`
            : `<div class="cal-dourado"><span><b>Trilha dourada</b>: um prêmio a mais todo dia (XP em dobro, café dos ajudantes, pacotes de XP, raros e 50 ${ico('diamante', 12)} de volta) e, no dia 28, o <b>Fazendeiro de ouro</b>, que só sai aqui.${c.dia ? ` Liberando agora, já ganha os prêmios dourados dos ${c.dia} dias que você pegou.` : ''}</span>
                <button type="button" class="botao ${tem ? 'verde' : 'creme'}" data-cal-dourado>${tem ? `Liberar por ${ico('diamante', 14)} ${preco}` : `Faltam ${ico('diamante', 14)} ${preco - (S.jogador.diamantes || 0)}: comprar diamantes`}</button></div>`;
        return `<p class="det">Ciclo ${c.ciclo} · ${c.dia} de ${total} dias pegos. Um prêmio por dia; se faltar um dia, não perde: pega o seguinte.</p>
            <div class="cal-grade">${Array.from({ length: total }, (_, k) => casa(k + 1)).join('')}</div>
            <p class="det">Em cima, o grátis; embaixo, o da trilha dourada. Toque numa casinha para ver o prêmio.</p>
            <div class="rodape-painel"><span></span>${acao}</div>
            ${dourado}
            ${htmlVales() || '<p class="det">O café e o XP em dobro do calendário viram <b>vales</b>: ficam guardados e você liga quando quiser (aqui ou na Loja → Diamantes).</p>'}`;
    }

    /* ---------- Chat (fase 67) ----------
       As mensagens da última hora (fazenda_chat). Com o painel aberto, busca só as novas de 5 em 5 s
       (direto no rpc, sem a fila das ações), e só redesenha a lista (o que você digita fica). */
    const chat = { msgs: [], ultimo: 0, regras: null, pode: false, admin: false, atendidos: {} };
    let chatTimer = null, chatBuscando = false, chatEnviando = false, chatPedindo = false, chatPedidoItem = null, chatPedidoQtd = 10, chatPedidoPreco = null, chatAssinatura = '';
    const silenciados = () => { try { return JSON.parse(store.get(LS.chatSilencio) || '[]'); } catch { return []; } };
    function chatNaoLido() { return painelAtual !== 'chat' && !!(S && S.chat && S.chat.ultimo) && S.chat.ultimo > (Number(store.get(LS.chatVisto)) || 0); }
    function marcarChatLido() {
        const ult = Math.max(chat.ultimo || 0, (S && S.chat && S.chat.ultimo) || 0);
        if (ult > (Number(store.get(LS.chatVisto)) || 0)) store.set(LS.chatVisto, String(ult));
        const b = $('hudChat');
        if (b) b.hidden = true;
        atualizarAlertaMenu();
    }
    async function carregarChat(completo) {
        if (chatBuscando) return;
        chatBuscando = true;
        try {
            const tudo = completo || !chat.msgs.length;
            const r = await rpc('fazenda_chat', { p_token: token, p_depois: tudo ? null : chat.ultimo });
            const primeira = !chat.regras;
            Object.assign(chat, { regras: r.regras, pode: r.pode_escrever, admin: r.admin, atendidos: r.atendidos || {} });
            if (tudo) chat.msgs = r.mensagens || [];
            else {
                const fora = new Set(r.apagadas || []);
                chat.msgs = chat.msgs.filter((m) => !fora.has(m.id)).concat(r.mensagens || []);
            }
            const desde = agora() - (chat.regras.minutos || 60) * 60000;   // passou de 1 hora, some daqui também
            chat.msgs = chat.msgs.filter((m) => Date.parse(m.em) >= desde).slice(-120);
            chat.ultimo = chat.msgs.reduce((a, m) => Math.max(a, m.id), chat.ultimo || 0);
            if (painelAtual !== 'chat') return;
            marcarChatLido();
            if (primeira) abrirPainel('chat', true);   // agora sabe se pode escrever: monta o formulário
            else desenharChat();
        } catch (e) {
            if (completo && painelAtual === 'chat') { const l = $('chatLista'); if (l && !chat.msgs.length) l.innerHTML = `<p class="vazio-msg">${esc(e.message)}</p>`; }
        } finally {
            chatBuscando = false;
        }
    }
    function agendarChat() {
        clearTimeout(chatTimer);
        chatTimer = setTimeout(async () => {
            if (painelAtual !== 'chat') return;   // fechou: para de buscar
            if (!document.hidden && Date.now() - mexeuEm < 5 * 60000) await carregarChat(false);
            agendarChat();
        }, 10000);   // fase 71: de 10 em 10 s (eram 5: pesava no servidor)
    }
    function htmlPedidoChat(m, eu) {
        const p = m.pedido, k = culturas[p.item] || { id: p.item, nome: p.item };
        const quem = chat.atendidos[m.id] || [], ja = quem.reduce((a, x) => a + x.qtd, 0), falta = p.qtd - ja;
        const pode = Math.min(livreFeira(p.item), falta);
        let acao;
        if (eu) acao = ja ? `<button type="button" class="botao pequeno verde" data-chat-feira="${esc(p.item)}">Ver na feira</button>` : '<small>esperando alguém</small>';
        else if (falta <= 0) acao = '<small>pedido completo</small>';
        else if (pode > 0) acao = `<input type="number" min="1" max="${pode}" value="${pode}" data-chat-qtd="${m.id}" aria-label="Quantos vender"><button type="button" class="botao pequeno verde" data-chat-vender="${m.id}">Vender pra ${esc(m.apelido)}</button>`;
        else acao = `<small>você não tem ${esc(nomeQtd(k, 2))} sobrando</small>`;
        return `<div class="chat-pedido">${itemDe(k, 28)}<span class="txt">Procuro <b>${p.qtd} ${esc(nomeQtd(k, p.qtd))}</b>, pago ${moeda(p.preco)} cada${quem.length
            ? `<br><small>atendido por ${quem.map((x) => `${esc(x.apelido)} (${x.qtd})`).join(', ')}</small>` : ''}</span><span class="acao">${acao}</span></div>`;
    }
    function htmlMsgChat(m) {
        const eu = m.jogador === S.jogador.id, acoes = [];
        if (!eu) acoes.push(`<button type="button" data-visitar="${esc(m.jogador)}">visitar</button>`, `<button type="button" data-chat-silenciar="${esc(m.jogador)}">silenciar</button>`);
        if (eu || chat.admin) acoes.push(`<button type="button" data-chat-apagar="${m.id}">apagar</button>`);
        return `<div class="chat-msg${eu ? ' eu' : ''}">
            <div class="chat-quem">${A.htmlAvatar(m.avatar, 20)} <b>${esc(m.apelido)}</b>${htmlSelos(m.selos)}<small>nv ${m.nivel}${m.admin ? ' · admin' : ''} · ${tempoAtras(m.em)}</small><span class="chat-acoes">${acoes.join('')}</span></div>
            ${m.texto ? `<div class="chat-texto">${esc(m.texto)}</div>` : ''}${m.pedido ? htmlPedidoChat(m, eu) : ''}
        </div>`;
    }
    // redesenha a lista só quando muda alguma coisa (e uma vez por minuto, pelo "há N min"), guardando as quantidades digitadas
    function desenharChat(forca) {
        const lista = $('chatLista');
        if (!lista || !S) return;
        const sil = silenciados(), msgs = chat.msgs.filter((m) => !sil.includes(m.jogador));
        const assinatura = JSON.stringify([msgs.map((m) => m.id), chat.atendidos, sil, Math.floor(agora() / 60000), chat.regras ? 1 : 0]);
        if (!forca && assinatura === chatAssinatura) return;
        chatAssinatura = assinatura;
        const perto = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 80;
        const digitado = {};
        lista.querySelectorAll('[data-chat-qtd]').forEach((i) => { digitado[i.dataset.chatQtd] = i.value; });
        lista.innerHTML = msgs.length ? msgs.map(htmlMsgChat).join('')
            : `<p class="vazio-msg">${chat.regras ? 'Ninguém falou nada na última hora. Puxe assunto!' : 'Abrindo o chat…'}</p>`;
        lista.querySelectorAll('[data-chat-qtd]').forEach((i) => { if (digitado[i.dataset.chatQtd] != null) i.value = digitado[i.dataset.chatQtd]; });
        if (perto || forca) lista.scrollTop = lista.scrollHeight;
    }
    // o que dá para pedir: tudo que tem preço na feira
    const nomePedido = (id) => esc((culturas[id] || { nome: id }).nome);
    const itensPedido = () => Object.values(culturas).filter((k) => k.venda > 0).map((k) => k.id).sort((a, b) => nomePedido(a).localeCompare(nomePedido(b)));
    function htmlPedirChat() {
        const itens = itensPedido();
        if (!itens.includes(chatPedidoItem)) chatPedidoItem = itens.includes('tomate') ? 'tomate' : itens[0];
        const k = culturas[chatPedidoItem], [min, max] = faixaFeira(k);
        return `<div class="chat-pedir">
            <label>O que você procura <select data-chat-item>${itens.map((id) => `<option value="${esc(id)}"${id === chatPedidoItem ? ' selected' : ''}>${nomePedido(id)}</option>`).join('')}</select></label>
            <label>Quantos <input type="number" id="chatQtd" min="1" max="99" value="${chatPedidoQtd}"></label>
            <label>Pago cada <input type="number" id="chatPreco" min="${min}" max="${max}" value="${Math.min(max, Math.max(min, chatPedidoPreco || k.venda))}"></label>
            <p class="det">${itemDe(k, 16)} Na venda normal, ${moeda(k.venda)}. Pode oferecer de ${numero(min)} a ${numero(max)} cada.</p>
        </div>`;
    }
    function htmlChat() {
        const r = chat.regras || {}, sil = silenciados().length;
        const escrever = !chat.regras ? ''
            : !chat.pode ? `<p class="aviso">${ico('cadeado', 14)} Você já lê o chat; para escrever, chegue ao nível ${r.nivel}.</p>`
            : `${chatPedindo ? htmlPedirChat() : ''}
               <form class="chat-form" data-chat-form autocomplete="off">
                   <input type="text" id="chatTexto" maxlength="${r.letras || 120}" enterkeyhint="send" placeholder="${chatPedindo ? 'Um recado junto (opcional)' : 'Escreva para todo mundo…'}">
                   <button type="submit" class="botao pequeno verde">${chatPedindo ? 'Pedir' : 'Enviar'}</button>
                   <button type="button" class="botao pequeno creme" data-chat-pedir>${chatPedindo ? 'Só texto' : `${ico('moeda', 14)} Pedir item`}</button>
               </form>`;
        return `<div class="chat-lista" id="chatLista"></div>${escrever}
            <p class="det">As mensagens somem em 1 hora. Sem palavrão e sem link. Quem atende o seu pedido põe o lote na barraca dele, separado para você por ${r.reserva_horas || 2} h.${sil
                ? ` <button type="button" class="botao pequeno creme" data-chat-dessilenciar>Mostrar ${sil === 1 ? 'quem silenciei' : `os ${sil} silenciados`}</button>` : ''}</p>`;
    }
    async function enviarChat() {
        const inp = $('chatTexto'), texto = ((inp && inp.value) || '').trim();
        const args = { p_token: token, p_texto: texto };
        if (chatPedindo) {
            const k = culturas[chatPedidoItem], [min, max] = faixaFeira(k);
            const qtd = Number(($('chatQtd') || {}).value), preco = Number(($('chatPreco') || {}).value);
            if (!(qtd >= 1 && qtd <= 99)) return toast('Quantidade entre 1 e 99.', 'erro');
            if (!(preco >= min && preco <= max)) return toast(`Preço de cada entre ${numero(min)} e ${numero(max)}.`, 'erro');
            Object.assign(args, { p_item: chatPedidoItem, p_qtd: qtd, p_preco: preco });
        } else if (!texto) return;
        if (chatEnviando) return;
        chatEnviando = true;
        try {
            await rpc('fazenda_chat_enviar', args);
            if (inp) inp.value = '';
            if (chatPedindo) { chatPedindo = false; chatPedidoQtd = 10; chatPedidoPreco = null; abrirPainel('chat', true); }
            await carregarChat(false);
            const l = $('chatLista');
            if (l) l.scrollTop = l.scrollHeight;
        } catch (e) {
            tratarErro(e);
        } finally {
            chatEnviando = false;
        }
    }
    // fase 68: o que a radiação do reator fez (o servidor manda uma vez só)
    function avisarRadiacao(estado) {
        for (const r of estado.radiacao || []) {
            const t = tipoAnimal(r.animal), nome = esc(t ? t.nome.toLowerCase() : r.animal), k = culturas[r.produto] || { id: r.produto, nome: r.produto || '' };
            const fem = FEMEA.has(r.animal), o = fem ? 'a' : 'o';
            if (r.evento === 'radioativo') {
                const ainda = Date.parse(r.em) + 30 * 60000 > agora();
                toast(`${ico('raio', 16)} O reator deixou ${fem ? 'a sua' : 'o seu'} ${nome} <b>radioativ${o}</b>: ${ainda ? `por meia hora ${fem ? 'ela' : 'ele'} dá 1 ${esc(k.nome.toLowerCase())} a cada 2 minutos` : `${fem ? 'ela' : 'ele'} deu ${r.qtd} ${esc(nomeQtd(k, r.qtd))} em meia hora`}, direto no celeiro!`, 'festa', 'importante');
            } else {
                som.tocar('erro');
                toast(`${spr(A.ANIMAL[r.animal] || 122, 18)} ${fem ? 'A' : 'O'} ${nome} radioativ${o} não resistiu à radiação do reator. Compre ${fem ? 'outra' : 'outro'} na loja.`, undefined, 'importante');
            }
        }
    }
    function avisarReservas(estado) {
        for (const rv of ((estado.chat && estado.chat.reservas) || []).filter((x) => x.nova)) {
            const k = culturas[rv.item] || { id: rv.item, nome: rv.item };
            toast(`${itemDe(k, 18)} <b>${esc(rv.vendedor)}</b> separou ${rv.qtd} ${esc(nomeQtd(k, rv.qtd))} pra você na feira, até ${hora(rv.ate)}. Abra a Feira para comprar.`, 'festa', 'importante');
        }
    }
    function avisarFeira(estado) {
        for (const v of (estado.feira && estado.feira.vendas_novas) || []) {
            toast(`${ico('moeda', 16)} <b>${esc(v.comprador || 'Alguém')}</b> comprou na feira os seus ${v.qtd} ${itemDe(culturas[v.item] || { id: v.item }, 16)}: +${v.recebeu} ${ico('moeda', 14)}`, 'festa', 'importante');
        }
    }

    /* ---------- Metas de nível (fase 49) ----------
       Tudo o que cada nível libera vira meta (estado.metas, montado no servidor): construir cada
       oficina, máquina, coisa de energia, cercado e árvore do pomar; ter cada bicho; contratar cada
       ajudante; comprar cada terreno; ocupar os canteiros. Com tudo em dia até o nível de agora,
       +50% de XP até o próximo (jogador.bonus_nivel). */
    const bonusMetas = () => !!S && S.jogador.bonus_nivel != null && S.jogador.bonus_nivel === S.jogador.nivel;
    const metasDoNivelFaltando = () => (S && S.metas ? S.metas.filter((m) => m.nivel === S.jogador.nivel && !m.feito).length : 0);
    function descreverMeta(m) {
        if (m.tipo === 'construir') { const it = tipoItem(m.id) || { nome: m.id }; return { icone: A.htmlItem(m.id, 32), txt: `Construa: <b>${esc(it.nome)}</b>`, ir: `data-meta-construir="${esc(m.id)}"` }; }
        if (m.tipo === 'bicho') { const t = tipoAnimal(m.id) || { nome: m.id }; return { icone: spr(A.ANIMAL[m.id], 32), txt: `Tenha: <b>${esc(t.nome)}</b> (precisa do cercado)`, ir: 'data-meta-loja="animais"' }; }
        if (m.tipo === 'ajudante') { const h = tipoAjudante(m.id) || { nome: m.id, papel: '' }; return { icone: retratoAjudante(m.id, 32), txt: `Contrate: <b>${esc(h.nome)}</b> ${h.papel ? `(${esc(h.papel.toLowerCase())})` : ''}`, ir: 'data-meta-loja="ajudantes"' }; }
        if (m.tipo === 'terreno') { const z = zonasVenda().find((x) => String(x.n) === String(m.id)) || { nome: `Terreno ${m.id}` }; return { icone: spr(39, 32), txt: `Compre o terreno: <b>${esc(z.nome)}</b>`, ir: 'data-meta-loja="terrenos"' }; }
        return { icone: A.htmlItem('canteiro', 32), txt: `Use todos os canteiros do nível: <b>${m.tem} de ${m.max}</b>`, ir: 'data-meta-construir="canteiro"' };
    }
    function htmlMetas() {
        const metas = S.metas || [], n = S.jogador.nivel;
        if (!metas.length) return '<p class="vazio-msg">As metas chegam em breve.</p>';
        const linha = (m) => {
            const d = descreverMeta(m);
            return `<div class="item${m.feito ? ' meta-feita' : ''}"><span class="ico">${d.icone}</span>
                <span><span class="nome">${d.txt}</span><span class="det"><span>Nível ${m.nivel}</span></span></span>
                ${m.feito ? '<span class="preco">✓ Feito</span>' : `<button type="button" class="botao pequeno verde" ${d.ir}>Ir</button>`}</div>`;
        };
        const doNivel = metas.filter((m) => m.nivel === n);
        const deTras = metas.filter((m) => m.nivel < n && !m.feito);
        const feitas = metas.filter((m) => m.nivel < n && m.feito).length;
        const faltam = metas.filter((m) => !m.feito).length;
        return `${bonusMetas()
                ? (n >= 20   // fase 57: fazenda completa
                    ? `<p class="aviso"><b>Fazenda completa!</b> Até o nível ${n + 1}, todo XP vem com <b>+75%</b>, e cada colheita sua dá <b>+2 XP</b> a mais (o de arar e plantar). No próximo nível chegam metas novas: cumpra de novo para manter o bônus.</p>`
                    : `<p class="aviso"><b>Tudo em dia!</b> Até o nível ${n + 1}, todo XP vem com <b>+50%</b>. No próximo nível chegam metas novas: cumpra de novo para manter o bônus.</p>`)
                : `<p class="aviso">Faltam <b>${faltam}</b> meta${faltam === 1 ? '' : 's'}. Com tudo o que o seu nível libera em dia, você ganha <b>${n >= 20 ? '+75% de XP e +2 XP em cada colheita' : '+50% de XP'}</b> até o próximo nível.</p>`}
            <h3 class="secao-titulo">Nível ${n}</h3><div class="lista">${doNivel.map(linha).join('')}</div>
            ${deTras.length ? `<h3 class="secao-titulo">Ficaram para trás (${deTras.length})</h3><div class="lista">${deTras.map(linha).join('')}</div>` : ''}
            ${feitas ? `<p class="det">${feitas} meta${feitas === 1 ? '' : 's'} dos níveis anteriores já cumprida${feitas === 1 ? '' : 's'}.</p>` : ''}`;
    }
    // leva direto ao modo construir com o item escolhido
    function irConstruir(id) {
        const it = tipoItem(id);
        if (!it) return;
        if (it.nivel_min > S.jogador.nivel) return toast(`${esc(it.nome)} libera no nível ${it.nivel_min}.`);
        fecharPainel();
        abrirConstrucao();
        constr.aba = id === 'canteiro' ? 'plantacao' : it.categoria;
        constr.tipo = it.id;
        desenharPaleta();
        atualizarModo();
        mostrarStatus(id === 'canteiro'
            ? `${A.htmlItem('canteiro', 22)} Canteiro: toque nos quadrados livres (sobram ${canteirosLivres()}).`
            : `${A.htmlItem(it.id, 22)} ${esc(it.nome)} (${cercadoGratis(it) ? 'o seu sai de graça' : moeda(it.custo)}): toque num lugar livre para colocar.`);
    }

    function usarDiamantes(item, x, y) {
        const num = (v) => (v == null || v === '' ? null : Number(v));
        return enfileirar([], async () => {
            const r = await rpc('fazenda_usar_diamantes', { p_token: token, p_item: item, p_x: num(x), p_y: num(y) });
            aplicarEstado(r.estado);
            som.tocar('moeda');
            const j = r.estado.jogador;
            const msg = {
                xp2: `XP em dobro até ${hora(j.xp2_ate)}!`, xp: `+${r.xp} ${ico('xp', 14)}!`,
                cafe: `Café servido: os ajudantes trabalham em dobro até ${hora(j.cafe_ate)}!`,
                moedas: `+${moeda((((lojaD() || {}).moedas || {}).por_nivel * (j.nivel || 1) || 0).toLocaleString('pt-BR'))} na conta!`,
                energia: 'Baterias cheias!', oficina: 'Receita pronta na hora!', murchas: 'As plantas murchas voltaram, prontas para colher!'
            }[item];
            toast(`${ico('diamante', 16)} −${r.diamantes} · ${msg}`, 'festa');
            if (painelAtual) abrirPainel(painelAtual, true);
        });
    }

    function htmlLojaDiamantes() {
        const pacotes = S.pacotes_diamantes || [];
        const usar = htmlUsarDiamantes();
        if (!pacotes.length && !usar) return '<p class="vazio-msg">Os diamantes chegam em breve.</p>';
        return `<p>Você tem <b>${S.jogador.diamantes || 0}</b> ${ico('diamante', 14)}. Ganha 5 a cada nível${ANUNCIO.ligado ? ' e 1 por anúncio' : ''}.</p>
            ${pacotes.length ? htmlVaquinha() : ''}${htmlVales()}${usar}${htmlLojaRaros()}${pacotes.length ? `<h3 class="secao-titulo">Comprar diamantes</h3>` : ''}
            <div class="lista">` + pacotes.map((p) => `<div class="item">
                <span class="ico">${ico('diamante', 36)}</span>
                <span><span class="nome">${p.diamantes} diamantes</span><span class="det">${p.bonus ? `<span class="bonus-txt">+${p.bonus} de bônus</span>` : ''}<span>${lojaD() ? `dá para ${Math.floor(p.diamantes / lojaD().cafe.preco)} cafés dos ajudantes (${lojaD().cafe.horas} h cada)` : ''}</span></span></span>
                <button type="button" class="botao pequeno verde" data-diamantes="${esc(p.id)}">${reais(p.valor)}</button>
            </div>`).join('') + `</div>
            <p class="aviso">O pagamento é no Mercado Pago (Pix, cartão ou saldo): a fazenda não vê os dados do seu cartão. Os diamantes caem assim que o pagamento é aprovado. Também dá para ganhar: 5 a cada nível${ANUNCIO.ligado ? ' e 1 por anúncio' : ''}. <a href="privacidade.html" target="_blank" rel="noopener">Como funciona a compra</a></p>`;
    }
    // fase 84 (D9): os materiais raros do píer e do barco, até 2 compras por semana
    const precoRaro = (k, l) => Math.ceil((k.venda || 0) / l.por) * (l.mult || 1);   // (fase 123: 3x)
    function htmlLojaRaros() {
        const l = lojaD() && lojaD().raros;
        if (!l) return '';
        // fase 123: sem limite por semana (o servidor antigo ainda manda por_semana)
        const feitas = (S.social && S.social.raros_semana) || 0, acabou = l.por_semana != null && feitas >= l.por_semana;
        return `<h3 class="secao-titulo">Materiais raros${l.por_semana != null ? ` <small>(até ${l.por_semana} por semana; esta semana: ${feitas})</small>` : ''}</h3><div class="lista">`
            + l.itens.map((id) => culturas[id]).filter(Boolean).map((k) => {
                const preco = precoRaro(k, l);
                return `<div class="item"><span class="ico">${itemDe(k, 36)}</span>
                    <span><span class="nome">${esc(k.nome)}</span><span class="det"><span>Você tem ${naCeleiro(k.id)}</span><span>vale ${moeda(k.venda.toLocaleString('pt-BR'))}</span></span></span>
                    ${acabou ? '<span class="preco">Na segunda</span>' : `<button type="button" class="botao pequeno verde" data-raro="${esc(k.id)}" data-preco="${preco}"${(S.jogador.diamantes || 0) >= preco ? '' : ' disabled'}>${ico('diamante', 14)} ${preco}</button>`}</div>`;
            }).join('') + `</div><p class="det">Para o píer, a tunagem do barco, as obras da ilha e as luvas do Perks.${l.por_semana != null ? ' A semana vira na segunda.' : ' Sem limite: compre quantos quiser.'}</p>`;
    }
    // fase 84 (D10): os vales do calendário (café e XP em dobro guardados), usados quando quiser
    const nomeVale = (v) => (v.tipo === 'xp2' ? `XP em dobro ${tempoCal(v.minutos)}` : `Café dos ajudantes ${tempoCal(v.minutos)}`);
    function htmlVales() {
        const vs = (S.calendario && S.calendario.vales) || [];
        if (!vs.length) return '';
        return `<h3 class="secao-titulo">Seus vales <small>(do calendário: use quando quiser)</small></h3><div class="lista">`
            + vs.map((v) => `<div class="item"><span class="ico">${v.tipo === 'xp2' ? ico('xp', 34) : itemDe(culturas.cafe || { id: 'cafe' }, 34)}</span>
                <span><span class="nome">${esc(nomeVale(v))}</span><span class="det"><span>${v.tipo === 'xp2' ? 'todo XP que você ganha vem dobrado' : 'todos os ajudantes trabalham em dobro'}; com ele já ligado, soma o tempo</span></span></span>
                <button type="button" class="botao pequeno verde" data-vale="${v.id}">Usar</button></div>`).join('') + '</div>';
    }
    async function comprarDiamantes(pacote) {
        let res, data;
        try {
            res = await fetch(`${API}/functions/v1/fazenda-diamantes`, {
                method: 'POST',
                headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
                body: JSON.stringify({ token, pacote })
            });
            data = await res.json().catch(() => null);
        } catch {
            return toast('Sem conexão com a loja de diamantes. Tente de novo.', 'erro');
        }
        if (!res.ok || !data || !data.url) return toast(ERROS[data && data.message] || 'A loja de diamantes não respondeu. Tente daqui a pouco.', 'erro');
        location.href = data.url;   // página do Mercado Pago
    }
    // voltou do Mercado Pago: espera a aprovação (Pix costuma ser na hora) e avisa quando os diamantes caírem
    async function acompanharCompra(id) {
        for (let n = 0; n < 20; n++) {
            let r;
            try { r = await rpc('fazenda_compra_status', { p_token: token, p_compra: id }); } catch { return; }
            aplicarEstado(r.estado);
            if (r.status === 'aprovada') {
                toast(`${ico('diamante', 16)} Compra aprovada: +${r.diamantes} diamantes!`, 'festa');
                som.tocar('moeda');
                return;
            }
            if (r.status !== 'pendente') return toast('O pagamento não foi aprovado, então nenhum diamante entrou.', 'erro');
            if (n === 0) toast('Esperando o Mercado Pago aprovar o pagamento...');
            await new Promise((ok) => setTimeout(ok, 3000));
        }
        toast('O pagamento ainda está em análise. Os diamantes caem sozinhos assim que o Mercado Pago aprovar.');
    }

    /* ---------- Conta Google: ligar a fazenda e abrir ela num aparelho novo ----------
       O botão é o oficial do Google (Google Identity Services, carregado só quando aparece).
       A credencial vai para a Edge Function (rota /google), que confere a assinatura antes de
       ligar a conta à fazenda ou abrir a fazenda ligada a ela. */
    let googleScript = null, googleAcao = null;
    function carregarGoogle() {
        if (!googleScript) googleScript = new Promise((ok, falha) => {
            const s = document.createElement('script');
            s.src = 'https://accounts.google.com/gsi/client';
            s.async = true;
            s.onload = () => {
                window.google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r) => respostaGoogle(r.credential), cancel_on_tap_outside: true });
                ok();
            };
            s.onerror = () => { googleScript = null; falha(new Error('Não deu para abrir o login do Google agora.')); };
            document.head.appendChild(s);
        });
        return googleScript;
    }
    async function botaoGoogle(alvo, acao) {
        if (!GOOGLE_CLIENT_ID || !alvo) return;
        try { await carregarGoogle(); } catch (e) { alvo.textContent = e.message; return; }
        googleAcao = acao;
        alvo.innerHTML = '';
        window.google.accounts.id.renderButton(alvo, {
            theme: 'outline', size: 'large', shape: 'pill', locale: 'pt-BR',
            text: acao === 'entrar' ? 'signin_with' : 'continue_with'
        });
    }
    async function respostaGoogle(credencial) {
        const acao = googleAcao;
        let res = null, data = null;
        try {
            res = await fetch(`${API}/functions/v1/fazenda-diamantes/google`, {
                method: 'POST',
                headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
                body: JSON.stringify({ credencial, acao, token: acao === 'ligar' ? token : undefined })
            });
            data = await res.json().catch(() => null);
        } catch { /* sem conexão: cai na mensagem abaixo */ }
        if (!res || !res.ok || !data) {
            const msg = ERROS[data && data.message] || 'O login com Google não funcionou agora. Tente de novo.';
            return acao === 'entrar' ? mostrarErroEntrada(msg) : toast(msg, 'erro');
        }
        if (acao === 'entrar') {
            token = data.token;
            store.set(LS.token, token);
            aplicarEstado(data.estado);
            mostrarFazenda();
            toast('Bem-vindo(a) de volta!');
        } else {
            aplicarEstado(data.estado);
            toast(`${ico('check', 14)} Fazenda ligada ao Google: agora dá para abrir ela em qualquer aparelho.`, 'festa');
            if (painelAtual === 'conta') abrirPainel('conta', true);
        }
    }
    function htmlGoogle() {
        if (!GOOGLE_CLIENT_ID) return '';
        const conta = S.jogador.google;
        return `<h3 class="secao-titulo">Conta Google</h3>
            ${conta
                ? `<p>${ico('check', 14)} Ligada a <b>${esc(conta)}</b>. Em outro aparelho, toque em <b>Já tenho fazenda → Entrar com Google</b>.</p>
                   <p><button type="button" class="botao pequeno creme" data-google-desligar>Desligar do Google</button></p>`
                : `<p>Ligue a fazenda à sua conta Google: se perder o código ou trocar de celular, é só entrar com o Google.</p>
                   <div class="google-botao" data-google-botao></div>`}`;
    }

    const TEXTO_MISSAO = {
        colher: (n) => `Colha ${n} itens`,
        plantar: (n) => `Plante ${n} sementes`,
        cuidar: (n) => `Resolva ${n} problemas na sua fazenda`,
        vender: (n) => `Ganhe ${n} moedas vendendo`,
        animal: (n) => `Colete ${n} produtos dos animais`,
        ajudar: (n) => `Ajude vizinhos com ${n} problemas`
    };
    const ICONE_MISSAO = { colher: spr(35, 32), plantar: spr(81, 32), cuidar: spr(84, 32), vender: spr(11, 32), animal: spr(125, 32), ajudar: ico('coracao', 26) };

    function htmlMissoes() {
        const ms = S.missoes || [];
        if (!ms.length) return '<p class="vazio-msg">As missões aparecem quando o banco estiver atualizado.</p>';
        return '<div class="lista">' + ms.map((m) => {
            const pronta = m.progresso >= m.alvo;
            return `<div class="missao${m.resgatada ? ' feita' : pronta ? ' pronta' : ''}">
                <span class="ico">${ICONE_MISSAO[m.tipo] || ''}</span>
                <span>
                    <span class="nome">${TEXTO_MISSAO[m.tipo] ? TEXTO_MISSAO[m.tipo](m.alvo) : esc(m.tipo)}</span>
                    <span class="barra-prog"><i style="width:${Math.min(100, (m.progresso / m.alvo) * 100)}%"></i></span>
                    <span class="det"><span>${m.progresso}/${m.alvo}</span><span>prêmio ${moeda(m.moedas)} +${m.xp} ${ico('xp', 13)}</span></span>
                </span>
                ${m.resgatada ? `<span class="preco">${ico('check', 18)} Feita</span>`
                    : pronta ? `<button type="button" class="botao pequeno verde" data-resgatar="${m.slot}">Resgatar</button>`
                    : '<span></span>'}
            </div>`;
        }).join('') + '</div><p class="aviso">Novas missões todo dia à meia-noite (horário de Brasília).</p>';
    }

    const tempoAtras = (iso) => {
        const s = Math.max(0, (agora() - Date.parse(iso)) / 1000);
        if (s < 60) return 'agora há pouco';
        if (s < 3600) return `há ${Math.floor(s / 60)} min`;
        if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
        return `há ${Math.floor(s / 86400)} dia(s)`;
    };

    async function preencherVizinhos() {
        const alvo = $('vizConteudo');
        if (!alvo) return;
        if (abaVizinhos === 'diario') {
            const vistoAntes = Number(store.get(LS.diarioVisto)) || 0;
            alvo.innerHTML = S.diario.length
                ? '<div class="lista">' + S.diario.map((d) => `
                    <div class="diario-item${quando(d) > vistoAntes ? ' novo' : ''}">
                        <span>${d.tipo === 'roubo' ? ico('guaxinim', 24) : ico('coracao', 20)}</span>
                        <span>${textoDiario(d)}<small>${tempoAtras(d.em)}</small></span>
                        ${S.jogador.id !== d.id ? `<button type="button" class="botao pequeno creme" data-visitar="${esc(d.id)}">Visitar</button>` : '<span></span>'}
                    </div>`).join('') + '</div>'
                : '<p class="vazio-msg">Ninguém passou pela sua fazenda ainda.<br>Quando um vizinho pegar ou ajudar, aparece aqui.</p>';
            marcarDiarioVisto();
            return;
        }
        alvo.innerHTML = '<p class="vazio-msg">Carregando ranking…</p>';
        try {
            const r = await rpc('fazenda_ranking', { p_token: token });
            if (painelAtual !== 'vizinhos' || abaVizinhos !== 'ranking') return;
            alvo.innerHTML = `<p class="det" style="margin:0 0 12px">Você está em <b>${r.minha_posicao}º</b> de ${r.total} fazendas.${r.ranking.length < r.total ? ` Mostrando as ${r.ranking.length} primeiras.` : ''}</p>
                <div class="lista">` + r.ranking.map((j, n) => `
                    <div class="rank${j.eu ? ' eu' : ''}">
                        <span class="pos">${n + 1}º</span>
                        <span style="min-width:0">
                            <span class="nome">${A.htmlAvatar(j.avatar, 24)} ${esc(j.apelido)}${htmlSelos(j.selos)}${j.eu ? ' (você)' : ''}</span>
                            <span class="det"><span>Nível ${j.nivel}</span><span>${j.xp} ${ico('xp', 13)}</span><span>${moeda(j.patrimonio)}</span></span>
                        </span>
                        ${j.eu ? '<span></span>' : `<button type="button" class="botao pequeno creme" data-visitar="${esc(j.id)}">Visitar</button>`}
                    </div>`).join('') + '</div>';
        } catch (e) {
            alvo.innerHTML = `<p class="vazio-msg">${esc(e.message)}</p>`;
        }
    }

    /* ---------- Admin (fase 53) ----------
       O dono (cjesse) escolhe quem é admin; os admins banem (com motivo) e desbanem. Conta banida não
       entra mais, some do ranking, das visitas e da feira. Tudo fica no log do painel.
       Fase 55: o dono gera um código de recuperação novo para quem perdeu o seu (aparece uma vez só). */
    let adminDados = null, adminBusca = '', adminBanindo = null, adminCodigo = null;
    function carregarAdmin() {
        enfileirar([], async () => {
            adminDados = await rpc('fazenda_admin_jogadores', { p_token: token, p_busca: adminBusca || null });
            if (painelAtual === 'admin') abrirPainel('admin', true);
        });
    }
    const ACAO_ADMIN = { banir: 'baniu', desbanir: 'desbaniu', dar_admin: 'deu admin para', tirar_admin: 'tirou o admin de', novo_codigo: 'gerou um código novo para' };
    function htmlAdmin() {
        const dono = S.jogador.admin === 'dono';
        const busca = `<form class="admin-busca" data-admin-busca>
                <input type="search" id="adminBusca" placeholder="Buscar pelo apelido" value="${esc(adminBusca)}" autocomplete="off">
                <button type="submit" class="botao pequeno verde">Buscar</button>
            </form>`;
        if (!adminDados) return busca + '<p class="vazio-msg">Carregando…</p>';
        const d = adminDados;
        const lista = d.jogadores.length ? '<div class="lista">' + d.jogadores.map((j) => {
            const tags = [j.admin === 'dono' ? 'dono' : j.admin ? 'admin' : '', j.banido_em ? 'banido' : ''].filter(Boolean)
                .map((t) => `<small class="tag-admin ${t}">${t}</small>`).join(' ');
            const botoes = j.eu || j.admin === 'dono' ? '' : [
                j.admin ? '' : j.banido_em
                    ? `<button type="button" class="botao pequeno creme" data-admin-desbanir="${esc(j.id)}" data-apelido="${esc(j.apelido)}">Desbanir</button>`
                    : `<button type="button" class="botao pequeno vermelho" data-admin-banir="${esc(j.id)}">Banir</button>`,
                dono && !j.banido_em ? `<button type="button" class="botao pequeno creme" data-admin-cargo="${esc(j.id)}" data-apelido="${esc(j.apelido)}" data-dar="${j.admin ? '' : '1'}">${j.admin ? 'Tirar admin' : 'Tornar admin'}</button>` : '',
                dono && !j.banido_em ? `<button type="button" class="botao pequeno creme" data-admin-codigo="${esc(j.id)}" data-apelido="${esc(j.apelido)}">Novo código</button>` : ''
            ].join('');
            const codigo = adminCodigo && adminCodigo.id === j.id ? `<div class="admin-motivo">
                    <div class="codigo-box"><code>${esc(adminCodigo.codigo)}</code><button type="button" class="botao pequeno creme" data-admin-copiar>Copiar</button></div>
                    <p class="aviso">Código novo de <b>${esc(j.apelido)}</b>. Ele só aparece agora: passe para o jogador entrar em "Já tenho uma fazenda". O antigo não vale mais.</p>
                </div>` : '';
            const banindo = adminBanindo === j.id ? `<div class="admin-motivo">
                    <input type="text" id="adminMotivo" maxlength="200" placeholder="Motivo (ex.: apelido ofensivo)">
                    <button type="button" class="botao pequeno vermelho" data-admin-confirmar="${esc(j.id)}" data-apelido="${esc(j.apelido)}">Banir</button>
                    <button type="button" class="botao pequeno creme" data-admin-cancelar>Cancelar</button>
                </div>` : '';
            return `<div class="item admin-linha${j.banido_em ? ' banido' : ''}">
                <span class="ico">${A.htmlAvatar(j.avatar, 32)}</span>
                <span style="min-width:0"><span class="nome">${esc(j.apelido)}${j.eu ? ' (você)' : ''} ${tags}</span>
                    <span class="det"><span>Nível ${j.nivel}</span><span>desde ${desde(j.criado_em)}</span><span>visto há ${fmtTempo(agora() - Date.parse(j.visto_em))}</span></span>
                    ${j.banido_em ? `<span class="det"><span class="txt">Banido há ${fmtTempo(agora() - Date.parse(j.banido_em))}${j.banido_motivo ? ': ' + esc(j.banido_motivo) : ''}</span></span>` : ''}
                </span>
                <span class="admin-botoes">${botoes}</span>
                ${banindo}${codigo}
            </div>`;
        }).join('') + '</div>' : `<p class="vazio-msg">Ninguém com "${esc(adminBusca)}" no apelido.</p>`;
        const log = d.log.length ? '<h3 class="secao-titulo">Últimas ações</h3><div class="admin-log">' + d.log.map((l) =>
            `<p><b>${esc(l.admin || '?')}</b> ${ACAO_ADMIN[l.acao] || esc(l.acao)} <b>${esc(l.alvo || '?')}</b>${l.motivo ? ` · ${esc(l.motivo)}` : ''} <small>há ${fmtTempo(agora() - Date.parse(l.em))}</small></p>`).join('') + '</div>' : '';
        return busca + `<p class="det"><span class="txt">${d.total} fazendas, ${d.banidos} banida${d.banidos === 1 ? '' : 's'}. ${adminBusca ? 'Mostrando a busca.' : 'Sem busca: as banidas primeiro, depois as mais novas.'}</span></p>`
            + lista + log
            + `<p class="aviso">Conta banida não entra mais no jogo (nem com o código ou o Google), some do ranking, das visitas e da feira. Desbanir devolve tudo como estava.${dono ? ' Como dono, você escolhe quem é admin: admin bane e desbane, mas não mexe em outros admins. Quem perdeu o código de recuperação ganha um novo em "Novo código": o antigo para de valer e a fazenda sai dos aparelhos onde estava aberta.' : ''}</p>`;
    }

    function fecharPainel() {
        novos.limpar();
        el.painel.classList.remove('aberto');
        painelAtual = null;
        if (ultimoFoco && ultimoFoco.focus) ultimoFoco.focus();
        if (paineisDepois.length) { const prox = paineisDepois.shift(); setTimeout(() => { if (!painelAtual) abrirPainel(prox); else paineisDepois.unshift(prox); }, 350); }   // fase 67/69
    }

    el.painelCorpo.addEventListener('click', async (e) => {
        const sem = e.target.closest('[data-semente]');
        if (sem) {
            const k = culturas[sem.dataset.semente];
            if (k.nivel_min > S.jogador.nivel) return toast(`${ico('cadeado', 12)} ${esc(k.nome)} libera no nível ${k.nivel_min}.`);
            if (!podeEscolher(k)) return toast(`${itemDe(k, 18)} ${esc(k.nome)} só dá ${naEstacao(k.estacao)}, que começa em ${fmtTempo(faltaParaEstacao(k.estacao))}.`);
            if (!daEstacao(k)) toast(`${itemDe(k, 18)} Fora de época: ${esc(k.nome.toLowerCase())} só cresce perto da estufa elétrica.`);
            semente = k.id;
            store.set(LS.semente, semente);
            desenharHud();
            fecharPainel();
            toast(`Semente escolhida: ${itemDe(k)} ${esc(k.nome)}`, undefined, 'leve');
            return;
        }
        if (e.target.closest('[data-trocar-nome]')) { trocandoNome = !trocandoNome; abrirPainel('conta', true); const i = $('novoApelido'); if (i) { i.focus(); i.select(); } return; }   // fase 95
        if (e.target.closest('[data-trocar-nome-ok]')) { trocarNome(e.target.closest('[data-trocar-nome-ok]')); return; }
        if (e.target.closest('[data-avatar-editar]')) {
            rascunhoAvatar = { tipo: 'fazendeiro', pele: 0, cabelo: 0, roupa: 0, calca: 0, chapeu: 0, ...A.normalizarAvatar(S.jogador.avatar) };
            abrirPainel('avatar');
            return;
        }
        const av = e.target.closest('[data-av]');
        if (av && rascunhoAvatar) {
            const [chave, valor] = av.dataset.av.split(':');
            rascunhoAvatar[chave] = chave === 'tipo' ? valor : Number(valor);
            abrirPainel('avatar', true);
            return;
        }
        if (e.target.closest('[data-av-salvar]') && rascunhoAvatar) {
            const novo = { ...rascunhoAvatar };
            const preco = temAvatar(novo.tipo) ? 0 : precoAvatar(novo.tipo);
            const diam = temAvatar(novo.tipo) ? 0 : diamAvatar(novo.tipo);
            if (diam > (S.jogador.diamantes || 0)) return toast(ERROS.diamantes_insuficientes, 'erro');
            if (!diam && preco > S.jogador.moedas) return toast(ERROS.moedas_insuficientes, 'erro');
            if (diam) { S.jogador.diamantes -= diam; S.jogador.avatares = [...(S.jogador.avatares || []), novo.tipo]; som.tocar('moeda'); }
            else if (preco) { S.jogador.moedas -= preco; S.jogador.avatares = [...(S.jogador.avatares || []), novo.tipo]; som.tocar('moeda'); }
            S.jogador.avatar = novo;       // aparece na hora; o servidor confirma
            cena.definirAvatar(novo);
            desenharHud();
            abrirPainel('conta');
            enfileirar([], async () => {
                const r = await rpc('fazenda_avatar', { p_token: token, p_avatar: novo });
                aplicarEstado(r.estado);
                toast(r.pagou_diamantes ? `${A.htmlAvatar(novo, 22)} Comprou o personagem por ${ico('diamante', 14)} ${r.pagou_diamantes}! Agora ele é seu para sempre.`
                    : r.pagou ? `${A.htmlAvatar(novo, 22)} Comprou o personagem por ${ico('moeda', 14)} ${r.pagou.toLocaleString('pt-BR')}! Agora ele é seu para sempre.`
                    : `${A.htmlAvatar(novo, 22)} Avatar salvo! Os vizinhos já veem o novo visual.`, r.pagou || r.pagou_diamantes ? 'festa' : undefined);
            });
            return;
        }
        const at = e.target.closest('[data-atender]');
        if (at) { atender(at.dataset.atender === '1'); return; }
        if (e.target.closest('[data-consertar]')) { consertar(); return; }   // fase 77
        if (e.target.closest('[data-visita-chat]')) {   // fase 76: o pedido fora do nível vira um pedido no chat
            const v = visitaAgora(), k = v && culturas[v.item];
            if (v && k) {
                chatPedindo = true; chatPedidoItem = v.item;
                chatPedidoQtd = Math.min(99, Math.max(1, v.qtd - Math.max(0, naCeleiro(v.item) - reservaDe(v.item))));
                chatPedidoPreco = Math.round(k.venda * 1.5);   // a visita paga o dobro: ainda sobra
            }
            abrirPainel('chat');
            return;
        }
        const est = e.target.closest('[data-estoque]');
        if (est && oficinaAberta) {
            const n = Number(est.dataset.estoque);
            if (!n) return;
            est.disabled = true;
            const { x, y } = oficinaAberta;
            enfileirar([], async () => {
                const r = await rpc('fazenda_estoque', { p_token: token, p_x: x, p_y: y, p_receitas: n }, SEM_OFICINA);
                som.tocar(n > 0 ? 'construir' : 'moeda');
                toast(r.receitas > 0 ? `Guardou ${r.receitas} receita(s) no estoque.` : `${-r.receitas} receita(s) voltaram para o celeiro.`);
                aplicarEstado(r.estado);
            });
            return;
        }
        if (e.target.closest('[data-oficina-pegar]')) {
            const c = oficinaDoPainel(), o = c && infoOficina(c);
            if (o && o.prontos) pegarOficina(c, o);
            return;
        }
        const resv = e.target.closest('[data-reserva]');
        if (resv) {
            const [item, ref] = resv.dataset.reserva.split(':');
            const come = quemCome(item);
            const qtd = come ? Math.max(0, Math.min(MAX_REFEICOES, Number(ref))) * come.porRefeicao : 0;
            // aparece na hora; o servidor confirma
            S.reservas = { ...(S.reservas || {}), [item]: qtd };
            if (!qtd) delete S.reservas[item];
            abrirPainel(painelAtual || 'celeiro', true);
            enfileirar([], async () => {
                const r = await rpc('fazenda_reservar', { p_token: token, p_item: item, p_quantidade: qtd });
                aplicarEstado(r.estado);
            });
            return;
        }
        const vend = e.target.closest('[data-vender]');
        if (vend) {
            const qual = vend.dataset.vender;
            // um item só: escolhe a quantidade antes (com 1 no celeiro vende direto)
            let qtd = null;
            if (qual !== '*' && qual !== 'finais') {
                const k = culturas[qual], livre = Math.max(0, naCeleiro(qual) - reservaDe(qual));
                if (k && livre > 1) {
                    qtd = await escolherQuantidade(k, livre);
                    if (!qtd) return;
                }
            }
            vend.disabled = true;
            // "finais" vende só o que saiu das oficinas, um produto por vez
            const lista = qual === 'finais' ? produtosFinais().filter((id) => naCeleiro(id) > reservaDe(id))
                : [qual === '*' ? null : qual];
            enfileirar([], async () => {
                let ganho = 0, xp = 0, semXp = 0, estado = null, cofrinho = 0;
                // fase 74b: os produtos todos numa chamada só (um por vez travava o jogo uns segundos)
                if (lista.length) {
                    const r = await rpc('fazenda_vender', qual === 'finais'
                        ? { p_token: token, p_item: null, p_quantidade: null, p_itens: lista }
                        : { p_token: token, p_item: lista[0], p_quantidade: qtd });
                    ganho = r.ganho; xp = r.xp || 0; semXp = r.sem_xp || 0; estado = r.estado; cofrinho = r.cofrinho || 0;
                }
                const guardou = qual !== 'finais' && Object.keys(S.reservas || {}).length ? ' A ração dos animais ficou guardada.' : '';
                // fase 56: o que veio da feira vende pelas moedas de sempre, mas sem XP
                const daFeira = semXp ? ` ${semXp} ${semXp === 1 ? 'item veio' : 'itens vieram'} da feira: esses não dão XP.` : '';
                const doCofre = cofrinho ? ` (${itemDe(culturas.cofrinho_ouro || { id: 'cofrinho_ouro' }, 16)} +${cofrinho} do cofrinho de ouro)` : '';   // fase 93
                if (ganho > 0) { toast(`Vendeu por ${ico('moeda', 16)} ${ganho}${doCofre}${xp ? ` e ganhou +${xp} ${ico('xp', 16)}` : ''}!${guardou}${daFeira}`); som.tocar('moeda'); tutorialEvento('vender'); }
                if (estado) aplicarEstado(estado);
            }).finally(() => { vend.disabled = false; });
            return;
        }
        if (e.target.closest('[data-mar-ir]')) { if (mar) fecharPainel(); else abrirMar(); return; }   // fase 62: o alto-mar
        if (e.target.closest('[data-ilha-ir]')) { if (naIlha()) fecharPainel(); else abrirIlha(); return; }   // fase 106: a ilha
        const ic = e.target.closest('[data-ilha-construir]');
        if (ic) { construirIlha(ic.dataset.ilhaConstruir, ic); return; }
        if (e.target.closest('[data-invasao-entrar]')) { abrirInvasao(); return; }   // fase 94
        const rd = e.target.closest('[data-radio]');   // fase 107: o rádio
        if (rd) {
            const a = rd.dataset.radio;
            if (a === 'menos' || a === 'mais') som.definirVolMusica(som.volMusica + (a === 'mais' ? 10 : -10));
            else if (a === 'proxima' || a === 'anterior') { som.escolher(a === 'proxima' ? null : -1); toast(`${ico('radio', 16)} Agora toca: <b>${esc(som.faixa.nome)}</b>`); }
            else if (a === 'mudo') { som.alternar(); atualizarBotaoSom(); }
            abrirPainel('radio', true);
            return;
        }
        const of = e.target.closest('[data-of-pegar],[data-of-encher],[data-of-abrir],[data-of-ir],[data-of-massa],[data-of-filtro]');   // fase 105: as oficinas
        if (of) {
            const d = of.dataset;
            if (d.ofFiltro) { oficinasFiltro = d.ofFiltro; abrirPainel('oficinas', true); return; }
            if (d.ofMassa === 'encher') { encherTodas(of); return; }
            if (d.ofMassa === 'pegar') { pegarTodas(); setTimeout(() => { if (painelAtual === 'oficinas') abrirPainel('oficinas', true); }, 600); return; }
            const c = oficinaEm(d.ofPegar || d.ofEncher || d.ofAbrir || d.ofIr), o = c && infoOficina(c);
            if (!o) return;
            if (d.ofPegar) { if (o.prontos) pegarOficina(c, o); abrirPainel('oficinas', true); return; }
            if (d.ofEncher) { const n = receitasPossiveis(o); if (n) guardarNaOficina(c, n, of); return; }
            if (d.ofAbrir) { oficinaAberta = { x: c.x, y: c.y }; abrirPainel('oficina'); return; }
            if (d.ofIr) { fecharPainel(); cena.focarTile(c.x, c.y); return; }
        }
        const gIr = e.target.closest('[data-gerente-ir]');   // fase 103: o modo gerente
        if (gIr) { const [gx, gy] = gIr.dataset.gerenteIr.split(',').map(Number); fecharPainel(); cena.focarTile(gx, gy); return; }
        const gF = e.target.closest('[data-gerente-filtro]');
        if (gF) { gerenteFiltro = gF.dataset.gerenteFiltro; abrirPainel('gerente', true); return; }
        const gM = e.target.closest('[data-gerente-massa]');
        if (gM) { acaoEmMassa(gM.dataset.gerenteMassa); setTimeout(() => { if (painelAtual === 'gerente') abrirPainel('gerente', true); }, 700); return; }
        if (e.target.closest('[data-invasao-teste]')) { testarInvasao(); return; }
        const agS = e.target.closest('[data-agenda-salvar]');   // fase 101: a agenda (só o dono)
        if (agS) { agendarInvasao(agS); return; }
        const agC = e.target.closest('[data-agenda-cancelar]');
        if (agC) { cancelarInvasao(agC.dataset.agendaCancelar, agC); return; }
        const arma = e.target.closest('[data-invasao-comprar]');
        if (arma) { comprarArma(arma.dataset.invasaoComprar, arma); return; }
        if (e.target.closest('[data-mar-painel]')) { abrirPainel('mar'); return; }
        const pt = e.target.closest('[data-pintar]');   // fase 65: a pintura do barco (o rascunho)
        if (pt) {
            const [campo, valor] = pt.dataset.pintar.split(':');
            pinturaBarco = { ...(pinturaBarco || visualBarco()), [campo]: valor };
            abrirPainel('mar', true);
            return;
        }
        if (e.target.closest('[data-pintar-salvar]')) {
            const visual = pinturaBarco || visualBarco();
            enfileirar([], async () => {
                const r = await rpc('fazenda_barco_pintar', { p_token: token, p_visual: visual });
                pinturaBarco = null;
                aplicarEstado(r.estado);
                som.tocar('construir');
                toast(`${iconeMar('barco', 20)} Barco pintado!`, 'festa');
            });
            return;
        }
        if (e.target.closest('[data-pier-construir]')) {   // fase 61
            if (!await perguntar(`Construir o píer? Usa as 9 peças e ${moeda((S.pier.receita || {}).moedas || 0).replace(/<[^>]+>/g, '')} moedas.`)) return;
            enfileirar([], async () => {
                const r = await rpc('fazenda_construir_pier', { p_token: token });
                aplicarEstado(r.estado);
                toast(`${itemDe(culturas.ancora || { id: 'ancora' }, 20)} O píer está pronto! O barco já está atracado.`, 'festa');
                som.tocar('festa');
                abrirPainel('pier', true);
            });
            return;
        }
        const pc = e.target.closest('[data-pier-comprar]');
        if (pc) {
            const id = pc.dataset.pierComprar, k = culturas[id] || { nome: id }, preco = ((S.pier.receita || {}).diamantes || {})[id];
            if (!await perguntar(`Comprar 1 ${k.nome.toLowerCase()} por ${preco} diamantes?`)) return;
            pc.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_pier_comprar_peca', { p_token: token, p_item: id });
                aplicarEstado(r.estado);
                toast(`${itemDe(k, 18)} Comprou 1 ${esc(k.nome.toLowerCase())} para o píer.`);
            }).finally(() => { pc.disabled = false; });
            return;
        }
        const ps = e.target.closest('[data-pier-soltar]');
        if (ps) {
            const id = ps.dataset.pierSoltar;
            S.reservas = { ...(S.reservas || {}) }; delete S.reservas[id];
            abrirPainel(painelAtual || 'celeiro', true);
            enfileirar([], async () => {
                const r = await rpc('fazenda_reservar', { p_token: token, p_item: id, p_quantidade: 0 });
                aplicarEstado(r.estado);
            });
            return;
        }
        const ng = e.target.closest('[data-navio-guardar]'), ns = e.target.closest('[data-navio-soltar]');
        if (ng || ns) {   // fase 109: guardar para o navio (ou soltar)
            const id = (ng || ns).dataset[ng ? 'navioGuardar' : 'navioSoltar'], p = pedidoNavio()[id];
            const n = ng && p ? Math.min(999, p.n) : 0;
            S.reservas = { ...(S.reservas || {}) };
            if (n) S.reservas[id] = n; else delete S.reservas[id];
            abrirPainel(painelAtual || 'celeiro', true);
            enfileirar([], async () => {
                const r = await rpc('fazenda_reservar', { p_token: token, p_item: id, p_quantidade: n });
                aplicarEstado(r.estado);
                if (n) toast(`${itemDe(culturas[id] || { id }, 18)} ${n} guardado para ${paraOnde(p)}: não vai no "Vender tudo", nem na feira, nem nas oficinas.`);
            });
            return;
        }
        const pg = e.target.closest('[data-pier-guardar]');
        if (pg) {   // guarda para o píer (a mesma reserva da ração): sai do "Vender tudo" e da feira
            const id = pg.dataset.pierGuardar, n = Math.min(naCeleiro(id), ((S.pier.receita || {}).itens || {})[id] || 1);
            S.reservas = { ...(S.reservas || {}), [id]: n };
            abrirPainel(painelAtual || 'pier', true);
            enfileirar([], async () => {
                const r = await rpc('fazenda_reservar', { p_token: token, p_item: id, p_quantidade: n });
                aplicarEstado(r.estado);
                toast(`${itemDe(culturas[id] || { id }, 18)} Guardado para o píer: não vai mais no "Vender tudo".`);
            });
            return;
        }
        const up = e.target.closest('[data-usar-premio]');   // fase 93: o prêmio do evento vira bônus
        if (up) {
            const id = up.dataset.usarPremio, k = culturas[id] || { id, nome: id };
            if (!await perguntar(`Usar 1 ${k.nome.toLowerCase()}? Liga ${textoPremio(id)} (se já estiver ligado, soma o tempo). ${id === 'perola_negra' ? 'A pérola sai do celeiro (lembre: ela também serve nas melhorias e na pintura do barco).' : 'O prêmio sai do celeiro.'}`, 'Usar')) return;
            up.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_usar_premio', { p_token: token, p_item: id });
                aplicarEstado(r.estado);
                toast(`${itemDe(k, 20)} ${esc(k.nome)}: ${textoPremio(id)}!`, 'festa');
                som.tocar('festa');
                if (painelAtual === 'itens' || painelAtual === 'celeiro') abrirPainel(painelAtual, true);   // fase 96
            }).finally(() => { up.disabled = false; });
            return;
        }
        const rf = e.target.closest('[data-raro-feira]');   // fase 60: do celeiro direto para vender na feira
        if (rf) { abaFeira = 'vender'; feiraItem = rf.dataset.raroFeira; abrirPainel('feira'); return; }
        const af = e.target.closest('[data-aba-feira]');
        if (af) { abaFeira = af.dataset.abaFeira; abrirPainel('feira', true); if (abaFeira === 'comprar') carregarFeira(); return; }
        const ff = e.target.closest('[data-feira-filtro]');
        if (ff) { feiraFiltro = ff.dataset.feiraFiltro || null; carregarFeira(); return; }
        const fc = e.target.closest('[data-feira-comprar]');
        if (fc) {
            fc.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_feira_comprar', { p_token: token, p_id: Number(fc.dataset.feiraComprar) });
                som.tocar('moeda');
                toast(`${itemDe(culturas[r.item] || { id: r.item }, 18)} Comprou ${r.qtd} de <b>${esc(r.vendedor || 'alguém')}</b> na feira por ${r.total} ${ico('moeda', 14)}: já está no celeiro.`, 'festa', 'importante');
                aplicarEstado(r.estado);
                carregarFeira();
            });
            return;
        }
        const fb = e.target.closest('[data-feira-barraca]');
        if (fb) {   // fase 51: mais uma barraca na feira
            fb.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_feira_barraca', { p_token: token });
                som.tocar('moeda');
                aplicarEstado(r.estado);
                toast(`${A.htmlItem('barraca', 18)} Barraca nova na feira! Agora você pode ter ${limiteFeira()} anúncios.`, 'festa');
                abrirPainel('feira', true);
            });
            return;
        }
        // fase 53: admin
        const ab = e.target.closest('[data-admin-banir]');
        if (ab) { adminBanindo = ab.dataset.adminBanir; abrirPainel('admin', true); const m = $('adminMotivo'); if (m) m.focus(); return; }
        if (e.target.closest('[data-admin-cancelar]')) { adminBanindo = null; abrirPainel('admin', true); return; }
        const ac = e.target.closest('[data-admin-confirmar]');
        if (ac) {
            const motivo = (($('adminMotivo') || {}).value || '').trim();
            if (!motivo) return toast(ERROS.admin_motivo, 'erro');
            ac.disabled = true;
            enfileirar([], async () => {
                await rpc('fazenda_admin_banir', { p_token: token, p_jogador: ac.dataset.adminConfirmar, p_banir: true, p_motivo: motivo });
                adminBanindo = null;
                toast(`${ico('escudo', 14)} <b>${esc(ac.dataset.apelido)}</b> foi banido(a).`, '', 'importante');
                carregarAdmin();
            });
            return;
        }
        const ad = e.target.closest('[data-admin-desbanir]');
        if (ad) {
            if (!await perguntar(`Desbanir ${ad.dataset.apelido}? A conta volta a entrar no jogo.`)) return;
            enfileirar([], async () => {
                await rpc('fazenda_admin_banir', { p_token: token, p_jogador: ad.dataset.adminDesbanir, p_banir: false, p_motivo: null });
                toast(`${ico('escudo', 14)} <b>${esc(ad.dataset.apelido)}</b> foi desbanido(a).`, '', 'importante');
                carregarAdmin();
            });
            return;
        }
        const ag = e.target.closest('[data-admin-cargo]');
        if (ag) {
            const dar = ag.dataset.dar === '1';
            if (!await perguntar(dar ? `Tornar ${ag.dataset.apelido} admin? Admin pode banir e desbanir jogadores.` : `Tirar o admin de ${ag.dataset.apelido}?`)) return;
            enfileirar([], async () => {
                await rpc('fazenda_admin_definir', { p_token: token, p_jogador: ag.dataset.adminCargo, p_admin: dar });
                toast(`${ico('escudo', 14)} ${dar ? 'Agora' : 'Não é mais'} admin: <b>${esc(ag.dataset.apelido)}</b>.`, '', 'importante');
                carregarAdmin();
            });
            return;
        }
        const an = e.target.closest('[data-admin-codigo]');
        if (an) {
            if (!await perguntar(`Gerar um código de recuperação novo para ${an.dataset.apelido}? O código antigo para de valer e a fazenda sai dos aparelhos onde estiver aberta.`)) return;
            an.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_admin_novo_codigo', { p_token: token, p_jogador: an.dataset.adminCodigo });
                adminCodigo = { id: an.dataset.adminCodigo, codigo: r.codigo };
                toast(`${ico('escudo', 14)} Código novo para <b>${esc(r.apelido)}</b>. Copie e passe para ele(a).`, '', 'importante');
                carregarAdmin();
            });
            return;
        }
        if (e.target.closest('[data-admin-copiar]')) {
            if (adminCodigo && await copiarTexto(adminCodigo.codigo)) toast('Código copiado!');
            else toast('Não deu para copiar. Anote o código.', 'erro');
            return;
        }
        const ap = e.target.closest('[data-admin-perfil]');
        if (ap) {   // do perfil de quem você visita: abre o painel já com essa fazenda e o motivo para escrever
            adminBusca = ap.dataset.apelido;
            adminBanindo = ap.dataset.adminPerfil;
            adminDados = null;
            abrirPainel('admin');
            return;
        }
        const fx = e.target.closest('[data-feira-cancelar]');
        if (fx) {
            fx.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_feira_cancelar', { p_token: token, p_id: Number(fx.dataset.feiraCancelar) });
                aplicarEstado(r.estado);
                toast('Anúncio cancelado: os itens voltaram para o celeiro.', undefined, 'leve');
                abrirPainel('feira', true);
            });
            return;
        }
        if (e.target.closest('[data-feira-anunciar]')) {
            const qtd = Number(($('feiraQtd') || {}).value), preco = Number(($('feiraPreco') || {}).value);
            const k = culturas[feiraItem], [min, max] = faixaFeira(k);
            if (!(qtd >= 1 && qtd <= livreFeira(feiraItem))) return toast(`Quantidade entre 1 e ${livreFeira(feiraItem)}.`, 'erro');
            if (!(preco >= min && preco <= max)) return toast(`Preço de cada entre ${numero(min)} e ${numero(max)}.`, 'erro');
            enfileirar([], async () => {
                const r = await rpc('fazenda_feira_anunciar', { p_token: token, p_item: feiraItem, p_qtd: qtd, p_preco: preco });
                aplicarEstado(r.estado);
                som.tocar('moeda');
                toast(`${itemDe(k, 18)} ${qtd} × ${esc(k.nome.toLowerCase())} na feira por ${preco} cada.`);
                abaFeira = 'meus';
                abrirPainel('feira', true);
            });
            return;
        }
        const mc = e.target.closest('[data-meta-construir]');
        if (mc) { irConstruir(mc.dataset.metaConstruir); return; }
        const ml = e.target.closest('[data-meta-loja]');
        if (ml) { abaLoja = ml.dataset.metaLoja; abrirPainel('loja'); return; }
        if (e.target.closest('[data-colher-tudo]')) { abrirPainel('colherTudo'); return; }
        if (e.target.closest('[data-colher-tudo-agora]')) { colherTudoAgora(); return; }
        const rv = e.target.closest('[data-raro]');   // fase 84 (D9)
        if (rv) {
            const k = culturas[rv.dataset.raro] || { nome: rv.dataset.raro };
            if (!await perguntar(`Comprar 1 ${k.nome.toLowerCase()} por ${rv.dataset.preco} diamantes? (até 2 raros por semana)`)) return;
            rv.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_comprar_raro', { p_token: token, p_item: rv.dataset.raro });
                aplicarEstado(r.estado);
                som.tocar('moeda');
                toast(`${itemDe(k, 20)} ${esc(k.nome)} chegou no celeiro! ${ico('diamante', 14)} −${r.diamantes}`, 'festa');
                if (painelAtual) abrirPainel(painelAtual, true);
            }).finally(() => { rv.disabled = false; });
            return;
        }
        const vl = e.target.closest('[data-vale]');   // fase 84 (D10)
        if (vl) {
            vl.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_usar_vale', { p_token: token, p_vale: Number(vl.dataset.vale) });
                aplicarEstado(r.estado);
                som.tocar('festa');
                const j = r.estado.jogador;
                toast(r.ganho && r.ganho.tipo === 'xp2' ? `${ico('xp', 16)} XP em dobro até ${hora(j.xp2_ate)}!` : `${itemDe(culturas.cafe || { id: 'cafe' }, 16)} Café servido: os ajudantes trabalham em dobro até ${hora(j.cafe_ate)}!`, 'festa');
                if (painelAtual) abrirPainel(painelAtual, true);
            }).finally(() => { vl.disabled = false; });
            return;
        }
        const ud = e.target.closest('[data-usar-diamante]');
        if (ud) {
            if (!ud.dataset.confirmar) {   // o primeiro toque só pede para confirmar (diamante vale dinheiro)
                ud.dataset.confirmar = '1';
                ud.dataset.texto = ud.innerHTML;
                ud.innerHTML = `Confirmar?<br>${ico('diamante', 14)} ${esc(ud.dataset.preco)}`;
                setTimeout(() => { if (ud.isConnected && ud.dataset.confirmar) { delete ud.dataset.confirmar; ud.innerHTML = ud.dataset.texto; } }, 4000);
                return;
            }
            ud.disabled = true;
            usarDiamantes(ud.dataset.usarDiamante, ud.dataset.x, ud.dataset.y);
            return;
        }
        const dia = e.target.closest('[data-diamantes]');
        if (dia) {
            dia.disabled = true;
            comprarDiamantes(dia.dataset.diamantes).finally(() => { dia.disabled = false; });
            return;
        }
        const esv = e.target.closest('[data-bau-esvaziar]');
        if (esv && bauAberto) {
            esv.disabled = true;
            const { x, y } = bauAberto;
            enfileirar([], async () => {
                const r = await rpc('fazenda_bau_esvaziar', { p_token: token, p_x: x, p_y: y });
                if (r.qtd) toast(`${A.htmlItem('bau', 16)} Levou ${r.qtd} itens do baú para o celeiro.`);
                aplicarEstado(r.estado);
            }).finally(() => { esv.disabled = false; });
            return;
        }
        const abaH = e.target.closest('[data-aba-historico]');
        if (abaH) { abaHistorico = abaH.dataset.abaHistorico; abrirPainel('historico', true); return; }
        if (e.target.closest('[data-historico-limpar]')) {
            historico = [];
            store.del(LS.historico);
            abrirPainel('historico', true);
            return;
        }
        if (e.target.closest('[data-google-desligar]')) {
            enfileirar([], async () => {
                const r = await rpc('fazenda_google_desligar', { p_token: token });
                aplicarEstado(r.estado);
                toast('A fazenda não está mais ligada ao Google. Guarde bem o código de recuperação.');
                if (painelAtual === 'conta') abrirPainel('conta', true);
            });
            return;
        }
        if (e.target.closest('[data-ir-diamantes]')) {
            abaLoja = 'diamantes';
            abrirPainel('loja');
            return;
        }
        if (e.target.closest('[data-produtor-agora]')) { colherProdutorJa(); return; }   // fase 126
        const bichoJa = e.target.closest('[data-bicho-agora]');
        if (bichoJa) {
            const ids = bichoJa.dataset.bichoAgora === 'todos' ? bichosProduzindo().map((x) => x.a.id) : [bichoAberto];
            fecharPainel();
            if (ids.length === 1) cena.irAteAnimal(ids[0]);
            executarAnimal('agora', ids);
            return;
        }
        const menuC = e.target.closest('[data-canteiro]');   // (fase 48: 'arar' vem do menu da murcha)
        if (menuC) {
            const p = menuCanteiro, o = menuC.dataset.canteiro;
            fecharPainel();
            if (o === 'trocar') return trocarPlanta(p);
            cena.irAte(p);
            if (o === 'arrancar') som.tocar('cuidar');
            executar(o, [p]);
            return;
        }
        const abaC = e.target.closest('[data-aba-celeiro]');
        if (abaC) {
            abaCeleiro = abaC.dataset.abaCeleiro;
            abrirPainel('celeiro', true);
            return;
        }
        const abaL = e.target.closest('[data-aba-loja]');
        if (abaL) {
            if (abaLoja !== abaL.dataset.abaLoja) novos.limpar();
            abaLoja = abaL.dataset.abaLoja;
            abrirPainel('loja', true);
            return;
        }
        const ajVer = e.target.closest('[data-ajudante-ver]');   // fase 59
        if (ajVer) { ajudanteAberto = ajVer.dataset.ajudanteVer; abrirPainel('ajudante'); return; }
        const ajDesc = e.target.closest('[data-ajudante-descansar]');
        if (ajDesc) {
            ajDesc.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_ajudante_descansar', { p_token: token, p_tipo: ajDesc.dataset.ajudanteDescansar });
                aplicarEstado(r.estado);
                const t = tipoAjudante(ajDesc.dataset.ajudanteDescansar);
                toast(`${retratoAjudante(ajDesc.dataset.ajudanteDescansar, 20)} ${esc(t ? t.nome : 'O ajudante')} foi descansar. Volta em 1 h com a energia cheia.`);
                if (painelAtual === 'funcionarios' || painelAtual === 'ajudante') abrirPainel(painelAtual, true);   // fase 97
            }).finally(() => { ajDesc.disabled = false; });
            return;
        }
        const dem = e.target.closest('[data-demitir]');   // fase 91
        if (dem) {
            const t = tipoAjudante(dem.dataset.demitir), h = meuAjudante(dem.dataset.demitir);
            if (!t || !h) return;
            const depois = Math.round(t.custo * multAjudante(t.id) * 1.5);
            perguntar(`Demitir ${t.nome}? Sai da fazenda com ${h.nivel > 1 ? `os ${h.nivel} níveis` : 'o nível'} que tem, e as moedas pagas não voltam. Para contratar de novo, fica 50% mais caro (${depois.toLocaleString('pt-BR')} moedas).`, 'Demitir', 'Cancelar').then((sim) => {
                if (!sim) return;
                enfileirar([], async () => {
                    const r = await rpc('fazenda_demitir', { p_token: token, p_tipo: t.id });
                    aplicarEstado(r.estado);
                    if (painelAtual === 'funcionarios') abrirPainel('funcionarios', true); else fecharPainel();   // fase 97: na lista, ela continua aberta
                    toast(`${retratoAjudante(t.id, 20)} ${esc(t.nome)} foi embora da fazenda.`);
                });
            });
            return;
        }
        const contr = e.target.closest('[data-contratar]');
        if (contr) {
            const t = tipoAjudante(contr.dataset.contratar), h = meuAjudante(t.id);
            if (S.jogador.moedas < custoAjudante(t, h ? h.nivel : 0)) return toast(ERROS.moedas_insuficientes, 'erro');
            contr.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_contratar', { p_token: token, p_tipo: t.id });
                aplicarEstado(r.estado);
                toast(r.nivel === 1
                    ? `${retratoAjudante(t.id, 22)} ${esc(t.nome)} começou a trabalhar na sua fazenda!`
                    : `${retratoAjudante(t.id, 22)} ${esc(t.nome)} subiu para o nível ${r.nivel}: agora ${t.funcao === 'animal' ? 'os bichos dele(a) ficam ' + ADIANTA_CUIDADOR[r.nivel] + ' no tempo' : t.funcao === 'energia' ? 'é ' + DESCONTO_ELETRICISTA[r.nivel] + ' de energia' : 'faz ' + RITMO[r.nivel] + ' por hora'}.`, 'festa');
                som.tocar('festa');
                if (painelAtual === 'loja' || painelAtual === 'funcionarios') abrirPainel(painelAtual, true);   // fase 97
            }).finally(() => { contr.disabled = false; });
            return;
        }
        // fase 45: o bicho sem cercado na loja leva direto ao modo construir com o cercado dele escolhido
        const cerc = e.target.closest('[data-construir-cercado]');
        if (cerc) {
            irConstruir(cerc.dataset.construirCercado);
            return;
        }
        const bs = e.target.closest('[data-bau-sorte]');
        if (bs) {   // fase 73: baú da sorte (é caro: pergunta antes)
            const t = S.baus_sorte && S.baus_sorte[bs.dataset.bauSorte];
            if (!t || !await perguntar(`Abrir o ${t.nome.toLowerCase()} por ${t.preco.toLocaleString('pt-BR')} moedas? É sorte: quase sempre volta menos do que custou.`)) return;
            bs.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_abrir_bau_sorte', { p_token: token, p_tipo: bs.dataset.bauSorte });
                aplicarEstado(r.estado);
                ultimoBau = { nome: t.nome, premio: r.premio };
                const bom = r.premio.tipo === 'raro' || r.premio.tipo === 'grande';
                toast(`${spr(ICONE_BAU[bs.dataset.bauSorte] || 1143, 22)} ${textoPremioBau(r.premio)}`, bom ? 'festa' : undefined);
                som.tocar(bom ? 'festa' : 'moeda');
                if (painelAtual === 'loja') abrirPainel('loja', true);
            }).finally(() => { bs.disabled = false; });
            return;
        }
        const comp = e.target.closest('[data-comprar]');
        if (comp) {
            const [categoria, tipo] = comp.dataset.comprar.split(':');
            if (categoria === 'melhoria') {   // fase 57: é caro: pergunta antes
                const m = (S.melhorias_tipos || []).find((k) => k.id === tipo), prox = m && m.niveis[melhoriaNivel(tipo)];
                const mats = prox && prox.itens ? Object.entries(prox.itens).map(([id, n]) => `${n} ${((culturas[id] || {}).nome || id).toLowerCase()}`).join(', ') : '';   // fase 65
                const preco = prox && prox.diamantes ? `${prox.diamantes} diamantes` : prox ? `${prox.custo.toLocaleString('pt-BR')} moedas` : '';   // fase 82
                if (prox && !await perguntar(`Comprar ${m.diamante ? (m.niveis.length > 1 ? `${m.nome}: ${prox.texto}` : m.nome) : `${prox.nome || m.nome} (nível ${melhoriaNivel(tipo) + 1})`} por ${preco}${mats ? ` e ${mats}` : ''}?`)) return;
            }
            if (categoria === 'oficina') {   // fase 82: oficina nível 2 e 3
                const it = tipoItem(tipo), prox = regrasOficinaNivel()[oficinaNivel(tipo) - 1];
                if (!it || !prox || !await perguntar(`Melhorar ${it.nome.toLowerCase()} para o nível ${prox.nivel} por ${prox.custo.toLocaleString('pt-BR')} moedas? A receita fica ${Math.round(prox.rapidez * 100)}% mais rápida em todas as ${it.nome.toLowerCase()}s.`)) return;
            }
            comp.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_comprar', { p_token: token, p_categoria: categoria, p_tipo: tipo });
                aplicarEstado(r.estado);
                if (categoria === 'terreno') {
                    const z = A.ZONAS.find((k) => k.n === Number(tipo));
                    const nome = (zonasVenda().find((k) => k.n === Number(tipo)) || {}).nome || 'Terreno novo';
                    toast(`${spr(39, 22)} ${esc(nome)} é seu! A fazenda cresceu e ganhou +${(zonasVenda().find((k) => k.n === Number(tipo)) || {}).canteiros || 6} canteiros.`, 'festa');
                    som.tocar('festa');
                    fecharPainel();
                    if (z && z.ilha && !naIlha()) abrirIlha();   // fase 106: o terreno da ilha: zarpa para lá
                    else if (z) cena.focarTile(z.x + Math.floor(z.w / 2), z.y + Math.floor(z.h / 2));
                    mostrarStatus(`${A.htmlItem('canteiro', 22)} Use o botão Construir para pôr canteiros, máquinas e enfeites no terreno novo.`);
                    return;
                } else if (categoria === 'melhoria') {   // fase 57
                    const m = (S.melhorias_tipos || []).find((k) => k.id === tipo) || { nome: 'Melhoria' };
                    const k = m.mar && m.niveis[melhoriaNivel(tipo) - 1];   // fase 62: as do mar têm nome em cada nível
                    toast(k ? `${iconeMar(tipo, 22)} <b>${esc(k.nome)}</b>! Já vale no alto-mar.` : `${ico('xp', 18)} <b>${esc(m.nome)}</b> nível ${melhoriaNivel(tipo)}! Vale para a fazenda toda.`, 'festa');
                    som.tocar('festa');
                } else if (categoria === 'oficina') {   // fase 82
                    toast(`${A.htmlItem(tipo, 22)} ${esc((tipoItem(tipo) || {}).nome || 'Oficina')} nível ${oficinaNivel(tipo)}! As receitas ficaram mais rápidas.`, 'festa');
                    som.tocar('festa');
                } else {
                    const nome = (tipoAnimal(tipo) || {}).nome;
                    toast(`${esc(nome || 'Item')} chegou na fazenda!`);
                }
                if (painelAtual === 'loja' || painelAtual === 'oficina') abrirPainel(painelAtual, true);
            }).finally(() => { comp.disabled = false; });
            return;
        }
        const resg = e.target.closest('[data-resgatar]');
        if (resg) {
            resg.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_resgatar_missao', { p_token: token, p_slot: Number(resg.dataset.resgatar) });
                aplicarEstado(r.estado);
                toast(`Missão cumprida! +${moeda(r.moedas)} +${r.xp} ${ico('xp', 16)}`, 'festa');
                som.tocar('festa');
                if (painelAtual === 'missoes') abrirPainel('missoes', true);
            });
            return;
        }
        const aba = e.target.closest('[data-aba-viz]');
        if (aba) {
            abaVizinhos = aba.dataset.abaViz;
            abrirPainel('vizinhos', true);
            return;
        }
        const vis = e.target.closest('[data-visitar]');
        if (vis) {
            visitar(vis.dataset.visitar || null);
            return;
        }
        const florV = e.target.closest('[data-flor-vender]');   // fase 115: a Viih vira diamante
        if (florV) {
            const id = florV.dataset.florVender;
            florV.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_flor_vender', { p_token: token, p_item: id });
                aplicarEstado(r.estado);
                som.tocar('moeda');
                toast(`${itemDe(culturas[id] || { id }, 18)} ${r.diamantes} ${r.diamantes === 1 ? 'Viih virou' : 'Viih viraram'} ${r.diamantes} ${ico('diamante', 14)}!`, 'festa');
                if (painelAtual === 'celeiro') abrirPainel('celeiro', true);
            }).finally(() => { florV.disabled = false; });
            return;
        }
        const tunel = e.target.closest('[data-caverna-tunel]');   // fase 118: explorar um túnel da caverna
        if (tunel) { explorarCaverna(Number(tunel.dataset.cavernaTunel), tunel, tunel.dataset.extra === '1'); return; }
        const capE = e.target.closest('[data-capitao-entregar]');   // fase 117: entregar um pedido do Capitão
        if (capE) {
            const slot = Number(capE.dataset.capitaoEntregar);
            capE.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_capitao_entregar', { p_token: token, p_slot: slot });
                aplicarEstado(r.estado);
                atualizarIlha();
                const c = culturas[r.item] || { id: r.item, nome: r.item };
                som.tocar(r.bau ? 'festa' : 'moeda');
                toast(`${itemDe(c, 18)} ${r.qtd}× ${esc(c.nome)} para o Capitão: ${ico('moeda', 14)} +${r.moedas.toLocaleString('pt-BR')} ${ico('xp', 14)} +${r.xp.toLocaleString('pt-BR')}${r.diamantes ? ` ${ico('diamante', 14)} +${r.diamantes}` : ''}`, 'festa');
                if (r.bau) setTimeout(() => abrirBauAnim('O baú do Capitão!', premiosBau(0, r.bau.diamantes, r.bau.raro)).then(() =>
                    toast(`${spr(1203, 22)} O <b>baú do Capitão</b>! ${ico('diamante', 14)} +${r.bau.diamantes} e ${itemDe(culturas[r.bau.raro] || { id: r.bau.raro }, 18)} ${esc((culturas[r.bau.raro] || {}).nome || r.bau.raro)}`, 'festa')), 700);
                if (painelAtual === 'capitao') { capitaoDados = null; abrirPainel('capitao', true); carregarCapitao(); }
            }).finally(() => { capE.disabled = false; });
            return;
        }
        const caoCard = e.target.closest('[data-cao]');   // fase 111: marcar a raça
        if (caoCard) { caoEscolhido = caoCard.dataset.cao; som.tocar('clique'); abrirPainel('cachorro', true); return; }
        const caoSalvar = e.target.closest('[data-cao-salvar]');
        if (caoSalvar && caoSalvar.dataset.caoSalvar) {
            const raca = caoSalvar.dataset.caoSalvar, campo = el.painelCorpo.querySelector('[data-cao-nome]');
            const nome = raca === 'churros' ? 'Churros' : ((campo && campo.value) || '').trim();
            if (raca !== 'churros' && (nome.length < 2 || nome.length > 20)) { toast(ERROS.cachorro_nome_invalido, 'erro'); return; }
            caoSalvar.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_cachorro_escolher', { p_token: token, p_raca: raca, p_nome: nome });
                aplicarEstado(r.estado);
                caoEscolhido = null; caoNome = '';
                atualizarIlha();
                if (r.novo) {
                    som.tocar('festa');
                    toast(`${caoIco(raca, 22)} <b>${esc(r.nome)}</b> agora mora na ilha! Os canteiros da ilha rendem +1 e o baú do dia vem mais rico.`, 'festa');
                } else toast(`${caoIco(raca, 22)} Agora ele se chama <b>${esc(r.nome)}</b>.`);
                if (painelAtual === 'cachorro') abrirPainel('cachorro', true);
            }).finally(() => { caoSalvar.disabled = false; });
            return;
        }
        const ir = e.target.closest('[data-painel-ir]');
        if (ir) { abrirPainel(ir.dataset.painelIr); return; }
        // fase 69: o calendário
        const cdia = e.target.closest('[data-cal-dia]');
        if (cdia) { mostrarStatus(`${ico('calendario', 16)} ${esc(cdia.title)}`); return; }
        if (e.target.closest('[data-cal-resgatar]')) {
            e.target.closest('[data-cal-resgatar]').disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_calendario_resgatar', { p_token: token });
                aplicarEstado(r.estado);
                som.tocar('festa');
                toast(`${ico('calendario', 18)} Dia ${r.dia}: ${[...r.gratis, ...r.dourado].map(textoGanho).join(' + ')}`, 'festa');
            }).finally(() => { if (painelAtual === 'calendario') abrirPainel('calendario', true); });
            return;
        }
        if (e.target.closest('[data-cal-dourado]')) {
            const preco = (S.calendario && S.calendario.regras.dourado) || 120;
            if ((S.jogador.diamantes || 0) < preco) { abaLoja = 'diamantes'; abrirPainel('loja'); return; }
            if (!await perguntar(`Liberar a trilha dourada deste ciclo por ${preco} diamantes?`)) return;
            enfileirar([], async () => {
                const r = await rpc('fazenda_calendario_dourado', { p_token: token });
                aplicarEstado(r.estado);
                som.tocar('festa');
                toast(`${ico('calendario', 18)} Trilha dourada liberada!${r.dourado.length ? ` Dos dias que você já pegou: ${r.dourado.map(textoGanho).join(' + ')}` : ''}`, 'festa', 'importante');
            }).finally(() => { if (painelAtual === 'calendario') abrirPainel('calendario', true); });
            return;
        }
        // fase 67: o chat
        if (e.target.closest('[data-chat-pedir]')) { chatPedindo = !chatPedindo; abrirPainel('chat', true); return; }
        const chf = e.target.closest('[data-chat-feira]');
        if (chf) { abaFeira = 'comprar'; feiraFiltro = chf.dataset.chatFeira; abrirPainel('feira'); return; }
        const chv = e.target.closest('[data-chat-vender]');
        if (chv) {
            const id = Number(chv.dataset.chatVender), m = chat.msgs.find((x) => x.id === id);
            const qtd = Number((el.painelCorpo.querySelector(`[data-chat-qtd="${id}"]`) || {}).value);
            if (!m || !(qtd >= 1)) return;
            chv.disabled = true;
            enfileirar([], async () => {
                const r = await rpc('fazenda_chat_vender', { p_token: token, p_id: id, p_qtd: qtd });
                aplicarEstado(r.estado);
                som.tocar('moeda');
                toast(`${itemDe(culturas[m.pedido.item] || { id: m.pedido.item }, 18)} Separado na sua barraca para <b>${esc(r.para)}</b> até ${hora(r.ate)}. Se não comprar até lá, vira anúncio normal.`, 'festa');
                await carregarChat(false);
            }).finally(() => desenharChat(true));   // de novo com o botão (deu certo ou não)
            return;
        }
        const cha = e.target.closest('[data-chat-apagar]');
        if (cha) {
            const id = Number(cha.dataset.chatApagar), m = chat.msgs.find((x) => x.id === id);
            if (!m || !await perguntar(m.jogador === S.jogador.id ? 'Apagar a sua mensagem?' : `Apagar a mensagem de ${m.apelido} para todo mundo?`)) return;
            rpc('fazenda_chat_apagar', { p_token: token, p_id: id })
                .then(() => { chat.msgs = chat.msgs.filter((x) => x.id !== id); desenharChat(true); })
                .catch(tratarErro);
            return;
        }
        const chs = e.target.closest('[data-chat-silenciar]');
        if (chs) {
            const quem = chs.dataset.chatSilenciar, m = chat.msgs.find((x) => x.jogador === quem);
            store.set(LS.chatSilencio, JSON.stringify([...new Set([...silenciados(), quem])]));
            toast(`Você não vai mais ver as mensagens de <b>${esc(m ? m.apelido : 'quem você silenciou')}</b> (só neste aparelho).`);
            abrirPainel('chat', true);
            return;
        }
        if (e.target.closest('[data-chat-dessilenciar]')) { store.del(LS.chatSilencio); abrirPainel('chat', true); return; }
        if (e.target.closest('[data-fechar]')) {
            fecharPainel();
            if (store.get(LS.tutorial) === null) iniciarTutorial();
            return;
        }
        if (e.target.closest('[data-tutorial]')) {
            fecharPainel();
            iniciarTutorial();
            return;
        }
        const bSomSilenciar = e.target.closest('[data-som-silenciar]');
        if (bSomSilenciar) {
            som.alternar();
            atualizarBotaoSom();
            abrirPainel('som', true);
            return;
        }
        const bFaixa = e.target.closest('[data-faixa]');
        if (bFaixa) {
            som.escolher(Number(bFaixa.dataset.faixa));   // fase 108: 0 a 3
            abrirPainel(painelAtual || 'som', true);
            return;
        }
        const bSom = e.target.closest('[data-som]');
        if (bSom) {
            som.alternar();
            bSom.textContent = som.mudo ? 'Ligar sons' : 'Desligar sons';
            atualizarBotaoSom();
            return;
        }
        if (e.target.closest('[data-avisos]')) {
            if (avisosLigados()) {
                store.set(LS.avisos, '0');
                clearTimeout(timerAvisos);
                toast('Avisos desligados.');
                abrirPainel('conta', true);
                return;
            }
            Notification.requestPermission().then((p) => {
                if (p !== 'granted') return toast('Sem permissão, sem avisos. Dá para liberar nas configurações do navegador.', 'erro');
                store.set(LS.avisos, '1');
                toast('Avisos ligados! Vou te chamar quando algo ficar pronto.', 'festa');
                notificar([{ texto: 'Vou te chamar quando algo ficar pronto. Bom plantio!' }], 'Fazendinha: avisos ligados!');
                agendarAvisos();
                if (painelAtual === 'conta') abrirPainel('conta', true);
            });
            return;
        }
        if (e.target.closest('[data-instalar]')) {
            if (instalador.estado() === 'pronto') {
                instalador.instalar().then((st) => { if (st === 'instalado') toast(`${spr(83, 22)} Fazenda instalada! Procure o ícone na tela inicial.`, 'festa'); });
            } else {
                const dica = el.painelCorpo.querySelector('[data-instalar-dica]');
                dica.textContent = instalador.dica();
                dica.hidden = false;
            }
            return;
        }
        if (e.target.closest('[data-convite-compartilhar]')) {
            compartilharConvite();
            return;
        }
        if (e.target.closest('[data-convite-abrir]')) {
            // no celular abre o compartilhar; no computador, o cartão do convite no Perfil
            if (navigator.share) return compartilharConvite();
            abrirPainel('conta');
            requestAnimationFrame(() => { const c = el.painelCorpo.querySelector('.convite-box'); if (c) c.scrollIntoView({ block: 'center' }); });
            return;
        }
        if (e.target.closest('[data-convite-copiar]')) {
            copiarConvite();
            return;
        }
        if (e.target.closest('[data-copiar]')) {
            if (await copiarTexto(store.get(LS.codigo))) toast('Código copiado!');
            else toast('Não deu para copiar. Anote o código.', 'erro');
            return;
        }
        if (e.target.closest('[data-sair]')) {
            const codigo = store.get(LS.codigo);
            const msg = codigo
                ? `Sair desta fazenda? Para voltar você vai precisar do código ${codigo}.`
                : 'Sair desta fazenda? Sem o código de recuperação você NÃO consegue voltar.';
            if (await perguntar(msg, 'Sair')) {
                fecharPainel();
                sair(true);
                mostrarEntrada();
            }
        }
    });

    el.painelCorpo.addEventListener('submit', (e) => {   // fase 53: busca do painel de admin
        if (!e.target.closest('[data-admin-busca]')) return;
        e.preventDefault();
        adminBusca = (($('adminBusca') || {}).value || '').trim();
        adminBanindo = null;
        adminCodigo = null;
        carregarAdmin();
    });
    el.painelCorpo.addEventListener('change', (e) => {   // fase 50: trocar o item a anunciar na feira
        const sel = e.target.closest('[data-feira-item]');
        if (sel) { feiraItem = sel.value; abrirPainel('feira', true); }
        const ci = e.target.closest('[data-chat-item]');   // fase 67: o item do pedido no chat
        if (ci) { chatPedidoItem = ci.value; chatPedidoPreco = null; abrirPainel('chat', true); }
    });
    el.painelCorpo.addEventListener('submit', (e) => {   // fase 67: enviar no chat
        if (!e.target.closest('[data-chat-form]')) return;
        e.preventDefault();
        enviarChat();
    });
    el.painelFechar.addEventListener('click', fecharPainel);
    el.painel.addEventListener('click', (e) => { if (e.target === el.painel) fecharPainel(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && painelAtual) fecharPainel(); });
    document.querySelectorAll('[data-painel]').forEach((b) => b.addEventListener('click', () => S && abrirPainel(b.dataset.painel)));
    el.btnSemente.addEventListener('click', () => S && abrirPainel('loja'));
    document.querySelectorAll('[data-massa]').forEach((b) => b.addEventListener('click', () => { fecharMenus(); acaoEmMassa(b.dataset.massa); }));

    /* ---------- celular: menu ☰ (topo) e menuzinho de ações (barra) ---------- */
    function fecharMenus() {
        el.hud.classList.remove('menu-aberto');
        if (el.btnMenu) el.btnMenu.setAttribute('aria-expanded', 'false');
        if (el.acoesGrupo) el.acoesGrupo.classList.remove('aberto');
        if (el.btnAcoes) el.btnAcoes.setAttribute('aria-expanded', 'false');
    }
    if (el.btnMenu) {
        el.btnMenu.addEventListener('click', (e) => {
            e.stopPropagation();
            const abrir = !el.hud.classList.contains('menu-aberto');
            fecharMenus();
            el.hud.classList.toggle('menu-aberto', abrir);
            el.btnMenu.setAttribute('aria-expanded', String(abrir));
        });
    }
    if (el.btnAcoes) {
        el.btnAcoes.addEventListener('click', (e) => {
            e.stopPropagation();
            const abrir = !el.acoesGrupo.classList.contains('aberto');
            fecharMenus();
            el.acoesGrupo.classList.toggle('aberto', abrir);
            el.btnAcoes.setAttribute('aria-expanded', String(abrir));
        });
    }
    // escolher algo no menu ou tocar fora fecha
    document.addEventListener('click', (e) => {
        if (e.target.closest('#hudBotoes .botao') || !e.target.closest('#hudBotoes, #acoesLista')) fecharMenus();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharMenus(); });
    document.querySelectorAll('[data-visita]').forEach((b) => b.addEventListener('click', () => acaoVisitaEmMassa(b.dataset.visita)));
    el.btnVoltarCasa.addEventListener('click', voltarCasa);
    $('btnPerfilVizinho').addEventListener('click', () => { if (visita) abrirPainel('perfilVizinho'); });

    /* ---------- botão de som no topo ---------- */
    const btnSom = $('btnSom');
    function atualizarBotaoSom() {
        btnSom.innerHTML = ico(som.mudo ? 'mudo' : 'som', 22) + `<em>${som.mudo ? 'Sem som' : 'Som'}</em>`;
        btnSom.setAttribute('aria-label', som.mudo ? 'Ligar sons ou ajustar volume' : 'Ajustar som e música');
    }
    btnSom.addEventListener('click', () => {
        som.desbloquear();
        abrirPainel('som');
    });
    atualizarBotaoSom();

    // Controles de volume em tempo real (arrastar o slider)
    el.painelCorpo.addEventListener('input', (e) => {
        if (e.target.matches && e.target.matches('[data-cao-nome]')) { caoNome = e.target.value; return; }   // fase 111 (não some quando o painel atualiza)
        if (e.target.id === 'rngVolMusica') {
            const val = Number(e.target.value) || 0;
            som.definirVolMusica(val);
            const txt = $('txtVolMusica');
            if (txt) txt.textContent = val + '%';
        } else if (e.target.id === 'rngVolEfeitos') {
            const val = Number(e.target.value) || 0;
            som.definirVolEfeitos(val);
            const txt = $('txtVolEfeitos');
            if (txt) txt.textContent = val + '%';
        }
    });
    el.painelCorpo.addEventListener('change', (e) => {
        if (e.target.id === 'rngVolEfeitos') {
            som.tocar('moeda');
        }
    });

    /* ---------- tutorial (primeira vez na fazenda) ---------- */
    const TUTORIAL = [
        { texto: 'Bem-vindo(a)! Toque num canteiro de <b>terra escura</b> (já arado) para plantar alface.', ate: ['plantar'] },
        { texto: 'Plantou! A alface fica pronta em 5 minutos, mesmo com a página fechada. Enquanto isso, espie a <b>Loja</b> lá em cima.', ate: ['loja', 'colher'] },
        { texto: 'Quando a planta brilhar, toque nela para <b>colher</b>. Apareceu erva, praga ou seca? Toque para resolver antes.', ate: ['colher'] },
        { texto: 'Colheu! Agora toque no <b>celeiro</b> (o prédio vermelho) e venda a colheita para ganhar moedas.', ate: ['vender'] },
        { texto: 'Mandou bem! Cumpra as <b>Missões</b> do dia, compre animais na Loja e use <b>Construir</b> para deixar a fazenda do seu jeito.', ate: [] }
    ];
    let passoTutorial = -1;
    const elTut = $('tutorial');
    function mostrarPasso() {
        const p = TUTORIAL[passoTutorial];
        if (!p) return encerrarTutorial();
        elTut.hidden = false;
        elTut.style.top = (el.hud.getBoundingClientRect().bottom + 8) + 'px';   // logo abaixo do topo
        $('tutTexto').innerHTML = `<small>Passo ${passoTutorial + 1} de ${TUTORIAL.length}</small>${p.texto}`;
        $('tutProximo').textContent = passoTutorial === TUTORIAL.length - 1 ? 'Começar' : 'Próximo';
    }
    function iniciarTutorial() {
        passoTutorial = 0;
        store.set(LS.tutorial, '0');
        mostrarPasso();
    }
    function encerrarTutorial() {
        passoTutorial = -1;
        elTut.hidden = true;
        store.set(LS.tutorial, 'feito');
    }
    function tutorialEvento(evento) {
        const p = TUTORIAL[passoTutorial];
        if (!p || !p.ate.includes(evento)) return;
        passoTutorial++;
        store.set(LS.tutorial, String(passoTutorial));
        mostrarPasso();
    }
    $('tutProximo').addEventListener('click', () => { passoTutorial++; mostrarPasso(); });
    $('tutPular').addEventListener('click', encerrarTutorial);

    el.btnConstruir.addEventListener('click', abrirConstrucao);
    if (el.btnIlha) el.btnIlha.addEventListener('click', () => (naIlha() ? voltarDaIlha() : abrirIlha()));   // fase 106
    if (el.clima) el.clima.addEventListener('click', () => { if (S && !visita) abrirPainel('clima'); else descreverClima(); });   // fase 77: a tela do clima
    $('hudDiamantesBtn').addEventListener('click', () => {
        if (!S || visita) return;
        abaLoja = 'diamantes';
        abrirPainel('loja');
    });
    if (el.energia) el.energia.addEventListener('click', descreverEnergia);
    if (el.anuncio) el.anuncio.addEventListener('click', assistirAnuncio);
    if (el.hudPerfil) {
        const abrirPerfil = () => { if (S && !painelAtual) abrirPainel('conta'); };
        el.hudPerfil.addEventListener('click', abrirPerfil);
        el.hudPerfil.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirPerfil(); } });
    }
    el.barraConstr.addEventListener('click', (e) => {
        const aba = e.target.closest('[data-constr-aba]');
        if (aba) { if (constr.aba !== aba.dataset.constrAba) novos.limpar(); constr.aba = aba.dataset.constrAba; desenharPaleta(); return; }
        const item = e.target.closest('[data-item]');
        if (item) {
            const it = tipoItem(item.dataset.item);
            if (!it) return;
            if (it.nivel_min > S.jogador.nivel) return toast(`${esc(it.nome)} libera no nível ${it.nivel_min}.`);
            constr.modo = 'colocar';
            constr.tipo = it.id;
            constr.movendo = null;
            constr.voltar = null;
            desenharPaleta();
            atualizarModo();
            mostrarStatus(it.id === 'canteiro'
                ? `${A.htmlItem('canteiro', 22)} Canteiro: toque nos quadrados livres (sobram ${canteirosLivres()}). Lado a lado eles viram fileiras.`
                : `${A.htmlItem(it.id, 22)} ${esc(it.nome)} (${noDeposito(it.id) ? `${ico('caixa', 14)} ${noDeposito(it.id)} no depósito: sai de graça` : cercadoGratis(it) ? 'o seu sai de graça' : moeda(it.custo)})${it.descricao ? ': ' + esc(it.descricao) : ''} Toque nos quadrados livres.`);
            return;
        }
        const ferr = e.target.closest('[data-ferramenta]');
        if (ferr) {
            if (ferr.dataset.ferramenta === 'pronto') return fecharConstrucao();
            constr.modo = ferr.dataset.ferramenta;
            constr.movendo = null;
            constr.voltar = null;
            desenharPaleta();
            atualizarModo();
            mostrarStatus(constr.modo === 'mover' ? 'Mover: toque num item ou canteiro e depois no lugar novo.'
                : constr.modo === 'vender' ? 'Vender: toque num item para tirar e receber metade do que pagou (ou num canteiro vazio).'
                : `Guardar: toque num item para levar para o depósito (sai inteiro; aparece com ${ico('caixa', 14)} na barra para colocar de novo, de graça).`);
        }
    });

    /* ---------- Entrada / sessão ---------- */
    function mostrarEntrada() {
        el.hud.hidden = el.barra.hidden = el.status.hidden = true;
        el.entrada.classList.add('aberto');
        el.entradaCarregando.hidden = true;
        el.entradaAbas.hidden = false;
        el.inApelido.focus();
        ajustarMargens();
        mostrarFaixaConvite();
        const g = $('googleEntrar');
        if (g && GOOGLE_CLIENT_ID) { g.hidden = false; botaoGoogle($('googleEntrarBotao'), 'entrar'); }
    }

    function mostrarFazenda() {
        el.entrada.classList.remove('aberto');
        setTimeout(pingPresenca, 1500);   // fase 126: quem está jogando junto
        el.hud.hidden = el.barra.hidden = el.status.hidden = false;
        const est = { primavera: 'Primavera', verao: 'Verão', outono: 'Outono', inverno: 'Inverno' }[A.estacao()];
        mostrarStatus(`${est} na fazenda! Toque num canteiro para cuidar dele. Arraste para ver o terreno.`);
        ajustarMargens();
    }

    function mostrarErroEntrada(msg) {
        el.entradaErro.textContent = msg || '';
    }

    /* fase 120: o botão da conta de teste. Na sua conta: pede uma sessão da de teste ao servidor (só o dono
       dela recebe), guarda a sua sessão (e o código) no aparelho e troca. Na de teste: volta para a guardada. */
    async function trocarContaTeste() {
        if (!S || visita) return;
        if (S.sou_teste) {
            const t = store.get(LS.tokenDono);
            if (!t) { toast('A sua conta não está guardada neste aparelho: use "Sair desta fazenda" e entre com o seu código.', 'erro'); return; }
            if (!await perguntar('Voltar para a sua conta?', 'Voltar')) return;
            store.set(LS.token, t);
            const c = store.get(LS.codigoDono); if (c) store.set(LS.codigo, c); else store.del(LS.codigo);
            store.del(LS.tokenDono); store.del(LS.codigoDono);
            location.reload();
            return;
        }
        if (!S.conta_teste) return;
        if (!await perguntar(`Entrar na conta de teste (${S.conta_teste})? A sua fica guardada neste aparelho: o botão "Minha conta" volta para ela.`, 'Entrar')) return;
        try {
            const r = await rpc('fazenda_teste_entrar', { p_token: token });
            store.set(LS.tokenDono, token);
            const c = store.get(LS.codigo); if (c) store.set(LS.codigoDono, c);
            store.del(LS.codigo);
            store.set(LS.token, r.token);
            location.reload();
        } catch (e) { toast(esc(e.message), 'erro'); }
    }
    { const bt = document.getElementById('btnTeste'); if (bt) bt.addEventListener('click', trocarContaTeste); }
    function sair(apagarCodigo) {
        fecharMar();   // fase 62
        if (naIlha() && cena.irPara) cena.irPara('fazenda', null, false);   // fase 106
        fecharInvasao();   // fase 94
        if (constr.ativo) fecharConstrucao();
        token = null;
        S = null;
        visita = null;
        atualizarTerreno();
        document.body.classList.remove('visitando');
        el.faixaVisita.hidden = el.acoesVisita.hidden = true;
        el.acoesCasa.hidden = el.btnSemente.hidden = false;
        store.del(LS.token);
        if (apagarCodigo) store.del(LS.codigo);
    }

    document.querySelectorAll('.abas-botoes button').forEach((b) => b.addEventListener('click', () => {
        document.querySelectorAll('.abas-botoes button').forEach((x) => {
            x.classList.toggle('ativa', x === b);
            x.setAttribute('aria-selected', x === b);
        });
        document.querySelectorAll('.aba').forEach((a) => a.classList.toggle('ativa', a.dataset.aba === b.dataset.aba));
        mostrarErroEntrada('');
        (b.dataset.aba === 'nova' ? el.inApelido : el.inCodigo).focus();
        // o botão do Google é desenhado de novo com a aba à mostra (escondido ele pode sair sem largura)
        if (b.dataset.aba === 'codigo' && GOOGLE_CLIENT_ID) botaoGoogle($('googleEntrarBotao'), 'entrar');
    }));

    async function enviarEntrada(form, fn, args, aoEntrar) {
        const btn = form.querySelector('button');
        btn.disabled = true;
        clearTimeout(tentarDeNovo);
        mostrarErroEntrada('');
        try {
            const r = await rpc(fn, args);
            if (!r || !r.token) throw Object.assign(new Error(ERROS[r && r.message] || 'Algo deu errado na fazenda.'), { code: r && r.message });
            token = r.token;
            store.set(LS.token, token);
            aplicarEstado(r.estado);
            mostrarFazenda();
            aoEntrar(r);
        } catch (e) {
            mostrarErroEntrada(e.message);
        } finally {
            btn.disabled = false;
        }
    }

    el.formNova.addEventListener('submit', (e) => {
        e.preventDefault();
        const apelido = el.inApelido.value.trim();
        if (apelido.length < 2) return mostrarErroEntrada(ERROS.apelido_invalido);
        enviarEntrada(el.formNova, 'fazenda_criar', { p_apelido: apelido, p_convite: store.get(LS.convite) }, (r) => {
            store.set(LS.codigo, r.codigo);
            store.del(LS.convite);
            el.conviteFaixa.hidden = true;
            // Mostra o código logo de cara para a pessoa anotar
            abrirPainel('conta', false, true);
            if (r.convite) toast(`${ico('coracao', 16)} Presente do convite de ${esc(r.convite.apelido)}: +${r.convite.moedas} ${ico('moeda', 14)}!`, 'festa');
        });
    });

    el.formCodigo.addEventListener('submit', (e) => {
        e.preventDefault();
        const codigo = el.inCodigo.value.trim().toUpperCase().replace(/\s+/g, '');
        if (!codigo) return;
        enviarEntrada(el.formCodigo, 'fazenda_recuperar', { p_codigo: codigo }, () => {
            store.set(LS.codigo, codigo);
            toast('Bem-vindo(a) de volta!');
        });
    });

    /* ---------- Loop ---------- */
    let ultimoPoll = Date.now();
    setInterval(() => {
        if (!S) return;
        desenharEnergia();
        atualizarBotaoAnuncio();
        atualizarLago();
        if (S.visitante && Date.parse(S.visitante.ate) <= agora()) {   // fase 76: acabaram os 10 min dela
            const p = VISITAS[S.visitante.tipo];
            S.visitante = null;
            atualizarVisitante();
            if (painelAtual === 'visitante') { fecharPainel(); if (p) toast(`${spr(p.sprite, 20, 'dungeon')} ${p.nome} foi embora. Daqui a pouco chega outra visita.`); }
            if (document.visibilityState === 'visible' && Date.now() - mexeuEm < 5 * 60000 && Date.now() - ultimoPoll > 10000) {
                ultimoPoll = Date.now();   // alguém jogando: já busca a próxima
                recarregar();
            }
        }
        if (S.clima && (A.faseDoDia(agora()).noite !== noiteMostrada || climaVisto() !== climaMostrado)) desenharClima();   // virou o dia ou a noite (ou passou a tempestade)
        if (painelAtual === 'oficina') {
            const c = oficinaDoPainel(), o = c && infoOficina(c), alvo = el.painelCorpo.querySelector('[data-oficina-agora]');
            if (o && alvo) alvo.innerHTML = htmlOficinaAgora(o);
        }
        if (painelAtual === 'canteiro') {   // menu da planta: a barra anda e, quando amadurece, vira "Colher"
            const i = info(canteiro(menuCanteiro)), alvo = el.painelCorpo.querySelector('[data-canteiro-agora]');
            if (alvo && i.fase === 'crescendo') alvo.innerHTML = htmlCanteiroAgora(i);
            else if (alvo) abrirPainel('canteiro', true);
        }
        if (document.visibilityState === 'visible' && Date.now() - ultimoPoll > intervaloBusca()) {
            ultimoPoll = Date.now();
            recarregar();
        }
    }, 1000);

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && S) {
            ultimoPoll = mexeuEm = Date.now();
            recarregar();
        }
    });

    /* ---------- Início ---------- */
    (async function iniciar() {
        try {
            await A.carregar();
        } catch (e) {
            el.entradaCarregando.textContent = e.message;
            return;
        }
        cena.iniciar();
        ajustarMargens();
        iniciarAnuncios();
        if (!token) return mostrarEntrada();
        abrirFazendaSalva(0);
    })();

    // Abre a fazenda do token salvo. Servidor lento ou fora do ar não é sessão expirada: fica na
    // porteira tentando de novo (10 s, 20 s, 40 s, depois de minuto em minuto) em vez de cair na
    // tela de entrada, que parecia "deslogou".
    let tentarDeNovo = null;
    async function abrirFazendaSalva(tentativa) {
        clearTimeout(tentarDeNovo);
        el.entradaCarregando.hidden = false;
        el.entradaCarregando.textContent = tentativa ? 'Tentando de novo…' : 'Abrindo a porteira…';
        try {
            aplicarEstado(await rpc('fazenda_carregar', { p_token: token, p_cat: versaoCatalogos() }));
        } catch (e) {
            if (saiuDoJogo(e) || !token) {
                if (token) sair(false);
                mostrarEntrada();
                return mostrarErroEntrada(e.message);
            }
            const espera = Math.min(60, 10 * 2 ** tentativa);
            el.entradaCarregando.innerHTML = `<p>${esc(e.message)}</p><p>Sua fazenda está guardada. Tentando de novo em ${espera} s…</p>
                <p><button type="button" class="botao pequeno verde" data-tentar-agora>Tentar agora</button>
                <button type="button" class="botao pequeno creme" data-entrar-codigo>Entrar com o código</button></p>`;
            tentarDeNovo = setTimeout(() => abrirFazendaSalva(tentativa + 1), espera * 1000);
            return;
        }
        mostrarFazenda();
        if (compraDoLink) acompanharCompra(compraDoLink);
        if (conviteDoLink) {
            store.del(LS.convite);
            toast('Esse convite é para quem ainda não tem fazenda. Você pode chamar os seus amigos pelo Perfil!');
        }
        const salvo = store.get(LS.tutorial);
        if (salvo !== null && salvo !== 'feito') { passoTutorial = Number(salvo) || 0; mostrarPasso(); }
    }
    el.entradaCarregando.addEventListener('click', (e) => {
        if (e.target.closest('[data-tentar-agora]')) abrirFazendaSalva(0);
        else if (e.target.closest('[data-entrar-codigo]')) { clearTimeout(tentarDeNovo); mostrarEntrada(); }
    });
})();

/* Meu 2027 — as telas. Cada toque muda a memória na hora, redesenha só o bloco que mudou e entra numa fila;
   a fila manda os dias mudados juntos, 0,8 s depois do último toque (um pedido para vários toques).
   Enquanto não vai, fica guardada neste aparelho e vai quando a internet voltar. */
(function () {
  'use strict';
  const C = window.M27Calc, N = window.M27Nuvem;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MENOS = '\u2212';
  const nf0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const int = (v) => nf0.format(v);
  const dec = (v) => nf1.format(v);
  const pct = (v) => (v == null ? '—' : nf1.format(v * 100) + '%');
  const sinal = (v, f = int) => (v > 0 ? '+' + f(v) : v < 0 ? MENOS + f(-v) : f(0));
  const plural = (n, um, varios) => `${int(n)} ${n === 1 ? um : varios}`;
  const icone = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;

  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MES3 = MESES.map((m) => m.slice(0, 3));
  const SEMANA = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
  const SEM3 = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
  const hoje = () => C.iso(new Date());
  const anoPadrao = () => Math.max(C.anoDe(hoje()), 2027);
  const partes = (d) => d.split('-').map(Number);
  function dataLonga(d, comAno) {
    const [a, m, dd] = partes(d);
    return `${SEMANA[C.diaSemana(d)]}, ${dd} de ${MESES[m - 1]}${comAno || a !== C.anoDe(hoje()) ? ` de ${a}` : ''}`;
  }
  const dataCurta = (d) => { const [, m, dd] = partes(d); return `${SEM3[C.diaSemana(d)]}, ${dd} ${MES3[m - 1]}`; };
  const dataNum = (d) => { const [a, m, dd] = partes(d); return `${String(dd).padStart(2, '0')}/${String(m).padStart(2, '0')}/${a}`; };
  const diaMes = (d) => { const [, m, dd] = partes(d); return `${String(dd).padStart(2, '0')}/${String(m).padStart(2, '0')}`; };
  const nomeMes = (mes) => { const [a, m] = partes(mes + '-01'); return `${MESES[m - 1]} de ${a}`; };
  function lista(itens) { return itens.length <= 1 ? itens.join('') : itens.slice(0, -1).join(', ') + ' e ' + itens[itens.length - 1]; }

  const REFEICOES = ['café da manhã', 'almoço', 'lanche', 'jantar'];
  const LIMITE_IA = 5; // estimativas por foto por dia e por pessoa (o banco confere: m27_ia_pedir)
  // a estimativa usa o plano gratuito do Gemini: o aviso aparece ao ligar, antes de cada envio e em Ajustes
  const AVISO_GRATIS = 'No plano gratuito do Gemini, que o Meu 2027 usa, o Google pode usar a foto, o texto e a resposta para melhorar os produtos dele, e pessoas podem revisar esse conteúdo.';
  const nomeRefeicao = (i, n) => (n === 4 && i < 4 ? REFEICOES[i] : `${i + 1}ª refeição`);
  const Maiusc = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // ---------- estado ----------
  const E = {
    uid: null, nome: '', email: '',
    perfil: null, metas: [], dias: new Map(), extras: [], avaliacoes: [], fotos: [],
    intestino: [], intestinoCarregado: false, // o Cocô bonito: só na memória, nunca na cópia do aparelho
    aguaPeriodo: null, // o período da água que a pessoa escolheu (sem escolha: o da hora)
    pend: new Map(), carregou: false, temCache: false, carregadoEm: 0,
    dia: hoje(), resumo: { modo: 'semana', ref: hoje() }, hist: { mes: hoje().slice(0, 7) }, anoMetas: anoPadrao(),
    corpo: { comparar: false, escolhidas: [] }, intervalo: null,
    desfazer: null,
  };
  const urlsLocais = new Map(); // caminho -> blob: da foto recém-enviada (aparece na hora, sem baixar de novo)

  const vazioDia = () => ({ treino: false, cardio_min: 0, refeicoes: '', nota: '', salada: false, fruta: false, legumes: false, agua_manha_ml: 0, agua_tarde_ml: 0, agua_noite_ml: 0 });
  const pegaDia = (d) => Object.assign(vazioDia(), E.dias.get(d) || {});
  const diaVazio = (x) => !x.treino && !(x.cardio_min > 0) && !/[pl]/.test(x.refeicoes || '') && !(x.nota || '').trim()
    && !x.salada && !x.fruta && !x.legumes && !(C.aguaDe(x).total > 0);
  function poeDia(d, x) { if (diaVazio(x)) E.dias.delete(d); else E.dias.set(d, x); }
  const metasDe = (d) => C.metasDoAno(E.metas, C.anoDe(d));
  const extrasDe = (d) => E.extras.filter((e) => e.data === d).sort((a, b) => (a.criado_em < b.criado_em ? -1 : 1));
  const foraDe = (d) => extrasDe(d).filter(C.ehExtra); // extras fora da dieta (sem refeição)
  const comidasDe = (d, r) => extrasDe(d).filter((e) => Number(e.refeicao) === r); // o que foi registrado na refeição r (1, 2…)
  const intestinoDe = (d) => E.intestino.filter((x) => x.data === d).sort((a, b) => (a.hora < b.hora ? -1 : a.hora > b.hora ? 1 : 0));
  const fotosDe = (f) => E.fotos.filter(f);
  const iaLigada = () => !!(E.perfil && E.perfil.ia_ligada);
  // a estimativa está pronta no servidor (a chave do Gemini foi colocada)? true / false / null = ainda não deu para saber
  // (sem internet, por exemplo): aí o botão aparece e, se der erro, a mensagem explica. Conferir não conta uso nem chama a IA.
  const IA = { pronta: null, conferidaEm: 0, conferindo: null };
  function conferirIa() {
    const validade = IA.pronta === true ? 30 * 60e3 : 0; // pronta: confere de novo a cada 30 min; não pronta: a cada vez (a chave pode ter acabado de entrar)
    if (IA.conferindo) return IA.conferindo;
    if (IA.conferidaEm && Date.now() - IA.conferidaEm < validade) return Promise.resolve(IA.pronta);
    IA.conferindo = Promise.resolve(N.estadoIa ? N.estadoIa() : null).then((v) => (v === true || v === false ? v : null)).catch(() => null)
      .then((v) => { IA.pronta = v; IA.conferidaEm = v === null ? 0 : Date.now(); IA.conferindo = null; mostrarEstadoIa(); return v; });
    return IA.conferindo;
  }
  const TEXTO_IA_SERVIDOR = {
    true: 'No servidor: pronta para estimar.',
    false: 'No servidor: ainda não ativada (falta colocar a chave do Gemini). Enquanto isso, as calorias são preenchidas à mão.',
    null: 'No servidor: não deu para conferir agora. Se a estimativa não responder, as calorias são preenchidas à mão.',
  };
  // depois de conferir: atualiza o que estiver na tela (a linha de Ajustes e a caixa da IA do extra, se ela ainda não começou)
  function mostrarEstadoIa() {
    const linha = $('[data-p="ia-servidor"]');
    if (linha) linha.textContent = TEXTO_IA_SERVIDOR[String(IA.pronta)];
    const caixa = $('#folha-corpo [data-p="ia"]');
    if (caixa && iaLigada() && !E.iaFoto && !caixa.querySelector('.ia-caixa')) caixa.innerHTML = blocoIa();
  }
  // o primeiro dia de uso: antes dele, nada conta como "sem marcar"
  function inicioDados() {
    let ini = E.perfil && E.perfil.aceitou_em ? C.iso(new Date(E.perfil.aceitou_em)) : hoje();
    for (const d of E.dias.keys()) if (d < ini) ini = d;
    for (const e of E.extras) if (e.data < ini) ini = e.data;
    return ini;
  }

  // ---------- aparelho (cache) ----------
  const kCache = () => 'm27.cache.' + E.uid;
  const kPend = () => 'm27.pend.' + E.uid;
  function aplicar(dados) {
    E.perfil = dados.perfil || null;
    E.metas = dados.metas || [];
    E.dias = new Map((dados.dias || []).map(([d, t, c, r, n, sa, fr, le, am, at, an]) => [d, { treino: !!t, cardio_min: Number(c) || 0, refeicoes: r || '', nota: n || '',
      salada: !!sa, fruta: !!fr, legumes: !!le, agua_manha_ml: Number(am) || 0, agua_tarde_ml: Number(at) || 0, agua_noite_ml: Number(an) || 0 }]));
    E.extras = dados.extras || [];
    E.avaliacoes = dados.avaliacoes || [];
    E.fotos = dados.fotos || [];
    E.intestino = (dados.intestino || []).map((x) => Object.assign({}, x, { hora: String(x.hora || '').slice(0, 5) }));
    E.intestinoCarregado = !!dados.intestino;
    for (const [d, x] of E.pend) poeDia(d, Object.assign(pegaDia(d), x)); // o que ainda não foi para a nuvem vale mais
  }
  // a cópia do aparelho (para abrir sem internet). O Cocô bonito e a legenda das cores ficam de fora: só na conta.
  function empacotar() {
    const perfil = E.perfil ? Object.assign({}, E.perfil) : null;
    if (perfil) { delete perfil.legenda_verde; delete perfil.legenda_amarelo; delete perfil.legenda_vermelho; }
    return { perfil, metas: E.metas, dias: Array.from(E.dias, ([d, x]) => [d, x.treino, x.cardio_min, x.refeicoes, x.nota || null,
      !!x.salada, !!x.fruta, !!x.legumes, x.agua_manha_ml || 0, x.agua_tarde_ml || 0, x.agua_noite_ml || 0]),
      extras: E.extras, avaliacoes: E.avaliacoes, fotos: E.fotos };
  }
  let tCache = 0;
  function gravarCache() {
    clearTimeout(tCache); tCache = 0;
    if (!E.uid) return; // saiu da conta: nada volta para o aparelho
    try { localStorage.setItem(kCache(), JSON.stringify({ v: 1, em: Date.now(), intervalo: E.intervalo, dados: empacotar() })); } catch (e) { /* aparelho cheio: segue sem cache */ }
  }
  // junta mudanças seguidas numa gravação só; ao fechar ou trocar de app grava na hora (ver visibilitychange/pagehide)
  function guardarCache() {
    clearTimeout(tCache);
    tCache = setTimeout(gravarCache, 300);
  }
  function lerCache() {
    try {
      const p = JSON.parse(localStorage.getItem(kPend()) || '[]');
      E.pend = new Map(p);
    } catch (e) { E.pend = new Map(); }
    try {
      const c = JSON.parse(localStorage.getItem(kCache()) || 'null');
      if (c && c.v === 1 && c.dados) { aplicar(c.dados); E.intervalo = c.intervalo; E.temCache = true; return true; }
    } catch (e) { /* cache estragado: ignora */ }
    aplicar({});
    return false;
  }
  const guardarPend = () => { try { localStorage.setItem(kPend(), JSON.stringify(Array.from(E.pend))); } catch (e) { /* ok */ } };

  // ---------- nuvem ----------
  async function carregar() {
    const a = C.anoDe(hoje());
    const de = `${a - 1}-01-01`, ate = `${Math.max(a, anoPadrao())}-12-31`;
    const r = await N.rpc('m27_carregar', { p_de: de, p_ate: ate });
    E.intervalo = { de, ate };
    aplicar(r || {});
    E.carregou = true;
    E.carregadoEm = Date.now();
    guardarCache();
  }

  // estado de salvar (topo e menu lateral)
  function salvar(tipo, texto) { $$('[data-salvar]').forEach((el) => { el.textContent = texto; el.dataset.tipo = tipo; }); }

  let tEnvio = 0, enviando = false, tentativas = 0;
  // um dia como vai para m27_salvar_dias. Campo que não está no dia (fila antiga, de antes da água) não vai: o banco mantém
  const NOVOS = ['salada', 'fruta', 'legumes', 'agua_manha_ml', 'agua_tarde_ml', 'agua_noite_ml'];
  function paraNuvem(d, x) {
    const o = { data: d, treino: !!x.treino, cardio_min: x.cardio_min || 0, refeicoes: x.refeicoes || '', nota: x.nota || null };
    for (const k of NOVOS) if (k in x) o[k] = k.startsWith('agua') ? Math.max(0, Math.round(Number(x[k]) || 0)) : !!x[k];
    return o;
  }
  function agendar(ms = 800) { clearTimeout(tEnvio); tEnvio = setTimeout(enviar, ms); }
  function fila(d, x) {
    E.pend.set(d, Object.assign({}, x));
    guardarPend();
    guardarCache();
    salvar('', 'Salvando…');
    agendar();
  }
  async function enviar(saindo) {
    if (!E.pend.size || !E.uid) return;
    if (enviando) { agendar(400); return; }
    enviando = true;
    const lote = Array.from(E.pend);
    try {
      await N.rpc('m27_salvar_dias', { p_dias: lote.map(([d, x]) => paraNuvem(d, x)) }, { manter: !!saindo });
      for (const [d, x] of lote) { const agora = E.pend.get(d); if (agora && JSON.stringify(agora) === JSON.stringify(x)) E.pend.delete(d); }
      guardarPend();
      tentativas = 0;
      salvar('', E.pend.size ? 'Salvando…' : 'Salvo');
      if (E.pend.size) agendar(200);
    } catch (e) {
      tentativas++;
      salvar('erro', N.semRede(e) ? 'Sem internet: guardado neste aparelho' : 'Não salvou ainda: tentando de novo');
      if (!saindo) agendar(Math.min(60000, 4000 * 2 ** Math.min(tentativas, 4)));
    } finally { enviando = false; }
  }
  addEventListener('online', () => agendar(0));
  addEventListener('pagehide', () => { if (tCache) gravarCache(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (tCache) gravarCache(); if (E.pend.size) { clearTimeout(tEnvio); enviar(true); } return; }
    // voltou para a aba depois de um tempo: busca o que mudou em outro aparelho
    if (E.uid && E.carregou && Date.now() - E.carregadoEm > 10 * 60000 && !E.pend.size) carregar().then(() => rota()).catch(() => {});
  });

  // muda um dia, redesenha e põe na fila; `rotulo` mostra o aviso com Desfazer
  function mudarDia(d, f, rotulo) {
    const antes = pegaDia(d);
    const x = pegaDia(d);
    f(x);
    poeDia(d, x);
    fila(d, x);
    redesenhar();
    if (rotulo) aviso(rotulo, () => { poeDia(d, antes); fila(d, antes); redesenhar(); aviso('Desfeito'); });
  }

  // ---------- aviso rápido ----------
  let tAviso = 0;
  function aviso(texto, desfazer) {
    const el = $('#aviso-rapido');
    clearTimeout(tAviso);
    el.innerHTML = `<span>${esc(texto)}</span>${desfazer ? '<button type="button" class="botao-texto" data-acao="desfazer">Desfazer</button>' : ''}`;
    el.hidden = false;
    E.desfazer = desfazer || null;
    tAviso = setTimeout(() => { el.hidden = true; E.desfazer = null; }, desfazer ? 6000 : 3500);
  }
  const falhou = (e, o = 'salvar') => aviso(N.semRede(e) ? `Sem internet: não deu para ${o}. Tente de novo quando voltar.` : `Não deu para ${o} agora. Tente de novo.`);

  // troca o miolo de um bloco sem perder o foco de quem estava usando o teclado
  function trocar(el, html) {
    if (!el) return;
    const ativo = document.activeElement;
    const foco = ativo && el.contains(ativo) ? ativo.dataset.foco : null;
    el.innerHTML = html;
    if (foco) { const f = el.querySelector(`[data-foco="${foco}"]`); if (f) f.focus({ preventScroll: true }); }
  }

  // ---------- folhas ----------
  const folha = () => $('#folha');
  function abrirFolha(titulo, html) {
    $('#folha-titulo').textContent = titulo;
    $('#folha-corpo').innerHTML = html;
    const f = folha();
    if (!f.open) f.showModal();
    const primeiro = $('#folha-corpo input:not([type=hidden]):not([type=checkbox]), #folha-corpo select, #folha-corpo textarea');
    if (primeiro && matchMedia('(pointer: fine)').matches) primeiro.focus();
  }
  function fecharFolha() { const f = folha(); if (f.open) f.close(); E.fotoEscolhida = null; }
  folha().addEventListener('close', () => {
    E.fotoEscolhida = null; E.iaFoto = null;
    if (E.iaUrl) { URL.revokeObjectURL(E.iaUrl); E.iaUrl = null; }
    $('#folha-corpo').innerHTML = '';
  });
  folha().addEventListener('click', (ev) => { if (ev.target === folha()) fecharFolha(); });
  let respostaConfirmar = null;
  function confirmar({ titulo, texto, botao = 'Apagar', perigo = true }) {
    $('#confirmar-titulo').textContent = titulo;
    $('#confirmar-texto').textContent = texto;
    $('#confirmar-sim').textContent = botao;
    $('#confirmar-sim').classList.toggle('perigo', perigo);
    $('#confirmar-sim').classList.toggle('primario', !perigo);
    $('#confirmar').returnValue = '';
    $('#confirmar').showModal();
    return new Promise((ok) => { respostaConfirmar = ok; });
  }
  $('#confirmar').addEventListener('close', () => { if (respostaConfirmar) { respostaConfirmar($('#confirmar').returnValue === 'sim'); respostaConfirmar = null; } });

  // ---------- fotos ----------
  function aleatorio(n) { return Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => (b % 36).toString(36)).join(''); }
  async function reduzir(arquivo, lado = 1080) {
    if (!arquivo || !/^image\//.test(arquivo.type || 'image/')) throw new Error('Escolha uma imagem.');
    if (arquivo.size > 40e6) throw new Error('Essa imagem é grande demais. Escolha outra.');
    let fonte, w, h, url = null;
    try {
      fonte = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
      w = fonte.width; h = fonte.height;
    } catch (e) {
      url = URL.createObjectURL(arquivo);
      fonte = await new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => falha(new Error('Não deu para abrir essa imagem.')); i.src = url; });
      w = fonte.naturalWidth; h = fonte.naturalHeight;
    }
    const k = Math.min(1, lado / Math.max(w, h)), cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    const cv = document.createElement('canvas');
    cv.width = cw; cv.height = ch;
    cv.getContext('2d').drawImage(fonte, 0, 0, cw, ch); // redesenhar no canvas tira a localização (GPS) e os outros dados da foto
    if (fonte.close) fonte.close();
    if (url) URL.revokeObjectURL(url);
    const como = (tipo, q) => new Promise((ok) => cv.toBlob(ok, tipo, q));
    let blob = await como('image/webp', 0.8);
    if (!blob || blob.type !== 'image/webp') blob = await como('image/jpeg', 0.82);
    if (blob && blob.size > 1400000) blob = await como('image/jpeg', 0.6);
    if (!blob) throw new Error('Não deu para preparar a foto.');
    return { blob, largura: cw, altura: ch };
  }
  async function guardarFoto(arquivo, campos) {
    const r = await reduzir(arquivo);
    const caminho = `${E.uid}/${campos.tipo}/${campos.data}-${aleatorio(12)}.${r.blob.type === 'image/webp' ? 'webp' : 'jpg'}`;
    await N.enviarFoto(caminho, r.blob);
    try {
      const linha = await N.inserir('m27_fotos', { user_id: E.uid, data: campos.data, tipo: campos.tipo, pose: campos.pose || null,
        refeicao: campos.refeicao || null, extra_id: campos.extra_id || null, caminho, largura: r.largura, altura: r.altura, bytes: r.blob.size });
      urlsLocais.set(caminho, URL.createObjectURL(r.blob));
      E.fotos.push(linha);
      guardarCache();
      return linha;
    } catch (e) {
      await N.apagarFotos([caminho]).catch(() => {});
      throw e;
    }
  }
  async function apagarFotos(lista) {
    if (!lista.length) return;
    await N.apagarFotos(lista.map((f) => f.caminho));
    const ids = new Set(lista.map((f) => f.id));
    await N.apagar('m27_fotos', 'id=in.(' + Array.from(ids).join(',') + ')');
    E.fotos = E.fotos.filter((f) => !ids.has(f.id));
    lista.forEach((f) => { const u = urlsLocais.get(f.caminho); if (u) URL.revokeObjectURL(u); urlsLocais.delete(f.caminho); });
    guardarCache();
  }
  const imgFoto = (f, alt, cls = '') => `<img ${cls ? `class="${cls}" ` : ''}data-caminho="${esc(f.caminho)}" alt="${esc(alt)}" loading="lazy" decoding="async"${f.largura ? ` width="${f.largura}" height="${f.altura}"` : ''}>`;
  async function preencherFotos(raiz) {
    const imgs = $$('img[data-caminho]:not([src])', raiz || document);
    if (!imgs.length) return;
    const caminhos = Array.from(new Set(imgs.map((i) => i.dataset.caminho)));
    let urls = {};
    const falta = caminhos.filter((c) => !urlsLocais.has(c));
    if (falta.length) { try { urls = await N.linksDasFotos(falta); } catch (e) { /* sem internet: fica o quadro vazio */ } }
    imgs.forEach((i) => { const u = urlsLocais.get(i.dataset.caminho) || urls[i.dataset.caminho]; if (u) i.src = u; });
  }
  const descreverFoto = (f) => (f.tipo === 'evolucao' ? `Foto de evolução${f.pose ? ', ' + f.pose : ''}, ${dataNum(f.data)}` : `Foto de refeição, ${dataNum(f.data)}`);
  function verFoto(id) {
    const f = E.fotos.find((x) => x.id === id);
    if (!f) return;
    abrirFolha(f.tipo === 'evolucao' ? `Evolução, ${diaMes(f.data)}` : `Refeição, ${diaMes(f.data)}`, `
      ${imgFoto(f, descreverFoto(f), 'foto-grande')}
      <p class="mudo">${esc(Maiusc(dataLonga(f.data, true)))}${f.pose ? ' · ' + esc(f.pose) : ''}${f.refeicao ? ' · ' + esc(nomeRefeicao(f.refeicao - 1, metasDe(f.data).refeicoes_dia)) : ''}</p>
      <div class="linha-botoes"><button type="button" class="botao perigo" data-acao="apagar-foto" data-id="${esc(f.id)}">Apagar foto</button></div>`);
    preencherFotos($('#folha-corpo'));
  }
  // escolher arquivo: um input escondido só, reaproveitado
  // `camera`: abre a câmera do celular direto (no computador abre a escolha de arquivo)
  function escolherFoto(camera) {
    return new Promise((ok) => {
      const inp = $('#escolher-foto');
      inp.value = '';
      if (camera) inp.setAttribute('capture', 'environment'); else inp.removeAttribute('capture');
      inp.onchange = () => ok(inp.files && inp.files[0] ? inp.files[0] : null);
      inp.oncancel = () => ok(null);
      inp.click();
    });
  }

  // ======================================================================
  // HOJE — o que falta marcar hoje?
  // ======================================================================
  function telaHoje() {
    const sec = $('[data-tela="hoje"]');
    sec.innerHTML = `
      <div class="titulo"><h1 id="t-hoje" tabindex="-1" data-p="saudacao"></h1><p data-p="achado"></p></div>
      <div class="dia-nav" data-p="dianav"></div>
      <div class="grade grade-2">
        <div class="coluna grade">
          <section class="bloco o1" aria-labelledby="h-comida">
            <div class="bloco-topo"><h2 id="h-comida">Alimentação</h2><span class="mudo" data-p="kcal-dia"></span></div>
            <div class="foto-comida">
              <button type="button" class="botao primario largo" data-acao="comida-camera" data-foco="comida-camera">${icone('foto')}Tirar foto da comida</button>
              <button type="button" class="botao largo" data-acao="comida-galeria" data-foco="comida-galeria">${icone('galeria')}Escolher da galeria</button>
            </div>
            <p class="nota foto-comida-nota">A foto só vai para a estimativa de calorias depois que você conferir e tocar em “Enviar”. <button type="button" class="botao-texto" data-acao="comida-sem-foto" data-foco="comida-sem-foto">Registrar sem foto</button></p>
            <div data-p="refeicoes"></div>
            <div class="sub-bloco" data-p="extras"></div>
          </section>
          <section class="bloco o4" data-p="treino" aria-labelledby="h-treino"></section>
          <section class="bloco o5 cresce" data-p="cardio" aria-labelledby="h-cardio"></section>
        </div>
        <div class="coluna grade">
          <section class="bloco o2" data-p="habitos" aria-labelledby="h-habitos"></section>
          <section class="bloco o3" data-p="agua" aria-labelledby="h-agua"></section>
          <section class="bloco o6 cresce" data-p="coco" aria-labelledby="h-coco"></section>
        </div>
      </div>`;
    hojePartes();
  }
  const parte = (p) => $(`[data-tela="hoje"] [data-p="${p}"]`);
  function hojePartes() {
    const d = E.dia, x = pegaDia(d), h = hoje(), n = metasDe(d).refeicoes_dia;
    const hr = new Date().getHours();
    const primeiro = (E.nome || '').trim().split(/\s+/)[0];
    parte('saudacao').textContent = `${hr >= 5 && hr < 12 ? 'Bom dia' : hr >= 12 && hr < 18 ? 'Boa tarde' : 'Boa noite'}${primeiro ? ', ' + primeiro : ''}.`;
    const faltam = [];
    if (!x.treino) faltam.push('o treino');
    const refs = C.refeicoesDe(x.refeicoes, n), semMarca = [];
    for (let i = 0; i < n; i++) if (refs[i] !== 'p' && refs[i] !== 'l') semMarca.push(i);
    if (semMarca.length > 2) faltam.push(`${int(semMarca.length)} refeições`);
    else semMarca.forEach((i) => faltam.push((n === 4 ? 'o ' : 'a ') + nomeRefeicao(i, n)));
    parte('achado').textContent = `${Maiusc(dataLonga(d))} · ${faltam.length ? `falta marcar ${lista(faltam)}` : 'tudo marcado'}.`;
    trocar(parte('dianav'), `
      <button type="button" class="botao-icone" data-acao="dia-ant" data-foco="dia-ant" aria-label="Dia anterior"${E.intervalo && d <= E.intervalo.de ? ' disabled' : ''}>${icone('ant')}</button>
      <span>${d === h ? 'Hoje' : esc(Maiusc(dataCurta(d)))}</span>
      <button type="button" class="botao-icone" data-acao="dia-prox" data-foco="dia-prox" aria-label="Dia seguinte"${d >= h ? ' disabled' : ''}>${icone('prox')}</button>
      ${d !== h ? '<button type="button" class="botao-texto" data-acao="dia-hoje" data-foco="dia-hoje">Voltar para hoje</button>' : ''}`);

    // treino + a semana (cada dia leva para ele)
    const iniSem = C.inicioSemana(d);
    let feitosSem = 0, semana = '';
    for (let k = 0; k < 7; k++) {
      const dd = C.somaDias(iniSem, k), t = !!(E.dias.get(dd) || {}).treino, fut = dd > h;
      if (t) feitosSem++;
      semana += `<button type="button" class="${t ? 't' : ''}${fut ? ' f' : ''}${dd === d ? ' atual' : ''}" data-acao="ir-dia" data-d="${dd}"${fut ? ' disabled' : ''}
        aria-label="${esc(Maiusc(dataCurta(dd)))}: ${t ? 'treino feito' : fut ? 'ainda não chegou' : 'sem treino'}"${dd === d ? ' aria-current="date"' : ''}><span>${SEM3[k]}</span><i></i></button>`;
    }
    const metaSem = C.treinos(E.dias, C.anoDe(d), h, metasDe(d).treinos_ano).metaPorSemana;
    trocar(parte('treino'), `
      <div class="bloco-topo"><h2 id="h-treino">Treino</h2><span class="mudo">${d === h ? 'de hoje' : esc(dataCurta(d))}</span></div>
      ${x.treino ? `<div class="treino-feito"><span class="ok">${icone('ok')}</span><div><b>Treino feito</b></div>
        <button type="button" class="botao-texto" data-acao="treino" data-foco="treino" aria-pressed="true">Desfazer</button></div>`
        : '<button type="button" class="botao primario largo" data-acao="treino" data-foco="treino" aria-pressed="false">Marcar treino feito</button>'}
      <div class="semana-dias" role="group" aria-label="Treinos da semana">${semana}</div>
      <p class="nota">${plural(feitosSem, 'treino', 'treinos')} nesta semana${d >= C.inicioSemana(h) ? '' : ' (de ' + diaMes(iniSem) + ')'} · o ritmo da meta pede ${dec(metaSem)} por semana.</p>
      ${linhaDoAno(h)}`);

    // cardio
    const m = metasDe(d), ini = C.inicioSemana(d), fim = C.fimSemana(d);
    const sem = C.resumo(E.dias, [], ini, fim, h, 0).cardio;
    const meta = m.cardio_semana, falta = Math.max(0, meta - sem);
    const restam = d >= ini && h <= fim ? 7 - C.diaSemana(h) : 0;
    const porDia = falta && restam ? Math.ceil(falta / restam) : 0;
    const estaSemana = h >= ini && h <= fim;
    trocar(parte('cardio'), `
      <div class="bloco-topo"><h2 id="h-cardio">Cardio</h2><button type="button" class="botao-texto" data-acao="corrigir" data-foco="corrigir">Corrigir</button></div>
      <p class="figura">${int(x.cardio_min)} <small>min ${d === h ? 'hoje' : 'no dia'}</small></p>
      <div class="somas">${[10, 20, 30, 45].map((v) => `<button type="button" class="botao pequeno" data-acao="somar" data-min="${v}" data-foco="somar-${v}" aria-label="Somar ${v} minutos">+${v}</button>`).join('')}</div>
      <form class="corrigir" data-form="cardio" hidden><label class="mudo" for="cardio-exato">Minutos no dia</label>
        <input id="cardio-exato" name="min" type="number" inputmode="numeric" min="0" max="1440" step="1" value="${x.cardio_min}">
        <button type="submit" class="botao pequeno">Salvar</button></form>
      <div class="trilho" role="img" aria-label="${int(sem)} de ${int(meta)} minutos na semana"><i style="width:${meta ? Math.min(100, (sem / meta) * 100) : 0}%"></i></div>
      <div class="trilho-pontas"><span>${estaSemana ? 'Esta semana' : 'Semana de ' + diaMes(ini)}: ${int(sem)} min</span><span>meta ${int(meta)} min</span></div>
      <p class="nota" style="margin-top:8px">${falta === 0 ? 'Meta da semana batida.' : estaSemana ? `Faltam ${int(falta)} min: ${int(porDia)} min por dia até domingo.` : `Ficaram faltando ${int(falta)} min nessa semana.`}</p>
      ${(() => { const v = C.porDia(E.dias, ini, fim, 'cardio_min'); return barrinhas(v, SEM3, Math.round(meta / 7), `Cardio por dia na semana: ${v.map((m, k) => `${SEM3[k]} ${m} min`).join(', ')}`, C.entre(ini, d), `ritmo ${int(Math.round(meta / 7))} min por dia`); })()}`);

    // alimentação: as refeições (no plano / livre, foto e o que foi registrado em cada uma) e os extras
    const marcadas = (refs.match(/[pl]/g) || []).length;
    const linhas = [];
    const total = Math.max(n, refs.replace(/-+$/, '').length);
    for (let i = 0; i < total; i++) {
      const v = refs[i];
      const nome = nomeRefeicao(i, n);
      const fotos = fotosDe((f) => f.tipo === 'refeicao' && f.data === d && f.refeicao === i + 1 && !f.extra_id);
      const comidas = comidasDe(d, i + 1);
      linhas.push(`<li class="refeicao">
        <span class="refeicao-nome">${esc(Maiusc(nome))}</span>
        <div class="escolha" role="group" aria-label="${esc(Maiusc(nome))}">
          <button type="button" data-acao="refeicao" data-i="${i}" data-v="p" data-foco="r${i}p" aria-pressed="${v === 'p'}">No plano</button>
          <button type="button" data-acao="refeicao" data-i="${i}" data-v="l" data-foco="r${i}l" aria-pressed="${v === 'l'}">Livre</button>
        </div>
        <span class="refeicao-foto">${fotos.map((f) => `<button type="button" class="miniatura" data-acao="ver-foto" data-id="${esc(f.id)}" aria-label="Ver foto: ${esc(nome)}">${imgFoto(f, '')}</button>`).join('')}
          <button type="button" class="botao-icone" data-acao="foto-refeicao" data-i="${i}" data-foco="f${i}" aria-label="Foto sem calorias: ${esc(nome)} (opcional)">${icone('foto')}</button></span>
        ${comidas.length ? `<div class="comidas extras">${comidas.map((e) => linhaExtra(e)).join('')}</div>` : ''}
      </li>`);
    }
    const todas = extrasDe(d), kcalDia = todas.reduce((a, e) => a + (Number(e.kcal) || 0), 0), aprox = todas.some((e) => e.estimativa);
    parte('kcal-dia').textContent = `${int(marcadas)} de ${int(n)} refeições marcadas`;
    trocar(parte('refeicoes'), `<ul class="refeicoes">${linhas.join('')}</ul>
      ${todas.length ? `<div class="extras-total total-dia"><span>Total registrado no dia</span><b>${aprox ? 'cerca de ' : ''}${int(kcalDia)} kcal</b></div>` : ''}`);

    // extras (fora da dieta)
    const ex = foraDe(d), kcal = ex.reduce((a, e) => a + (Number(e.kcal) || 0), 0);
    trocar(parte('extras'), `
      <div class="bloco-topo"><h3 id="h-extras">Extras</h3><span class="mudo">fora da dieta</span></div>
      ${ex.length ? `<div class="extras">${ex.map((e) => linhaExtra(e)).join('')}</div>
        <div class="extras-total"><span>Total dos extras</span><b>${ex.some((e) => e.estimativa) ? 'cerca de ' : ''}${int(kcal)} kcal</b></div>` : '<p class="vazio">Nada fora da dieta neste dia.</p>'}
      <div style="margin-top:14px"><button type="button" class="botao" data-acao="extra-novo" data-foco="extra-novo">${icone('mais')}Adicionar extra</button></div>`);

    hojeHabitos(d, h);
    hojeAgua(d, h);
    hojeCoco(d, h);
    preencherFotos(parte('refeicoes'));
    preencherFotos(parte('extras'));
  }

  // salada e fruta (todo dia) e legumes (1 vez na semana)
  function hojeHabitos(d, h) {
    const x = pegaDia(d), eHoje = d === h;
    const ini = C.inicioSemana(d), fim = C.fimSemana(d), sem = C.habitosSemana(E.dias, ini, fim, h);
    const diasLeg = Array.from(C.cadaDia(ini, fim)).filter((dd) => (E.dias.get(dd) || {}).legumes);
    const botao = (k, nome, feito) => `<button type="button" class="habito" data-acao="habito" data-h="${k}" data-foco="h-${k}" aria-pressed="${!!x[k]}">
        <span class="habito-marca" aria-hidden="true">${x[k] ? icone('ok') : ''}</span>
        <span class="habito-texto"><b>${nome}</b><small>${x[k] ? feito : 'Toque para marcar'}</small></span></button>`;
    const estaSemana = h >= ini && h <= fim;
    const leg = sem.legumesOk
      ? `<p class="estado ok">${icone('ok')}<span>Legumes ${estaSemana ? 'nesta semana' : 'na semana'}: cumprido (${esc(lista(diasLeg.map((dd) => SEMANA[C.diaSemana(dd)])))})</span></p>`
      : `<p class="estado">${estaSemana ? 'Legumes nesta semana: ainda falta (1 vez na semana).' : 'Legumes na semana: faltou.'}</p>`;
    trocar(parte('habitos'), `
      <div class="bloco-topo"><h2 id="h-habitos">Salada, fruta e legumes</h2><span class="mudo">${eHoje ? 'de hoje' : esc(dataCurta(d))}</span></div>
      <div class="habitos">
        ${botao('salada', eHoje ? 'Salada hoje' : 'Salada no dia', 'Feito: objetivo do dia')}
        ${botao('fruta', eHoje ? 'Fruta hoje' : 'Fruta no dia', 'Feito: objetivo do dia')}
        ${botao('legumes', eHoje ? 'Legumes hoje' : 'Legumes no dia', 'Feito: conta para a semana')}
      </div>
      ${leg}`);
  }

  // água: 3 L no dia, em manhã (1,5 L), tarde (1 L) e noite (0,5 L)
  const litros = (ml) => nf1.format(ml / 1000);
  const EM_PERIODO = { manha: 'de manhã', tarde: 'à tarde', noite: 'à noite' };
  function periodoAgua() { return E.aguaPeriodo || C.periodoDaHora(new Date().getHours()); }
  function hojeAgua(d, h) {
    const a = C.aguaDe(pegaDia(d)), p = periodoAgua();
    const barra = (k) => `<div class="agua-periodo">
        <div class="trilho-pontas"><span><b>${Maiusc(C.NOME_PERIODO[k])}</b></span><span>${litros(a[k])} de ${litros(C.AGUA[k])} L</span></div>
        <div class="trilho${a[k] >= C.AGUA[k] ? ' cheio' : ''}" role="img" aria-label="${Maiusc(C.NOME_PERIODO[k])}: ${litros(a[k])} de ${litros(C.AGUA[k])} litros"><i style="width:${Math.min(100, (a[k] / C.AGUA[k]) * 100)}%"></i></div></div>`;
    trocar(parte('agua'), `
      <div class="bloco-topo"><h2 id="h-agua">Água</h2><button type="button" class="botao-texto" data-acao="agua-corrigir" data-foco="agua-corrigir">Corrigir</button></div>
      <p class="figura">${litros(a.total)} <small>de ${litros(C.AGUA.dia)} L ${d === h ? 'hoje' : 'no dia'}</small></p>
      ${a.naMeta ? `<p class="estado ok">${icone('ok')}<span>Meta de água do dia batida</span></p>` : `<p class="nota">Faltam ${litros(C.AGUA.dia - a.total)} L para os 3 L do dia.</p>`}
      <div class="agua-periodos">${C.PERIODOS.map(barra).join('')}</div>
      <div class="campo" style="margin-top:14px"><span class="rotulo" id="agua-onde">Somar em</span>
        <div class="segmentos largo" role="radiogroup" aria-labelledby="agua-onde">${C.PERIODOS.map((k) => `<button type="button" role="radio" data-acao="agua-periodo" data-per="${k}" data-foco="ap-${k}" aria-checked="${k === p}">${Maiusc(C.NOME_PERIODO[k])}</button>`).join('')}</div></div>
      <div class="somas agua-somas">${[250, 500].map((v) => `<button type="button" class="botao" data-acao="agua-somar" data-ml="${v}" data-foco="agua-${v}" aria-label="Somar ${v} ml ${EM_PERIODO[p]}">+${v} ml</button>`).join('')}
        <button type="button" class="botao" data-acao="agua-outro" data-foco="agua-outro">Outro valor</button></div>
      <form class="corrigir" data-form="agua-outro" hidden><label class="mudo" for="agua-valor">Quanto ${esc(EM_PERIODO[p])} (ml ou litros)</label>
        <input id="agua-valor" name="valor" inputmode="decimal" autocomplete="off" placeholder="ex.: 300 ou 1,5">
        <button type="submit" class="botao">Somar</button></form>
      <form class="formulario agua-corrigir" data-form="agua-corrigir" hidden>
        <p class="nota">O total de cada período no dia, em ml (ou em litros: 1,5).</p>
        <div class="tres">${C.PERIODOS.map((k) => `<label class="campo"><span>${Maiusc(C.NOME_PERIODO[k])}</span><input name="${k}" inputmode="decimal" autocomplete="off" value="${a[k]}"></label>`).join('')}</div>
        <p class="erro" data-p="erro" hidden></p>
        <div class="linha-botoes"><button type="submit" class="botao primario">Salvar água</button></div></form>`);
  }

  // Cocô bonito: cada vez que foi ao banheiro, com a cor que a pessoa escolhe. Sem significado inventado.
  const NOME_COR = { verde: 'Verde', amarelo: 'Amarelo', vermelho: 'Vermelho' };
  const legendaDe = (cor) => String((E.perfil && E.perfil['legenda_' + cor]) || '').trim();
  const corTexto = (cor) => { const l = legendaDe(cor); return `${NOME_COR[cor]}${l ? ' · ' + l : ''}`; };
  function hojeCoco(d, h) {
    const el = parte('coco');
    if (!el) return;
    const topo = `<div class="bloco-topo"><h2 id="h-coco">Cocô bonito</h2><button type="button" class="botao-texto" data-acao="coco-legenda" data-foco="coco-legenda">Legenda das cores</button></div>
      <figure class="vovo"><img src="/meu2027/imagens/vovo-juju.webp" alt="Desenho da Vovó Juju" width="72" height="72" decoding="async"><figcaption>Em homenagem à <b>Vovó Juju</b></figcaption></figure>`;
    if (!E.intestinoCarregado) {
      trocar(el, `${topo}<p class="vazio">Os registros do Cocô bonito não ficam guardados neste aparelho: aparecem quando a internet voltar.</p>`);
      return;
    }
    const regs = intestinoDe(d), ini = C.inicioSemana(d), fim = C.fimSemana(d), sem = C.contarIntestino(E.intestino, ini, fim);
    const porCor = C.CORES.filter((c) => sem[c]).map((c) => plural(sem[c], NOME_COR[c].toLowerCase(), NOME_COR[c].toLowerCase() + 's'));
    let semana = '';
    for (let k = 0; k < 7; k++) {
      const dd = C.somaDias(ini, k), q = intestinoDe(dd).length, fut = dd > h;
      semana += `<button type="button" class="${q ? 't' : ''}${fut ? ' f' : ''}${dd === d ? ' atual' : ''}" data-acao="ir-dia" data-d="${dd}"${fut ? ' disabled' : ''}
        aria-label="${esc(Maiusc(dataCurta(dd)))}: ${plural(q, 'registro', 'registros')}"${dd === d ? ' aria-current="date"' : ''}><span>${SEM3[k]}</span><b>${fut ? '' : int(q)}</b></button>`;
    }
    trocar(el, `${topo}
      <p class="nota">Toque na cor para registrar ${d === h ? 'agora' : `em ${esc(dataCurta(d))}`}. Depois dá para corrigir a hora.</p>
      <div class="cores">${C.CORES.map((c) => `<button type="button" class="cor-botao" data-acao="coco" data-cor="${c}" data-foco="coco-${c}">
          <i class="cor ${c}" aria-hidden="true"></i><span><b>${NOME_COR[c]}</b>${legendaDe(c) ? `<small>${esc(legendaDe(c))}</small>` : ''}</span></button>`).join('')}</div>
      <h3 class="rotulo" style="margin:16px 0 6px">${d === h ? 'Hoje' : esc(Maiusc(dataCurta(d)))}</h3>
      ${regs.length ? `<div class="extras">${regs.map((r) => `<button type="button" class="extra" data-acao="coco-editar" data-id="${esc(r.id)}" data-foco="c${esc(r.id)}">
          <span><i class="cor ${esc(r.cor)}" aria-hidden="true"></i> ${esc(corTexto(r.cor))}</span><span class="num">${esc(r.hora)}</span></button>`).join('')}</div>`
        : `<p class="vazio">Nenhum registro ${d === h ? 'hoje' : 'neste dia'}.</p>`}
      <div class="semana-dias contagem" role="group" aria-label="Registros por dia na semana">${semana}</div>
      <p class="nota">${h >= ini && h <= fim ? 'Esta semana' : `Semana de ${diaMes(ini)}`}: ${plural(sem.total, 'registro', 'registros')}${porCor.length ? ` (${lista(porCor)})` : ''}.</p>`);
  }
  function linhaDoAno(h) {
    const ano = anoPadrao(), mt = C.metasDoAno(E.metas, ano), tr = C.treinos(E.dias, ano, h, mt.treinos_ano);
    const antes = h < `${ano}-01-01`;
    return `<a class="ano-linha" href="#metas" data-ir="metas"><span><b>Treinos em ${ano}</b></span><span class="mudo num">${antes
      ? `${ano} começa em ${plural(C.entre(h, `${ano}-01-01`), 'dia', 'dias')}`
      : `${int(tr.feito)} de ${int(mt.treinos_ano)} · ${ritmoCurto(tr)}`} ›</span></a>`;
  }
  // barrinhas: minutos por dia (ou por semana); a linha tracejada é o ritmo da meta
  function barrinhas(valores, rotulos, meta, rotuloAria, atual, rotuloMeta) {
    const topo = Math.max(meta || 0, ...valores, 1);
    return `<div class="barrinhas" role="img" aria-label="${esc(rotuloAria)}">${valores.map((v, i) => `<span class="${i === atual ? 'atual' : ''}${v ? '' : ' zero'}">
      <b style="height:${Math.round((v / topo) * 100)}%"></b><small>${esc(rotulos[i])}</small></span>`).join('')}
      ${meta ? `<i style="bottom:calc(18px + (100% - 18px) * ${(meta / topo).toFixed(3)})" data-rotulo="${esc(rotuloMeta || '')}"></i>` : ''}</div>`;
  }
  function ritmoCurto(tr) {
    if (tr.falta === 0) return 'meta batida';
    if (tr.encerrado) return `faltaram ${int(tr.falta)}`;
    if (tr.diferenca >= 1) return `${plural(tr.diferenca, 'treino', 'treinos')} à frente do ritmo`;
    if (tr.diferenca <= -1) return `${plural(-tr.diferenca, 'treino', 'treinos')} atrás do ritmo`;
    return 'no ritmo';
  }
  // "cerca de 650 kcal" quando é estimativa; com a faixa da IA, "cerca de 650 kcal, faixa 550–750"
  const kcalTexto = (e, comFaixa) => `${e.estimativa ? 'cerca de ' : ''}${int(e.kcal)} kcal${comFaixa && e.kcal_min != null ? `, faixa ${int(e.kcal_min)}–${int(e.kcal_max)}` : ''}`;
  function linhaExtra(e) {
    const foto = E.fotos.find((f) => f.extra_id === e.id);
    // duas linhas, para o nome não ser cortado no celular: o que foi / "cerca de 570 kcal · faixa 480–680"
    return `<button type="button" class="extra" data-acao="extra-editar" data-id="${esc(e.id)}" data-foco="x${esc(e.id)}">
      ${foto ? `<span class="miniatura" style="flex:none">${imgFoto(foto, '')}</span>` : ''}
      <span class="extra-texto"><span class="extra-nome">${esc(e.descricao)}</span>
        <span class="extra-kcal"><b class="num">${kcalTexto(e)}</b>${e.kcal_min != null && e.kcal_max != null ? `<span> · faixa ${int(e.kcal_min)}–${int(e.kcal_max)}</span>` : ''}${e.fonte === 'ia' ? ' <span class="pilula">estimativa da IA</span>' : ''}</span></span>
      ${icone('prox')}</button>`;
  }

  // formulário de comida / extra (novo ou editar). `op.refeicao`: a refeição já escolhida (1, 2…; null = extra);
  // `op.arquivo`: a foto que veio do botão "Tirar foto da comida" ou "Escolher da galeria"
  function formExtra(id, data, op = {}) {
    const e = id ? E.extras.find((x) => x.id === id) : null;
    const d = e ? e.data : data || E.dia;
    const n = metasDe(d).refeicoes_dia;
    const foto = e ? E.fotos.find((f) => f.extra_id === e.id) : null;
    const ref = e ? (C.ehExtra(e) ? null : Number(e.refeicao)) : op.refeicao === undefined ? null : op.refeicao;
    const vistos = new Set(), recentes = [];
    for (const x of E.extras.slice().sort((a, b) => (a.criado_em > b.criado_em ? -1 : 1))) {
      const k = x.descricao.trim().toLowerCase();
      if (!vistos.has(k) && recentes.length < 4) { vistos.add(k); recentes.push(x); }
    }
    const opcoes = [];
    for (let i = 0; i < Math.max(n, ref || 0); i++) opcoes.push([String(i + 1), Maiusc(nomeRefeicao(i, n))]);
    opcoes.push(['', 'Extra (fora da dieta)']);
    const titulo = e ? (C.ehExtra(e) ? 'Editar extra' : 'Editar comida') : op.arquivo || op.comida ? `Comida de ${d === hoje() ? 'hoje' : diaMes(d)}` : `Extra de ${d === hoje() ? 'hoje' : diaMes(d)}`;
    abrirFolha(titulo, `
      <form class="formulario" data-form="extra" data-id="${e ? esc(e.id) : ''}" data-data="${esc(d)}"${e && e.fonte === 'ia' ? ` data-kcal-ia="${e.kcal}"` : ''}${e && e.fonte === 'ia' && e.kcal_min != null ? ` data-kcal-min="${e.kcal_min}" data-kcal-max="${e.kcal_max}"` : ''} novalidate>
        <div class="campo"><span>Foto${op.arquivo || foto ? '' : ' (opcional)'}</span>
          <div class="linha-botoes" style="align-items:center;justify-content:flex-start" data-p="foto-extra">${foto ? `<button type="button" class="miniatura" data-acao="ver-foto" data-id="${esc(foto.id)}" aria-label="Ver foto">${imgFoto(foto, '')}</button>` : ''}
            <button type="button" class="botao" data-acao="escolher-foto-extra">${icone('foto')}${foto ? 'Trocar foto' : 'Escolher foto'}</button></div>
          <label class="marcar" data-p="guardar-foto"${op.arquivo ? '' : ' hidden'}><input type="checkbox" name="guardar_foto" checked> Guardar a foto junto (pasta privada, só você vê)</label></div>
        <fieldset class="campo"><legend>Refeição</legend>
          <div class="opcoes">${opcoes.map(([v, t]) => `<label><input type="radio" name="refeicao" value="${v}"${String(ref == null ? '' : ref) === v ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div></fieldset>
        <label class="campo"><span>O que foi</span><input name="descricao" maxlength="120" required autocomplete="off" value="${e ? esc(e.descricao) : ''}" placeholder="${op.arquivo ? 'Se deixar vazio, a estimativa sugere' : ''}"></label>
        ${!e && recentes.length ? `<div class="campo"><span class="mudo" style="font-weight:400">Repetir um recente</span><div class="chips">${recentes.map((r) => `<button type="button" data-acao="repetir-extra" data-d="${esc(r.descricao)}" data-k="${r.kcal}" data-e="${r.estimativa ? 1 : 0}">${esc(r.descricao)} · ${int(r.kcal)} kcal</button>`).join('')}</div></div>` : ''}
        <div class="campo" data-p="ia">${blocoIa()}</div>
        <label class="campo"><span>Calorias (kcal)</span><input name="kcal" type="number" inputmode="numeric" min="0" max="10000" step="1" required value="${e ? e.kcal : ''}">
          <small>Pode ser um número aproximado: marque como estimativa e mude quando quiser.</small></label>
        <label class="marcar"><input type="checkbox" name="estimativa"${!e || e.estimativa ? ' checked' : ''}> É uma estimativa</label>
        <p class="erro" data-p="erro" hidden></p>
        <div class="linha-botoes espalhar">${e ? '<button type="button" class="botao perigo" data-acao="apagar-extra" data-id="' + esc(e.id) + '">Apagar</button>' : '<span></span>'}
          <button type="submit" class="botao primario">Salvar</button></div>
      </form>`);
    if (op.arquivo) {
      E.fotoEscolhida = op.arquivo;
      mostrarFotoEscolhida($('#folha-corpo [data-p="foto-extra"]'), op.arquivo, 'escolher-foto-extra');
    }
    preencherFotos($('#folha-corpo'));
    if (iaLigada()) conferirIa();
  }
  async function salvarExtra(form) {
    const f = new FormData(form);
    const erro = $('[data-p="erro"]', form);
    const faixaIa = form.dataset.kcalMin != null && form.dataset.kcalMin !== '' ? { min: form.dataset.kcalMin, max: form.dataset.kcalMax } : null;
    const v = C.limparExtra({ descricao: f.get('descricao'), kcal: f.get('kcal'), estimativa: !!f.get('estimativa'), kcalIa: form.dataset.kcalIa,
      refeicao: f.get('refeicao') || null, faixaIa });
    if (v.erro) { erro.textContent = v.erro === 'descricao' ? 'Escreva o que foi (até 120 letras).' : v.erro === 'refeicao' ? 'Escolha a refeição.' : 'Coloque as calorias, de 0 a 10.000.'; erro.hidden = false; return; }
    const guardar = !form.guardar_foto || form.guardar_foto.checked || $('[data-p="guardar-foto"]', form).hidden;
    const botao = $('[type=submit]', form);
    botao.disabled = true; botao.textContent = 'Salvando…';
    try {
      const id = form.dataset.id, campos = v.extra;
      let e;
      if (id) {
        e = await N.mudar('m27_extras', id, Object.assign({ atualizado_em: new Date().toISOString() }, campos));
        E.extras = E.extras.map((x) => (x.id === id ? e : x));
      } else {
        e = await N.inserir('m27_extras', Object.assign({ user_id: E.uid, data: form.dataset.data }, campos));
        E.extras.push(e);
      }
      guardarCache();
      if (E.fotoEscolhida && guardar) {
        const velha = E.fotos.filter((x) => x.extra_id === e.id);
        await guardarFoto(E.fotoEscolhida, { tipo: 'refeicao', data: e.data, extra_id: e.id });
        if (velha.length) await apagarFotos(velha).catch(() => {});
      }
      fecharFolha();
      redesenhar();
      const onde = C.ehExtra(e) ? 'Extra' : Maiusc(nomeRefeicao(Number(e.refeicao) - 1, metasDe(e.data).refeicoes_dia));
      aviso(id ? `${onde}: atualizado` : `${onde}: ${e.descricao}, ${kcalTexto(e)}`);
    } catch (e) {
      botao.disabled = false; botao.textContent = 'Salvar';
      erro.textContent = N.semRede(e) ? 'Sem internet. Tente de novo quando voltar.' : (e.message && !/HTTP|violates|permission/.test(e.message) ? e.message : 'Não deu para salvar agora. Tente de novo.');
      erro.hidden = false;
    }
  }
  // ---------- estimativa por foto (IA opcional, desligada até a pessoa ligar em Ajustes) ----------
  function blocoIa() {
    if (!iaLigada()) return `<p class="nota">A estimativa de calorias pela foto é opcional e está desligada: preencha as calorias à mão, ou ligue a estimativa.</p>
      <div class="linha-botoes" style="margin-top:8px"><button type="button" class="botao" data-acao="ia-ligar">Ligar a estimativa por foto</button></div>`;
    if (IA.pronta === false) return `<p class="nota" data-p="ia-aguardando">A estimativa por foto ainda não foi ativada no servidor do Meu 2027. Preencha as calorias à mão; quando ela for ativada, o botão “Estimar pela foto” aparece aqui.</p>`;
    return `<div class="linha-botoes" style="align-items:center"><button type="button" class="botao" data-acao="ia-previa">Estimar pela foto</button></div>
      <small>Você vê a foto e o texto antes de enviar. O resultado é uma estimativa aproximada, que você confere e muda. Até ${LIMITE_IA} por dia.</small>`;
  }
  // põe a caixa da estimativa na tela e rola até ela (no celular ela fica abaixo da dobra)
  function caixaIa(caixa, html) {
    caixa.innerHTML = html;
    const reduzido = matchMedia('(prefers-reduced-motion: reduce)').matches;
    caixa.scrollIntoView({ block: 'nearest', behavior: reduzido ? 'auto' : 'smooth' });
  }
  function mostrarFotoEscolhida(lugar, arq, acao) {
    if (!lugar) return;
    const u = URL.createObjectURL(arq);
    lugar.innerHTML = `<span class="miniatura"><img src="${u}" alt="Foto escolhida"></span><span class="mudo">${esc(arq.name || 'foto')}</span>
      <button type="button" class="botao pequeno" data-acao="${acao}">Trocar</button>`;
  }
  function previaIa(form) {
    const r = E.iaFoto, desc = String(form.descricao.value || '').trim();
    if (E.iaUrl) URL.revokeObjectURL(E.iaUrl);
    E.iaUrl = URL.createObjectURL(r.blob);
    return `<div class="ia-caixa"><p><b>Vai para a estimativa</b></p>
      <div class="ia-previa"><img src="${E.iaUrl}" alt="A foto que vai para a estimativa" width="${r.largura}" height="${r.altura}">
        <ul><li>Esta foto, refeita neste aparelho com ${int(r.largura)} × ${int(r.altura)} px (${int(Math.max(1, Math.round(r.blob.size / 1024)))} KB), sem localização.</li>
          <li>${desc ? `O texto “${esc(desc)}”.` : 'Nenhum texto: o campo “O que foi” está vazio.'}</li>
          <li>Seu nome e seu e-mail não vão.</li></ul></div>
      <p class="nota">Vai para o Gemini, do Google. ${esc(AVISO_GRATIS)} Confira se a foto mostra só a comida.</p>
      <div class="linha-botoes"><button type="button" class="botao" data-acao="ia-cancelar">Cancelar</button>
        <button type="button" class="botao primario" data-acao="ia-enviar">Enviar para estimar</button></div></div>`;
  }
  const CONFIANCA = { baixa: 'confiança baixa', media: 'confiança média', alta: 'confiança alta' };
  function resultadoIa(x) {
    const it = [x.proteina_g != null ? `proteína ~${int(x.proteina_g)} g` : null, x.carboidratos_g != null ? `carboidrato ~${int(x.carboidratos_g)} g` : null,
      x.gorduras_g != null ? `gordura ~${int(x.gorduras_g)} g` : null, CONFIANCA[x.confianca] || null].filter(Boolean);
    const faixa = x.kcal_min != null && x.kcal_max != null ? `, faixa ${int(x.kcal_min)}–${int(x.kcal_max)}` : '';
    return `<div class="ia-caixa" role="status"><p><span class="pilula">estimativa da IA</span> <b class="num">cerca de ${int(x.kcal)} kcal${faixa}</b></p>
      ${it.length ? `<p class="mudo">${esc(Maiusc(lista(it)))}.</p>` : ''}${x.observacao ? `<p class="mudo">${esc(x.observacao)}</p>` : ''}
      <p class="nota">É um número aproximado, não exato, já colocado nas calorias abaixo: confira e mude se precisar antes de salvar.${x.demo ? ' Na demonstração este valor é um exemplo fixo: nenhuma IA foi chamada.' : ''}</p>
      <div class="linha-botoes"><button type="button" class="botao-texto" data-acao="ia-previa">Estimar de novo</button></div></div>`;
  }
  function erroIa(e) {
    const MSG = {
      ia_desligada: 'A estimativa está desligada na sua conta. Ligue em Ajustes.',
      limite_do_dia: `Você já usou as ${LIMITE_IA} estimativas de hoje. Amanhã libera de novo. Dá para preencher as calorias à mão.`,
      nao_e_comida: 'A foto não parece ser de comida. Escolha outra ou preencha as calorias à mão.',
      recusou: 'A IA não estimou esta foto. Preencha as calorias à mão.',
      foto_invalida: 'Essa foto não pôde ser enviada. Escolha outra.',
      sem_chave: 'A estimativa ainda não foi ativada no servidor. Preencha as calorias à mão.',
      cota_gratuita: 'A cota gratuita da estimativa acabou por agora. Preencha as calorias à mão; mais tarde dá para tentar de novo.',
      sem_login: 'Seu login precisa ser renovado. Saia e entre de novo para usar a estimativa. Dá para preencher as calorias à mão.',
    };
    const cod = e && e.dados && e.dados.erro;
    if (cod === 'sem_chave') { IA.pronta = false; IA.conferidaEm = Date.now(); }
    let m = MSG[cod] || (e && e.status === 404 ? MSG.sem_chave : '');
    if (!m) m = N.semRede(e) ? (navigator.onLine ? 'A estimativa não respondeu. Ela pode ainda não estar ativada no servidor. Preencha as calorias à mão.' : 'Sem internet. Preencha as calorias à mão ou tente quando voltar.')
      : 'Não deu para estimar agora. Preencha as calorias à mão ou tente de novo.';
    return `<div class="ia-caixa"><p class="erro">${esc(m)}</p><div class="linha-botoes"><button type="button" class="botao-texto" data-acao="ia-cancelar">Voltar</button></div></div>`;
  }
  async function mudarIa(ligar) {
    if (ligar) {
      const ok = await confirmar({ titulo: 'Ligar a estimativa por foto?', botao: 'Ligar', perigo: false,
        texto: `Quando você tocar em “Enviar para estimar”, a foto do extra (reduzida, sem localização) e o texto que você escreveu vão para o Gemini, do Google, que faz a estimativa. ${AVISO_GRATIS} Envie só fotos de comida, sem rosto nem documento. Nada vai sem esse toque, e dá para desligar quando quiser.` });
      if (!ok) return;
    }
    try {
      const agora = new Date().toISOString();
      E.perfil = Object.assign({}, E.perfil, await N.inserir('m27_perfil', Object.assign({ user_id: E.uid, ia_ligada: ligar, atualizado_em: agora }, ligar ? { ia_ligada_em: agora } : {}), { upsert: true, conflito: 'user_id' }));
      guardarCache();
      if (telaAtual === 'ajustes') telaAjustes();
      const caixa = $('#folha-corpo [data-p="ia"]');
      if (caixa) { caixa.innerHTML = blocoIa(); if (ligar) conferirIa(); }
      aviso(ligar ? 'Estimativa por foto ligada' : 'Estimativa por foto desligada');
    } catch (e) { falhou(e, ligar ? 'ligar' : 'desligar'); }
  }

  // ---------- água ----------
  function somarAgua(ml) {
    const p = periodoAgua(), k = `agua_${p}_ml`, atual = pegaDia(E.dia)[k] || 0;
    if (!(ml > 0)) { aviso('Coloque quanto bebeu, em ml (300) ou litros (1,5).'); return; }
    if (atual + ml > 10000) { aviso('Um período vai até 10 litros. Use “Corrigir” para mudar o total.'); return; }
    mudarDia(E.dia, (x) => { x[k] = atual + ml; }, `+${int(ml)} ml ${EM_PERIODO[p]}`);
  }
  function salvarAgua(form) {
    const erro = $('[data-p="erro"]', form), v = {};
    for (const k of C.PERIODOS) {
      const ml = C.lerMl(form[k].value);
      if (ml == null) { erro.textContent = `${Maiusc(C.NOME_PERIODO[k])}: coloque de 0 a 10.000 ml (ou em litros, como 1,5).`; erro.hidden = false; form[k].focus(); return; }
      v[k] = ml;
    }
    mudarDia(E.dia, (x) => { for (const k of C.PERIODOS) x[`agua_${k}_ml`] = v[k]; }, `Água: ${litros(v.manha + v.tarde + v.noite)} L no dia`);
  }

  // ---------- Cocô bonito ----------
  const horaAgora = () => { const t = new Date(); return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`; };
  const normCoco = (r) => Object.assign({}, r, { hora: String(r.hora || '').slice(0, 5) });
  async function registrarCoco(cor, botao) {
    const v = C.limparIntestino({ data: E.dia, hora: horaAgora(), cor });
    if (v.erro) return;
    if (botao) botao.disabled = true;
    try {
      const r = normCoco(await N.inserir('m27_intestino', Object.assign({ user_id: E.uid }, v.registro)));
      E.intestino.push(r);
      redesenhar();
      aviso(`Cocô bonito: ${NOME_COR[cor].toLowerCase()} às ${r.hora}`, async () => {
        try { await N.apagar('m27_intestino', 'id=eq.' + encodeURIComponent(r.id)); E.intestino = E.intestino.filter((x) => x.id !== r.id); redesenhar(); aviso('Desfeito'); } catch (e) { falhou(e, 'desfazer'); }
      });
    } catch (e) { if (botao && botao.isConnected) botao.disabled = false; falhou(e, 'registrar'); }
  }
  function formCoco(id, data) {
    const r = id ? E.intestino.find((x) => x.id === id) : null, h = hoje();
    const d = r ? r.data : data || E.dia;
    abrirFolha(r ? 'Editar registro' : 'Novo registro', `
      <form class="formulario" data-form="coco" data-id="${r ? esc(r.id) : ''}" novalidate>
        <div class="duas">
          <label class="campo"><span>Dia</span><input name="data" type="date" max="${h}" value="${esc(d)}" required></label>
          <label class="campo"><span>Hora</span><input name="hora" type="time" value="${esc(r ? r.hora : horaAgora())}" required></label>
        </div>
        <fieldset class="campo"><legend>Cor</legend>
          <div class="opcoes cores-opcoes">${C.CORES.map((c) => `<label><input type="radio" name="cor" value="${c}"${(r ? r.cor : 'verde') === c ? ' checked' : ''}><span><i class="cor ${c}" aria-hidden="true"></i>${esc(corTexto(c))}</span></label>`).join('')}</div></fieldset>
        <p class="erro" data-p="erro" hidden></p>
        <div class="linha-botoes espalhar">${r ? `<button type="button" class="botao perigo" data-acao="apagar-coco" data-id="${esc(r.id)}">Apagar registro</button>` : '<span></span>'}
          <button type="submit" class="botao primario">Salvar</button></div>
      </form>`);
  }
  async function salvarCoco(form) {
    const f = new FormData(form), erro = $('[data-p="erro"]', form), id = form.dataset.id;
    const v = C.limparIntestino({ data: f.get('data'), hora: f.get('hora'), cor: f.get('cor') });
    const MSG = { data: 'Escolha o dia.', hora: 'Coloque a hora (por exemplo, 08:30).', cor: 'Escolha a cor.' };
    if (v.erro || v.registro.data > hoje()) { erro.textContent = v.erro ? MSG[v.erro] : 'Escolha um dia até hoje.'; erro.hidden = false; return; }
    const b = $('[type=submit]', form); b.disabled = true; b.textContent = 'Salvando…';
    try {
      if (id) {
        const r = normCoco(await N.mudar('m27_intestino', id, Object.assign({ atualizado_em: new Date().toISOString() }, v.registro)));
        E.intestino = E.intestino.map((x) => (x.id === id ? r : x));
      } else E.intestino.push(normCoco(await N.inserir('m27_intestino', Object.assign({ user_id: E.uid }, v.registro))));
      fecharFolha(); redesenhar(); aviso(id ? 'Registro atualizado' : 'Registro salvo');
    } catch (e) {
      b.disabled = false; b.textContent = 'Salvar';
      erro.textContent = N.semRede(e) ? 'Sem internet. Tente de novo quando voltar.' : 'Não deu para salvar agora. Tente de novo.'; erro.hidden = false;
    }
  }
  async function apagarCoco(id) {
    const r = E.intestino.find((x) => x.id === id);
    if (!r) return;
    const ok = await confirmar({ titulo: 'Apagar este registro?', texto: `${NOME_COR[r.cor]}, ${dataLonga(r.data)} às ${r.hora}. Não dá para desfazer.`, botao: 'Apagar registro' });
    if (!ok) return;
    try {
      await N.apagar('m27_intestino', 'id=eq.' + encodeURIComponent(id));
      E.intestino = E.intestino.filter((x) => x.id !== id);
      fecharFolha(); redesenhar(); aviso('Registro apagado');
    } catch (e) { falhou(e, 'apagar'); }
  }
  function formLegenda() {
    abrirFolha('Legenda das cores', `
      <form class="formulario" data-form="legenda" novalidate>
        <p class="nota">Se quiser, escreva o que cada cor quer dizer para você. Sem legenda, aparecem só as cores. Só você vê.</p>
        ${C.CORES.map((c) => `<label class="campo"><span><i class="cor ${c}" aria-hidden="true"></i> ${NOME_COR[c]}</span><input name="${c}" maxlength="60" autocomplete="off" value="${esc(legendaDe(c))}"></label>`).join('')}
        <p class="erro" data-p="erro" hidden></p>
        <div class="linha-botoes"><button type="submit" class="botao primario">Salvar legenda</button></div>
      </form>`);
  }
  async function salvarLegenda(form) {
    const erro = $('[data-p="erro"]', form), v = {};
    for (const c of C.CORES) { const t = String(form[c].value || '').trim(); v['legenda_' + c] = t ? t.slice(0, 60) : null; }
    const b = $('[type=submit]', form); b.disabled = true; b.textContent = 'Salvando…';
    try {
      E.perfil = Object.assign({}, E.perfil, await N.inserir('m27_perfil', Object.assign({ user_id: E.uid, atualizado_em: new Date().toISOString() }, v), { upsert: true, conflito: 'user_id' }));
      fecharFolha(); redesenhar(); aviso('Legenda salva');
    } catch (e) {
      b.disabled = false; b.textContent = 'Salvar legenda';
      erro.textContent = N.semRede(e) ? 'Sem internet. Tente de novo quando voltar.' : 'Não deu para salvar agora. Tente de novo.'; erro.hidden = false;
    }
  }

  async function apagarExtra(id) {
    const e = E.extras.find((x) => x.id === id);
    if (!e) return;
    const ok = await confirmar({ titulo: 'Apagar este extra?', texto: `“${e.descricao}”, ${int(e.kcal)} kcal, de ${dataLonga(e.data)}. A foto dele também sai.`, botao: 'Apagar extra' });
    if (!ok) return;
    try {
      await apagarFotos(E.fotos.filter((f) => f.extra_id === id));
      await N.apagar('m27_extras', 'id=eq.' + encodeURIComponent(id));
      E.extras = E.extras.filter((x) => x.id !== id);
      guardarCache();
      fecharFolha();
      redesenhar();
      aviso('Extra apagado');
    } catch (err) { falhou(err, 'apagar'); }
  }

  // ======================================================================
  // METAS — estou no ritmo das metas do ano?
  // ======================================================================
  function anosDisponiveis() {
    const a = C.anoDe(hoje()), anos = new Set([anoPadrao()]);
    for (const d of E.dias.keys()) anos.add(C.anoDe(d));
    E.metas.forEach((m) => anos.add(Number(m.ano)));
    return Array.from(anos).filter((x) => x >= a - 1 && x <= anoPadrao()).sort();
  }
  function telaMetas() {
    const ano = E.anoMetas, h = hoje(), m = C.metasDoAno(E.metas, ano);
    const tr = C.treinos(E.dias, ano, h, m.treinos_ano);
    const ca = C.cardio(E.dias, ano, h, m.cardio_semana);
    const de = `${ano}-01-01`, ate = `${ano}-12-31`;
    const ra = C.resumo(E.dias, E.extras, de, ate, h, m.refeicoes_dia, inicioDados());
    const antes = h < de, depois = h > ate;
    let achado;
    if (antes) achado = `${ano} começa em ${plural(C.entre(h, de), 'dia', 'dias')}. As metas valem a partir de 1º de janeiro.`;
    else if (tr.falta === 0) achado = `Meta de treinos batida: ${int(tr.feito)} de ${int(tr.treinos_ano || m.treinos_ano)}.`;
    else if (depois) achado = `${ano} terminou com ${int(tr.feito)} de ${int(m.treinos_ano)} treinos.`;
    else achado = `${Maiusc(ritmoCurto(tr))}: ${dec(tr.porSemana)} treinos por semana até 31 de dezembro fecham a meta.`;
    const anos = anosDisponiveis();
    const sec = $('[data-tela="metas"]');
    const esperadoPct = m.treinos_ano ? Math.min(100, (tr.esperado / m.treinos_ano) * 100) : 0;
    sec.innerHTML = `
      <div class="titulo titulo-linha"><div class="titulo"><h1 id="t-metas" tabindex="-1">Metas de ${ano}</h1><p>${esc(achado)}</p></div>
        <div class="linha-botoes">${anos.length > 1 ? `<div class="segmentos" role="group" aria-label="Ano">${anos.map((a) => `<button type="button" data-acao="ano-metas" data-ano="${a}" aria-pressed="${a === ano}">${a}</button>`).join('')}</div>` : ''}
          <button type="button" class="botao" data-acao="mudar-metas" data-ano="${ano}">Mudar metas</button></div></div>
      <div class="grade grade-2">
        <div class="coluna grade"><section class="bloco cresce" aria-labelledby="h-mtreinos">
          <div class="bloco-topo"><h2 id="h-mtreinos">Treinos</h2><span class="mudo">meta: ${int(m.treinos_ano)} no ano</span></div>
          <p class="figura lider">${int(tr.feito)} <small>de ${int(m.treinos_ano)}</small></p>
          <div class="trilho" role="img" aria-label="${int(tr.feito)} de ${int(m.treinos_ano)} treinos; o ritmo da meta pede ${dec(tr.esperado)} até hoje">
            <i style="width:${Math.min(100, tr.pct * 100)}%"></i>${!antes && !depois ? `<b style="left:${esperadoPct}%"></b>` : ''}</div>
          <div class="trilho-pontas"><span>0</span><span>${!antes && !depois ? `o traço é onde o ritmo pede hoje: ${dec(tr.esperado)}` : ''}</span><span>${int(m.treinos_ano)}</span></div>
          <dl class="fatos" style="margin-top:12px">
            <div><dt>Falta</dt><dd>${plural(tr.falta, 'treino', 'treinos')}</dd></div>
            <div><dt>Feito</dt><dd>${pct(tr.pct)}</dd></div>
            <div><dt>O ritmo pede até hoje</dt><dd>${antes ? '—' : dec(tr.esperado)}</dd></div>
            <div><dt>Esta semana</dt><dd>${antes || depois ? '—' : int(tr.semana)}</dd></div>
            <div><dt>Este mês</dt><dd>${antes || depois ? '—' : int(tr.mes)}</dd></div>
            <div><dt>Semanas que restam</dt><dd>${depois ? '0' : dec(tr.semanasRestantes)}</dd></div>
            <div><dt>Ritmo que falta</dt><dd>${tr.porSemana == null || tr.falta === 0 ? '—' : dec(tr.porSemana) + ' <small>por semana</small>'}</dd></div>
            <div><dt>Ritmo da meta</dt><dd>${dec(tr.metaPorSemana)} <small>por semana</small></dd></div>
          </dl>
        </section></div>
        <div class="coluna grade">
          <section class="bloco cresce" aria-labelledby="h-mcardio">
            <div class="bloco-topo"><h2 id="h-mcardio">Cardio</h2><span class="mudo">meta: ${int(m.cardio_semana)} min por semana</span></div>
            <p class="figura">${int(ca.semana.feito)} <small>de ${int(ca.semana.meta)} min ${antes || depois ? 'na semana' : 'nesta semana'}</small></p>
            <div class="trilho" role="img" aria-label="${int(ca.semana.feito)} de ${int(ca.semana.meta)} minutos na semana"><i style="width:${Math.min(100, ca.semana.pct * 100)}%"></i></div>
            <dl class="fatos" style="margin-top:12px">
              <div><dt>Falta nesta semana</dt><dd>${int(ca.semana.falta)} <small>min</small></dd></div>
              <div><dt>Por dia até domingo</dt><dd>${ca.semana.falta === 0 ? '—' : int(ca.semana.porDia) + ' <small>min</small>'}</dd></div>
              <div><dt>Este mês</dt><dd>${antes || depois ? '—' : `${int(ca.mes.feito)} <small>de ${int(ca.mes.meta)} min</small>`}</dd></div>
              <div><dt>No ano</dt><dd>${int(ca.ano.feito)} <small>de ${int(ca.ano.meta)} min</small></dd></div>
              <div><dt>Média por semana</dt><dd>${antes ? '—' : `${int(ca.ano.feito / Math.max(1, C.diasPassados(de, ate, h) / 7))} <small>min</small>`}</dd></div>
            </dl>
            <h3 class="rotulo" style="margin:16px 0 0">Últimas 8 semanas</h3>
            ${semanasCardio(h, m.cardio_semana)}
          </section>
        </div>
      </div>
      <section class="bloco" style="margin-top:var(--gap)" aria-labelledby="h-mano">
        <div class="bloco-topo"><h2 id="h-mano">O ano em treinos</h2><span class="mudo">um quadrado por dia</span></div>
        ${anoEmDias(ano, h)}
      </section>
      <section class="bloco" style="margin-top:var(--gap)" aria-labelledby="h-mhab">
        <div class="bloco-topo"><h2 id="h-mhab">Salada, fruta, legumes e água</h2><span class="mudo">metas fixas</span></div>
        <dl class="fatos">
          <div><dt>Salada</dt><dd>todo dia</dd></div>
          <div><dt>Fruta</dt><dd>todo dia</dd></div>
          <div><dt>Legumes</dt><dd>pelo menos 1 vez na semana</dd></div>
          <div><dt>Água</dt><dd>3 L por dia <small>· 1,5 de manhã, 1 à tarde, 0,5 à noite</small></dd></div>
        </dl>
        <p class="nota" style="margin-top:8px">Cumprindo tudo na semana, o Resumo mostra “Semana boa”.</p>
      </section>
      <section class="bloco" style="margin-top:var(--gap)" aria-labelledby="h-mref">
            <div class="bloco-topo"><h2 id="h-mref">Refeições</h2><span class="mudo">meta: ${int(m.refeicoes_dia)} por dia</span></div>
            ${ra.aderencia == null ? `<p class="nota">Nenhuma refeição marcada em ${ano} ainda. A aderência é a parte das refeições marcadas que foi no plano.</p>`
              : `<p class="figura">${pct(ra.aderencia)} <small>no plano</small></p><p class="nota">Das refeições marcadas em ${ano}, quantas foram no plano.</p>`}
            <dl class="fatos fatos-4" style="margin-top:8px">
              <div><dt>No plano</dt><dd>${int(ra.plano)}</dd></div>
              <div><dt>Livres</dt><dd>${int(ra.livre)}</dd></div>
              <div><dt>Sem marcar</dt><dd>${int(ra.naoMarcadas)}</dd></div>
              <div><dt>Extras</dt><dd>${int(ra.extras)} <small>· ${int(ra.kcal)} kcal</small></dd></div>
            </dl>
          </section>`;
  }
  function formMetas(ano) {
    const m = C.metasDoAno(E.metas, ano);
    abrirFolha(`Metas de ${ano}`, `
            <form class="formulario" data-form="metas" data-ano="${ano}" novalidate>
              <p class="nota">Valem para ${ano} inteiro. O ritmo de todas as telas muda junto.</p>
              <label class="campo"><span>Treinos no ano</span><input name="treinos_ano" type="number" inputmode="numeric" min="1" max="366" step="1" value="${m.treinos_ano}" required></label>
              <label class="campo"><span>Cardio na semana (min)</span><input name="cardio_semana" type="number" inputmode="numeric" min="0" max="5000" step="5" value="${m.cardio_semana}" required></label>
              <label class="campo"><span>Refeições por dia</span><input name="refeicoes_dia" type="number" inputmode="numeric" min="1" max="8" step="1" value="${m.refeicoes_dia}" required></label>
              <p class="erro" data-p="erro" hidden></p>
              <div class="linha-botoes"><button type="submit" class="botao primario">Salvar metas</button></div>
            </form>`);
  }
  function semanasCardio(h, meta) {
    const fim = C.inicioSemana(h), vals = [], rot = [];
    for (let k = 7; k >= 0; k--) {
      const ini = C.somaDias(fim, -7 * k);
      vals.push(C.resumo(E.dias, [], ini, C.somaDias(ini, 6), h, 0).cardio);
      rot.push(diaMes(ini));
    }
    const batidas = vals.filter((v) => meta && v >= meta).length;
    return barrinhas(vals, rot, meta, `Cardio por semana nas últimas 8 semanas: ${vals.map((v, i) => `semana de ${rot[i]} ${v} min`).join(', ')}`, 7, `meta ${int(meta)} min`)
      + `<p class="nota" style="margin-top:8px">${meta ? `Meta batida em ${int(batidas)} de 8 semanas.` : 'Sem meta de cardio.'}</p>`;
  }
  // um quadradinho por dia: verde-limão = treino feito
  function anoEmDias(ano, h) {
    const linhas = [];
    for (let mm = 1; mm <= 12; mm++) {
      const ini = `${ano}-${String(mm).padStart(2, '0')}-01`, n = C.diasNoMes(ini);
      let casas = '';
      for (let dd = 1; dd <= 31; dd++) {
        if (dd > n) { casas += '<i class="x"></i>'; continue; }
        const d = `${ano}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`, x = E.dias.get(d);
        casas += `<i class="${x && x.treino ? 't' : d > h ? 'f' : ''}${d === h ? ' h' : ''}"></i>`;
      }
      linhas.push(`<div class="mes"><span>${MES3[mm - 1]}</span>${casas}</div>`);
    }
    const feitos = C.treinos(E.dias, ano, h, 1).feito;
    return `<div class="ano-dias" role="img" aria-label="${plural(feitos, 'dia com treino', 'dias com treino')} em ${ano}">${linhas.join('')}</div>
      <div class="legenda"><span><i class="t"></i>treino feito</span><span><i></i>sem treino</span><span><i class="f"></i>ainda não chegou</span>${C.anoDe(h) === ano ? '<span><i class="h"></i>hoje</span>' : ''}</div>`;
  }
  async function salvarMetas(form) {
    const f = new FormData(form), ano = Number(form.dataset.ano), erro = $('[data-p="erro"]', form);
    const v = { treinos_ano: Math.round(Number(f.get('treinos_ano'))), cardio_semana: Math.round(Number(f.get('cardio_semana'))), refeicoes_dia: Math.round(Number(f.get('refeicoes_dia'))) };
    if (!(v.treinos_ano >= 1 && v.treinos_ano <= 366) || !(v.cardio_semana >= 0 && v.cardio_semana <= 5000) || !(v.refeicoes_dia >= 1 && v.refeicoes_dia <= 8)) {
      erro.textContent = 'Treinos de 1 a 366, cardio de 0 a 5.000 min e refeições de 1 a 8.'; erro.hidden = false; return;
    }
    const b = $('[type=submit]', form); b.disabled = true; b.textContent = 'Salvando…';
    try {
      const r = await N.inserir('m27_metas', Object.assign({ user_id: E.uid, ano, atualizado_em: new Date().toISOString() }, v), { upsert: true, conflito: 'user_id,ano' });
      E.metas = E.metas.filter((m) => Number(m.ano) !== ano).concat([r || Object.assign({ ano }, v)]);
      guardarCache();
      fecharFolha();
      redesenhar();
      aviso(`Metas de ${ano} salvas`);
    } catch (e) { b.disabled = false; b.textContent = 'Salvar metas'; erro.textContent = N.semRede(e) ? 'Sem internet. Tente de novo quando voltar.' : 'Não deu para salvar agora. Tente de novo.'; erro.hidden = false; }
  }

  // ======================================================================
  // RESUMO — como foi a semana, o mês, o ano?
  // ======================================================================
  function periodo() {
    const { modo, ref } = E.resumo;
    const { de, ate } = C.periodo(modo, ref);
    if (modo === 'semana') return { de, ate, rotulo: `${diaMes(de)} a ${diaMes(ate)}`, ultimo: de >= C.inicioSemana(hoje()) };
    if (modo === 'mes') return { de, ate, rotulo: Maiusc(nomeMes(ref.slice(0, 7))), ultimo: de >= C.inicioMes(hoje()) };
    return { de, ate, rotulo: String(C.anoDe(ref)), ultimo: C.anoDe(ref) >= anoPadrao() };
  }
  function mudarPeriodo(passo) {
    const { modo, ref } = E.resumo;
    if (modo === 'semana') E.resumo.ref = C.somaDias(ref, 7 * passo);
    else if (modo === 'mes') { const [a, m] = partes(ref); const d = new Date(a, m - 1 + passo, 1, 12); E.resumo.ref = C.iso(d); }
    else E.resumo.ref = `${C.anoDe(ref) + passo}-07-01`;
    telaResumo();
  }
  function telaResumo() {
    const h = hoje(), P = periodo(), { modo } = E.resumo, m = metasDe(P.ate);
    const ini = inicioDados();
    const r = C.resumo(E.dias, E.extras, P.de, P.ate, h, m.refeicoes_dia, ini);
    const metaCardio = C.metaCardio(modo, m.cardio_semana, P.de, P.ate);
    const subTreinos = modo === 'ano' ? `meta ${int(m.treinos_ano)}` : `em ${plural(r.diasPassados, 'dia', 'dias')}`;
    const antesDoInicio = E.intervalo && P.ate < E.intervalo.de;
    const sec = $('[data-tela="resumo"]');
    sec.innerHTML = `
      <div class="titulo"><h1 id="t-resumo" tabindex="-1">Resumo</h1><p>${esc(achadoResumo(r, P, m))}</p></div>
      <div class="segmentos" role="group" aria-label="Período">${[['semana', 'Semana'], ['mes', 'Mês'], ['ano', 'Ano']].map(([k, t]) => `<button type="button" data-acao="modo-resumo" data-modo="${k}" aria-pressed="${modo === k}">${t}</button>`).join('')}</div>
      <div class="periodo">
        <button type="button" class="botao-icone" data-acao="periodo-ant" aria-label="Período anterior"${E.intervalo && P.de <= E.intervalo.de ? ' disabled' : ''}>${icone('ant')}</button>
        <span>${esc(P.rotulo)}</span>
        <button type="button" class="botao-icone" data-acao="periodo-prox" aria-label="Próximo período"${P.ultimo ? ' disabled' : ''}>${icone('prox')}</button>
      </div>
      <div class="faixa seis">
        <div><span class="rotulo">Treinos</span><span class="figura">${int(r.treinos)}</span><span class="sub">${esc(subTreinos)}</span></div>
        <div><span class="rotulo">Cardio</span><span class="figura">${int(r.cardio)} <small>min</small></span><span class="sub">meta ${int(metaCardio)} min</span></div>
        <div><span class="rotulo">No plano</span><span class="figura">${int(r.plano)}</span><span class="sub">de ${plural(r.marcadas, 'marcada', 'marcadas')}</span></div>
        <div><span class="rotulo">Aderência</span><span class="figura">${pct(r.aderencia)}</span><span class="sub">${r.naoMarcadas ? `${plural(r.naoMarcadas, 'refeição', 'refeições')} sem marcar` : r.marcadas ? 'todas marcadas' : 'nenhuma marcada'}</span></div>
        <div><span class="rotulo">Extras</span><span class="figura">${int(r.extras)}</span><span class="sub">fora da dieta</span></div>
        <div><span class="rotulo">Kcal dos extras</span><span class="figura">${int(r.kcal)} <small>kcal</small></span><span class="sub">${r.extras ? 'somando as estimativas' : 'nenhum extra'}</span></div>
      </div>
      ${antesDoInicio ? '<p class="vazio" style="margin-top:14px">Esse período é anterior ao que foi carregado.</p>' : ''}
      <div class="grade" style="margin-top:var(--gap)">
        <section class="bloco" aria-labelledby="h-rgraf"><div class="bloco-topo"><h2 id="h-rgraf">${modo === 'ano' ? 'Treinos por mês' : 'Cardio por dia'}</h2><span class="mudo">${modo === 'ano' ? 'treinos' : 'minutos'}</span></div>
          <div class="grafico" data-p="grafico"></div></section>
        <section class="bloco" aria-labelledby="h-rtab"><div class="bloco-topo"><h2 id="h-rtab">${modo === 'semana' ? 'Dia a dia' : modo === 'mes' ? 'Semana a semana' : 'Mês a mês'}</h2></div>
          <div class="tabela-rolagem">${tabelaResumo(P, modo, h, ini)}</div></section>
        ${antesDoInicio ? '' : resumoHabitos(P, modo, h, ini, r)}
      </div>`;
    const g = $('[data-p="grafico"]', sec);
    if (modo === 'ano') {
      const a = C.anoDe(P.de), vals = C.porMes(E.dias, a, 'treino');
      g.dataset.rotulo = `Treinos por mês em ${a}: ${vals.map((v, i) => `${MES3[i]} ${v}`).join(', ')}`;
      window.Charts.bars(g, { labels: MES3, values: vals, height: 190, highlight: C.anoDe(h) === a ? partes(h)[1] - 1 : null,
        reference: { value: Math.round((m.treinos_ano / 12) * 10) / 10, label: `meta ${dec(m.treinos_ano / 12)} por mês` }, xAt: [0, 2, 4, 6, 8, 10] });
    } else {
      const vals = C.porDia(E.dias, P.de, P.ate, 'cardio_min');
      const labels = Array.from(C.cadaDia(P.de, P.ate), (d) => (modo === 'semana' ? SEM3[C.diaSemana(d)] : String(partes(d)[2])));
      g.dataset.rotulo = `Minutos de cardio por dia, ${P.rotulo}: total ${int(r.cardio)}`;
      const metaDia = Math.round(m.cardio_semana / 7);
      window.Charts.bars(g, { labels, values: vals, height: 190, highlight: null, format: (v) => `${int(v)} min`, tickFormat: int,
        reference: m.cardio_semana ? { value: metaDia, label: `meta ${int(metaDia)} min por dia` } : undefined, xAt: modo === 'mes' ? [0, 7, 14, 21, 28].filter((i) => i < vals.length) : null });
    }
  }
  // salada, fruta, legumes, água e Cocô bonito no período; na semana, a "semana boa"
  function semanaBoa(sem) {
    if (sem.boa) return `<p class="estado ok forte">${icone('ok')}<span>Semana boa: objetivos cumpridos</span></p>`;
    const falta = [];
    if (sem.faltou.salada) falta.push(`salada em ${plural(sem.faltou.salada, 'dia', 'dias')}`);
    if (sem.faltou.fruta) falta.push(`fruta em ${plural(sem.faltou.fruta, 'dia', 'dias')}`);
    if (sem.faltou.agua) falta.push(`3 L de água em ${plural(sem.faltou.agua, 'dia', 'dias')}`);
    if (sem.faltou.legumes) falta.push('legumes 1 vez');
    if (sem.encerrada) return `<p class="estado">Nesta semana ficou faltando: ${esc(lista(falta))}.</p>`;
    const restam = sem.dias - sem.passados + 1; // contando hoje
    return `<p class="estado">${falta.length ? `Até agora ficou faltando: ${esc(lista(falta))}.` : 'Até agora, tudo em dia.'}${sem.legumesOk ? '' : ' Legumes: ainda falta 1 vez nesta semana.'}${restam > 0 ? ` ${restam === 1 ? 'Hoje fecha a semana.' : `Faltam ${int(restam)} dias, contando hoje, para fechar a semana.`}` : ''}</p>`;
  }
  function resumoHabitos(P, modo, h, ini, r) {
    const cc = C.contarIntestino(E.intestino, P.de, P.ate);
    const cores = C.CORES.filter((c) => cc[c]).map((c) => plural(cc[c], NOME_COR[c].toLowerCase(), NOME_COR[c].toLowerCase() + 's'));
    const coco = E.intestinoCarregado ? `${plural(cc.total, 'registro', 'registros')}${cores.length ? ` <small>· ${esc(lista(cores))}</small>` : ''}` : '<small>aparece com internet</small>';
    if (modo === 'semana') {
      const sem = C.habitosSemana(E.dias, P.de, P.ate, h, ini);
      if (!sem.dias) return '';
      const linhas = Array.from(C.cadaDia(P.de, P.ate)).map((d) => {
        const x = E.dias.get(d) || {}, ag = C.aguaDe(x), fut = d > h || d < ini;
        const sim = (v) => (fut ? '<span class="fraco">—</span>' : v ? '<span class="sim">sim</span>' : '<span class="fraco">não</span>');
        return `<tr><td${d === h ? ' class="hoje-linha"' : ''}>${SEM3[C.diaSemana(d)]} ${partes(d)[2]}</td><td>${sim(x.salada)}</td><td>${sim(x.fruta)}</td><td>${sim(x.legumes)}</td>
          <td class="num">${fut ? '<span class="fraco">—</span>' : `${ag.naMeta ? '<span class="sim">' : ''}${litros(ag.total)} L${ag.naMeta ? '</span>' : ''}`}</td><td class="num">${fut || !E.intestinoCarregado ? '<span class="fraco">—</span>' : int(intestinoDe(d).length)}</td></tr>`;
      }).join('');
      return `<section class="bloco" aria-labelledby="h-rhab"><div class="bloco-topo"><h2 id="h-rhab">Salada, fruta, legumes e água</h2><span class="mudo">${plural(sem.dias, 'dia', 'dias')}</span></div>
        ${semanaBoa(sem)}
        <dl class="fatos" style="margin-top:8px">
          <div><dt>Salada</dt><dd>${int(sem.salada)} <small>de ${plural(sem.dias, 'dia', 'dias')}</small></dd></div>
          <div><dt>Fruta</dt><dd>${int(sem.fruta)} <small>de ${plural(sem.dias, 'dia', 'dias')}</small></dd></div>
          <div><dt>Legumes (1 vez na semana)</dt><dd>${sem.legumesOk ? `cumprido <small>· ${plural(sem.legumes, 'dia', 'dias')}</small>` : sem.encerrada ? 'faltou' : 'ainda falta'}</dd></div>
          <div><dt>Água (3 L no dia)</dt><dd>${int(sem.agua)} <small>de ${plural(sem.dias, 'dia', 'dias')} na meta</small></dd></div>
          <div><dt>Cocô bonito</dt><dd>${coco}</dd></div>
        </dl>
        <div class="tabela-rolagem" style="margin-top:12px"><table class="tabela"><thead><tr><th scope="col">Dia</th><th scope="col">Salada</th><th scope="col">Fruta</th><th scope="col">Legumes</th><th class="num" scope="col">Água</th><th class="num" scope="col">Cocô</th></tr></thead><tbody>${linhas}</tbody></table></div>
      </section>`;
    }
    // mês e ano: as semanas que começam no período
    let semanas = 0, comLeg = 0, boas = 0;
    for (let s0 = C.inicioSemana(P.de); s0 <= P.ate; s0 = C.somaDias(s0, 7)) {
      const s1 = C.somaDias(s0, 6);
      if (s0 < P.de || s1 < ini || s0 > h) continue;
      const sem = C.habitosSemana(E.dias, s0, s1, h, ini);
      if (!sem.dias) continue;
      semanas++; if (sem.legumesOk) comLeg++; if (sem.boa) boas++;
    }
    const dias = C.diasPassados(C.maior(P.de, ini), P.ate, h);
    return `<section class="bloco" aria-labelledby="h-rhab"><div class="bloco-topo"><h2 id="h-rhab">Salada, fruta, legumes e água</h2><span class="mudo">${plural(dias, 'dia', 'dias')} até hoje</span></div>
      <dl class="fatos">
        <div><dt>Dias com salada</dt><dd>${int(r.salada)} <small>de ${int(dias)}</small></dd></div>
        <div><dt>Dias com fruta</dt><dd>${int(r.fruta)} <small>de ${int(dias)}</small></dd></div>
        <div><dt>Semanas com legumes</dt><dd>${int(comLeg)} <small>de ${int(semanas)}</small></dd></div>
        <div><dt>Dias com 3 L de água</dt><dd>${int(r.agua)} <small>de ${int(dias)}</small></dd></div>
        <div><dt>Semanas boas</dt><dd>${int(boas)} <small>de ${int(semanas)}</small></dd></div>
        <div><dt>Cocô bonito</dt><dd>${coco}</dd></div>
      </dl>
      <p class="nota" style="margin-top:8px">Semana boa: salada e fruta todo dia, 3 L de água todo dia e legumes pelo menos 1 vez. Contam as semanas de segunda a domingo que começam ${modo === 'mes' ? 'no mês' : 'no ano'}.</p>
    </section>`;
  }
  function achadoResumo(r, P, m) {
    if (!r.diasComRegistro && !r.extras && !r.comidas) return `Nada marcado em ${P.rotulo.toLowerCase() === P.rotulo ? P.rotulo : P.rotulo.charAt(0).toLowerCase() + P.rotulo.slice(1)}.`;
    const itens = [plural(r.treinos, 'treino', 'treinos'), `${int(r.cardio)} min de cardio`];
    if (r.marcadas) itens.push(`${pct(r.aderencia)} das refeições no plano`);
    return Maiusc(lista(itens)) + '.';
  }
  function tabelaResumo(P, modo, h, ini) {
    const cab = '<thead><tr><th scope="col">' + (modo === 'semana' ? 'Dia' : modo === 'mes' ? 'Semana' : 'Mês') + '</th><th class="num" scope="col">Treinos</th><th class="num" scope="col">Cardio</th><th class="num" scope="col">Plano</th><th class="num" scope="col">Livre</th><th class="num" scope="col">Kcal</th></tr></thead>';
    const linhas = [];
    const linha = (rot, de, ate, atual) => {
      const r = C.resumo(E.dias, E.extras, de, ate, h, 0);
      const fora = de > h || ate < ini; // ainda não chegou, ou é de antes de começar a usar
      const c = (v) => (fora ? '<span class="fraco">—</span>' : int(v));
      linhas.push(`<tr><td${atual ? ' class="hoje-linha"' : ''}>${esc(rot)}</td><td class="num">${c(r.treinos)}</td><td class="num">${c(r.cardio)}</td><td class="num">${c(r.plano)}</td><td class="num">${c(r.livre)}</td><td class="num">${c(r.kcal)}</td></tr>`);
    };
    if (modo === 'semana') for (const d of C.cadaDia(P.de, P.ate)) linha(`${SEM3[C.diaSemana(d)]} ${partes(d)[2]}`, d, d, d === h);
    else if (modo === 'mes') {
      for (let ini = C.inicioSemana(P.de); ini <= P.ate; ini = C.somaDias(ini, 7)) {
        const de = C.maior(ini, P.de), ate = C.menor(C.somaDias(ini, 6), P.ate);
        linha(`${partes(de)[2]} a ${partes(ate)[2]}`, de, ate, h >= de && h <= ate);
      }
    } else {
      const a = C.anoDe(P.de);
      for (let mm = 1; mm <= 12; mm++) { const de = `${a}-${String(mm).padStart(2, '0')}-01`; linha(MES3[mm - 1], de, C.fimMes(de), h.slice(0, 7) === de.slice(0, 7)); }
    }
    return `<table class="tabela">${cab}<tbody>${linhas.join('')}</tbody></table>`;
  }

  // ======================================================================
  // CORPO — como o corpo mudou desde a última avaliação?
  // ======================================================================
  function telaCorpo() {
    const cmp = C.comparaAvaliacoes(E.avaliacoes), u = cmp.ultima, a = cmp.anterior;
    const desde = a ? ` desde ${diaMes(a.data)}` : '';
    const dif = (v, unid) => (v == null ? `<span class="sub">${u && !a ? 'primeira avaliação' : 'sem comparação'}</span>` : `<span class="sub">${sinal(v, dec)} ${unid}${desde}</span>`);
    const val = (v, unid) => (v == null ? '<span class="figura fraco">—</span>' : `<span class="figura">${dec(v)} <small>${unid}</small></span>`);
    const evol = E.fotos.filter((f) => f.tipo === 'evolucao').sort((x, y) => (x.data < y.data ? 1 : x.data > y.data ? -1 : 0));
    const avs = E.avaliacoes.slice().sort((x, y) => (x.data < y.data ? 1 : -1));
    const { comparar, escolhidas } = E.corpo;
    const sec = $('[data-tela="corpo"]');
    sec.innerHTML = `
      <div class="titulo titulo-linha"><div class="titulo"><h1 id="t-corpo" tabindex="-1">Corpo</h1>
        <p>${u ? `Última avaliação: ${esc(dataLonga(u.data))}${a ? `, comparada com ${esc(dataLonga(a.data))}` : ''}.` : 'Nenhuma avaliação ainda. Comece pelo peso de hoje.'}</p></div>
        <button type="button" class="botao primario" data-acao="avaliacao-nova">${icone('mais')}Nova avaliação</button></div>
      <div class="faixa tres">
        <div><span class="rotulo">Peso</span>${val(u && u.peso_kg != null ? Number(u.peso_kg) : null, 'kg')}${dif(cmp.peso, 'kg')}</div>
        <div><span class="rotulo">Gordura</span>${u && u.gordura_pct != null ? `<span class="figura">${dec(Number(u.gordura_pct))}%</span>` : '<span class="figura fraco">—</span>'}${dif(cmp.gordura, cmp.gordura != null && Math.abs(cmp.gordura) === 1 ? 'ponto' : 'pontos')}</div>
        <div><span class="rotulo">Massa magra</span>${val(cmp.magraUltima, 'kg')}${dif(cmp.magra, 'kg')}</div>
      </div>
      <div class="grade" style="margin-top:var(--gap)">
        <section class="bloco" aria-labelledby="h-avaliacoes">
          <div class="bloco-topo"><h2 id="h-avaliacoes">Avaliações</h2><span class="mudo">${plural(avs.length, 'avaliação', 'avaliações')}</span></div>
          ${avs.length ? `<div class="tabela-rolagem"><table class="tabela"><thead><tr><th scope="col">Data</th><th class="num" scope="col">Peso</th><th class="num" scope="col">Gordura</th><th class="num" scope="col">Magra</th><th scope="col"><span class="so-leitor">Editar</span></th></tr></thead><tbody>
            ${avs.map((x) => `<tr><td>${dataNum(x.data)}</td><td class="num">${x.peso_kg != null ? dec(Number(x.peso_kg)) : '<span class="fraco">—</span>'}</td><td class="num">${x.gordura_pct != null ? dec(Number(x.gordura_pct)) + '%' : '<span class="fraco">—</span>'}</td><td class="num">${C.magraDe(x) != null ? dec(C.magraDe(x)) : '<span class="fraco">—</span>'}</td>
              <td class="num"><button type="button" class="botao-texto" style="padding:4px 0" data-acao="avaliacao-editar" data-id="${esc(x.id)}" aria-label="Editar a avaliação de ${dataNum(x.data)}">Editar</button></td></tr>`).join('')}
            </tbody></table></div><p class="nota" style="margin-top:10px">Peso e massa magra em kg.</p>` : '<p class="vazio">Sem avaliações. Peso, % de gordura e massa magra entram aqui, com a data.</p>'}
        </section>
        <section class="bloco" aria-labelledby="h-fotos">
          <div class="bloco-topo"><h2 id="h-fotos">Fotos de evolução</h2>
            <span class="linha-botoes">${evol.length >= 2 ? `<button type="button" class="botao-texto" data-acao="comparar" aria-pressed="${comparar}">${comparar ? 'Cancelar' : 'Comparar'}</button>` : ''}</span></div>
          ${comparar ? `<p class="nota" style="margin-bottom:12px">Escolha duas fotos para ver lado a lado${escolhidas.length ? ` (${escolhidas.length} de 2)` : ''}.</p>` : ''}
          ${evol.length ? `<div class="galeria">${evol.map((f) => `<button type="button" data-acao="${comparar ? 'escolher-comparar' : 'ver-foto'}" data-id="${esc(f.id)}"${comparar ? ` aria-pressed="${escolhidas.includes(f.id)}"` : ''}>
              <span class="quadro">${imgFoto(f, descreverFoto(f))}</span><span class="legenda-foto">${diaMes(f.data)}${f.pose ? ' · ' + esc(f.pose) : ''}</span></button>`).join('')}</div>`
            : '<p class="vazio">Nenhuma foto. Elas ficam guardadas só para você e servem para comparar uma data com outra.</p>'}
          <div style="margin-top:14px"><button type="button" class="botao" data-acao="foto-evolucao">${icone('foto')}Adicionar foto</button></div>
        </section>
      </div>`;
    preencherFotos(sec);
  }
  function formAvaliacao(id) {
    const x = id ? E.avaliacoes.find((a) => a.id === id) : null, h = hoje();
    const v = (k) => (x && x[k] != null ? Number(x[k]) : '');
    abrirFolha(x ? `Avaliação de ${dataNum(x.data)}` : 'Nova avaliação', `
      <form class="formulario" data-form="avaliacao" data-id="${x ? esc(x.id) : ''}" novalidate>
        <label class="campo"><span>Data</span><input name="data" type="date" max="${h}" value="${x ? x.data : h}" required></label>
        <div class="tres">
          <label class="campo"><span>Peso (kg)</span><input name="peso_kg" type="number" inputmode="decimal" min="20" max="400" step="0.1" value="${v('peso_kg')}"></label>
          <label class="campo"><span>Gordura (%)</span><input name="gordura_pct" type="number" inputmode="decimal" min="2" max="70" step="0.1" value="${v('gordura_pct')}"></label>
          <label class="campo"><span>Magra (kg)</span><input name="massa_magra_kg" type="number" inputmode="decimal" min="10" max="300" step="0.1" value="${v('massa_magra_kg')}" data-tocado="${x && x.massa_magra_kg != null ? 1 : 0}"></label>
        </div>
        <p class="nota" data-p="sugestao">Com peso e % de gordura, a massa magra é sugerida (peso × (1 − % de gordura)). Dá para mudar.</p>
        <label class="campo"><span>Nota (opcional)</span><textarea name="nota" maxlength="280">${x && x.nota ? esc(x.nota) : ''}</textarea></label>
        <p class="erro" data-p="erro" hidden></p>
        <div class="linha-botoes espalhar">${x ? `<button type="button" class="botao perigo" data-acao="apagar-avaliacao" data-id="${esc(x.id)}">Apagar avaliação</button>` : '<span></span>'}
          <button type="submit" class="botao primario">Salvar</button></div>
      </form>`);
  }
  async function salvarAvaliacao(form) {
    const f = new FormData(form), erro = $('[data-p="erro"]', form), id = form.dataset.id;
    const v = C.limparAvaliacao({ data: f.get('data'), peso_kg: f.get('peso_kg'), gordura_pct: f.get('gordura_pct'), massa_magra_kg: f.get('massa_magra_kg'), nota: f.get('nota') }, hoje());
    const MSG = { data: 'Escolha uma data até hoje.', vazia: 'Preencha pelo menos uma medida.',
      faixa: 'Confira os números: peso de 20 a 400 kg, gordura de 2 a 70% e massa magra de 10 a 300 kg.', magra: 'A massa magra não pode passar do peso.' };
    if (v.erro) { erro.textContent = MSG[v.erro]; erro.hidden = false; return; }
    const linha = v.avaliacao;
    const b = $('[type=submit]', form); b.disabled = true; b.textContent = 'Salvando…';
    try {
      if (id) { const r = await N.mudar('m27_avaliacoes', id, linha); E.avaliacoes = E.avaliacoes.map((a) => (a.id === id ? r : a)); }
      else E.avaliacoes.push(await N.inserir('m27_avaliacoes', Object.assign({ user_id: E.uid }, linha)));
      guardarCache(); fecharFolha(); telaCorpo(); aviso('Avaliação salva');
    } catch (e) { b.disabled = false; b.textContent = 'Salvar'; erro.textContent = N.semRede(e) ? 'Sem internet. Tente de novo quando voltar.' : 'Não deu para salvar agora. Tente de novo.'; erro.hidden = false; }
  }
  function formFotoEvolucao() {
    const h = hoje();
    abrirFolha('Foto de evolução', `
      <form class="formulario" data-form="foto-evolucao" novalidate>
        <div class="duas">
          <label class="campo"><span>Data</span><input name="data" type="date" max="${h}" value="${h}" required></label>
          <label class="campo"><span>Pose</span><select name="pose"><option value="frente">Frente</option><option value="lado">Lado</option><option value="costas">Costas</option><option value="outra">Outra</option></select></label>
        </div>
        <div class="campo"><span>Foto</span><div class="linha-botoes" style="align-items:center" data-p="foto-evolucao"><button type="button" class="botao pequeno" data-acao="escolher-foto-evolucao">${icone('foto')}Escolher foto</button></div></div>
        <p class="nota">A foto é reduzida neste aparelho antes de subir, sem a localização. Fica numa pasta que só a sua conta abre.</p>
        <p class="erro" data-p="erro" hidden></p>
        <div class="linha-botoes"><button type="submit" class="botao primario">Salvar foto</button></div>
      </form>`);
  }
  async function salvarFotoEvolucao(form) {
    const f = new FormData(form), erro = $('[data-p="erro"]', form);
    const data = String(f.get('data') || '');
    if (!E.fotoEscolhida) { erro.textContent = 'Escolha a foto.'; erro.hidden = false; return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || data > hoje()) { erro.textContent = 'Escolha uma data até hoje.'; erro.hidden = false; return; }
    const b = $('[type=submit]', form); b.disabled = true; b.textContent = 'Enviando…';
    try {
      await guardarFoto(E.fotoEscolhida, { tipo: 'evolucao', data, pose: String(f.get('pose') || 'frente') });
      fecharFolha(); telaCorpo(); aviso('Foto guardada');
    } catch (e) { b.disabled = false; b.textContent = 'Salvar foto'; erro.textContent = N.semRede(e) ? 'Sem internet. Tente de novo quando voltar.' : (e instanceof N.Erro ? 'Não deu para enviar agora. Tente de novo.' : e.message); erro.hidden = false; }
  }
  function compararFotos() {
    const [a, b] = E.corpo.escolhidas.map((id) => E.fotos.find((f) => f.id === id)).sort((x, y) => (x.data < y.data ? -1 : 1));
    const medidas = (f) => {
      const av = E.avaliacoes.filter((x) => x.data <= f.data).sort((x, y) => (x.data < y.data ? 1 : -1))[0];
      return av ? `${av.peso_kg != null ? dec(Number(av.peso_kg)) + ' kg' : ''}${av.gordura_pct != null ? ' · ' + dec(Number(av.gordura_pct)) + '%' : ''} <span class="fraco">(avaliação de ${diaMes(av.data)})</span>` : '<span class="fraco">sem avaliação até essa data</span>';
    };
    const dias = C.entre(a.data, b.data);
    abrirFolha('Lado a lado', `
      <div class="lado-a-lado">${[a, b].map((f) => `<figure>${imgFoto(f, descreverFoto(f))}<figcaption><b>${dataNum(f.data)}${f.pose ? ' · ' + esc(f.pose) : ''}</b>${medidas(f)}</figcaption></figure>`).join('')}</div>
      <p class="mudo">${dias === 0 ? 'As duas fotos são do mesmo dia.' : `${plural(dias, 'dia', 'dias')} entre uma foto e outra.`}</p>`);
    preencherFotos($('#folha-corpo'));
    E.corpo = { comparar: false, escolhidas: [] };
    telaCorpo();
  }

  // ======================================================================
  // HISTÓRICO — o que marquei em cada dia?
  // ======================================================================
  function resumoDia(d) {
    const x = pegaDia(d), ex = foraDe(d), co = extrasDe(d).filter((e) => !C.ehExtra(e)), p = C.contar(x.refeicoes, 'p'), l = C.contar(x.refeicoes, 'l');
    const it = [x.treino ? 'treino feito' : 'sem treino'];
    if (x.cardio_min) it.push(`${int(x.cardio_min)} min de cardio`);
    if (p || l) it.push(`${int(p)} no plano, ${plural(l, 'livre', 'livres')}`);
    if (co.length) it.push(`${int(co.reduce((a, e) => a + (Number(e.kcal) || 0), 0))} kcal nas refeições`);
    if (ex.length) it.push(`${int(ex.reduce((a, e) => a + (Number(e.kcal) || 0), 0))} kcal de extras`);
    const hab = [x.salada ? 'salada' : null, x.fruta ? 'fruta' : null, x.legumes ? 'legumes' : null].filter(Boolean);
    if (hab.length) it.push(lista(hab));
    const ag = C.aguaDe(x);
    if (ag.total) it.push(`${litros(ag.total)} L de água${ag.naMeta ? ' (meta)' : ''}`);
    const cc = intestinoDe(d).length;
    if (cc) it.push(`Cocô bonito: ${int(cc)}`);
    if ((x.nota || '').trim()) it.push('nota');
    return it.join(' · ');
  }
  function telaHistorico() {
    const mes = E.hist.mes, de = mes + '-01', ate = C.fimMes(de), h = hoje();
    const comDado = new Set();
    for (const d of E.dias.keys()) if (d >= de && d <= ate) comDado.add(d);
    E.extras.forEach((e) => { if (e.data >= de && e.data <= ate) comDado.add(e.data); });
    E.intestino.forEach((x) => { if (x.data >= de && x.data <= ate) comDado.add(x.data); });
    const dias = Array.from(comDado).sort().reverse();
    const primeiro = E.intervalo ? E.intervalo.de.slice(0, 7) : mes;
    const sec = $('[data-tela="historico"]');
    sec.innerHTML = `
      <div class="titulo"><h1 id="t-historico" tabindex="-1">Histórico</h1><p>${dias.length ? `${plural(dias.length, 'dia marcado', 'dias marcados')} em ${esc(nomeMes(mes))}.` : `Nenhum dia marcado em ${esc(nomeMes(mes))}.`}</p></div>
      <div class="periodo">
        <button type="button" class="botao-icone" data-acao="mes-ant" aria-label="Mês anterior"${mes <= primeiro ? ' disabled' : ''}>${icone('ant')}</button>
        <span>${esc(Maiusc(nomeMes(mes)))}</span>
        <button type="button" class="botao-icone" data-acao="mes-prox" aria-label="Próximo mês"${mes >= h.slice(0, 7) ? ' disabled' : ''}>${icone('prox')}</button>
      </div>
      <div class="grade">
        <section class="bloco" aria-label="Dias de ${esc(nomeMes(mes))}">
          ${dias.length ? `<div class="lista-dias">${dias.map((d) => `<button type="button" class="dia-linha" data-acao="editar-dia" data-d="${d}"><b>${esc(Maiusc(dataCurta(d)))}</b>${icone('prox')}<span class="mudo">${esc(resumoDia(d))}</span></button>`).join('')}</div>`
            : '<p class="vazio">Os dias que você marcar aparecem aqui, do mais novo para o mais antigo.</p>'}
        </section>
        <section class="bloco" aria-labelledby="h-outro">
          <div class="bloco-topo"><h2 id="h-outro">Marcar ou corrigir outro dia</h2></div>
          <p class="nota">Esqueceu de marcar? Escolha a data e preencha treino, cardio, refeições, salada, fruta, legumes, água, extras e o Cocô bonito daquele dia.</p>
          <form class="outro-dia" data-form="outro-dia"><label class="campo" style="flex:1;min-width:160px"><span>Data</span><input name="data" type="date" max="${h}" min="${E.intervalo ? E.intervalo.de : ''}" value="${h}" required></label>
            <button type="submit" class="botao">Abrir o dia</button></form>
        </section>
      </div>`;
  }
  // editor de um dia inteiro (salva tudo de uma vez)
  function editarDia(d) {
    const x = pegaDia(d), n = metasDe(d).refeicoes_dia, refs = C.refeicoesDe(x.refeicoes, n), ex = foraDe(d);
    const ag = C.aguaDe(x), co = extrasDe(d).filter((e) => !C.ehExtra(e)), regs = intestinoDe(d);
    const total = Math.max(n, refs.replace(/-+$/, '').length);
    let linhas = '';
    for (let i = 0; i < total; i++) {
      const nome = Maiusc(nomeRefeicao(i, n));
      linhas += `<li class="refeicao sem-foto"><span class="refeicao-nome">${esc(nome)}</span>
        <div class="escolha" role="group" aria-label="${esc(nome)}">
          <button type="button" data-acao="rascunho-refeicao" data-i="${i}" data-v="p" aria-pressed="${refs[i] === 'p'}">No plano</button>
          <button type="button" data-acao="rascunho-refeicao" data-i="${i}" data-v="l" aria-pressed="${refs[i] === 'l'}">Livre</button></div>
        ${comidasDe(d, i + 1).length ? `<div class="comidas extras">${comidasDe(d, i + 1).map((e) => linhaExtra(e)).join('')}</div>` : ''}</li>`;
    }
    abrirFolha(Maiusc(dataLonga(d, true)), `
      <form class="formulario" data-form="dia" data-d="${d}" data-ref="${esc(x.refeicoes)}" novalidate>
        <label class="marcar"><input type="checkbox" name="treino"${x.treino ? ' checked' : ''}> Treino feito</label>
        <label class="campo"><span>Cardio no dia (min)</span><input name="cardio_min" type="number" inputmode="numeric" min="0" max="1440" step="1" value="${x.cardio_min}"></label>
        <div class="campo"><span>Refeições</span><ul class="refeicoes">${linhas}</ul>
          <div><button type="button" class="botao pequeno" data-acao="extra-novo" data-d="${d}" data-comida="1">${icone('mais')}Registrar comida</button></div></div>
        <fieldset class="campo"><legend>Salada, fruta e legumes</legend>
          <label class="marcar"><input type="checkbox" name="salada"${x.salada ? ' checked' : ''}> Salada</label>
          <label class="marcar"><input type="checkbox" name="fruta"${x.fruta ? ' checked' : ''}> Fruta</label>
          <label class="marcar"><input type="checkbox" name="legumes"${x.legumes ? ' checked' : ''}> Legumes</label></fieldset>
        <fieldset class="campo"><legend>Água no dia (ml, ou litros: 1,5)</legend>
          <div class="tres">${C.PERIODOS.map((k) => `<label class="campo"><span>${Maiusc(C.NOME_PERIODO[k])}</span><input name="agua_${k}" inputmode="decimal" autocomplete="off" value="${ag[k]}"></label>`).join('')}</div>
          <small>Meta: 1,5 L de manhã, 1 L à tarde e 0,5 L à noite (3 L no dia).</small></fieldset>
        <label class="campo"><span>Nota (opcional)</span><textarea name="nota" maxlength="280">${esc(x.nota || '')}</textarea></label>
        <div class="campo"><span>Extras</span>${ex.length ? `<div class="extras">${ex.map((e) => linhaExtra(e)).join('')}</div>` : '<p class="mudo">Nenhum extra neste dia.</p>'}
          <div><button type="button" class="botao pequeno" data-acao="extra-novo" data-d="${d}">${icone('mais')}Adicionar extra</button></div></div>
        <div class="campo"><span>Cocô bonito</span>${E.intestinoCarregado ? (regs.length ? `<div class="extras">${regs.map((r) => `<button type="button" class="extra" data-acao="coco-editar" data-id="${esc(r.id)}"><span><i class="cor ${esc(r.cor)}" aria-hidden="true"></i> ${esc(corTexto(r.cor))}</span><span class="num">${esc(r.hora)}</span></button>`).join('')}</div>` : '<p class="mudo">Nenhum registro neste dia.</p>')
          + `<div><button type="button" class="botao pequeno" data-acao="coco-novo" data-d="${d}">${icone('mais')}Registrar</button></div>` : '<p class="mudo">Aparece quando a internet voltar.</p>'}</div>
        <p class="erro" data-p="erro" hidden></p>
        <div class="linha-botoes espalhar"><button type="button" class="botao perigo" data-acao="apagar-dia" data-d="${d}">Apagar este dia</button>
          <button type="submit" class="botao primario">Salvar dia</button></div>
      </form>`);
    preencherFotos($('#folha-corpo'));
  }
  function salvarDia(form) {
    const f = new FormData(form), d = form.dataset.d, erro = $('[data-p="erro"]', form);
    const min = String(f.get('cardio_min') || '').trim() === '' ? 0 : Math.round(Number(f.get('cardio_min')));
    if (!(min >= 0 && min <= 1440)) { erro.textContent = 'Cardio de 0 a 1.440 minutos.'; erro.hidden = false; return; }
    const agua = {};
    for (const k of C.PERIODOS) {
      const t = String(f.get('agua_' + k) || '').trim(), ml = t === '' ? 0 : C.lerMl(t);
      if (ml == null) { erro.textContent = `Água ${EM_PERIODO[k]}: de 0 a 10.000 ml (ou em litros, como 1,5).`; erro.hidden = false; return; }
      agua[`agua_${k}_ml`] = ml;
    }
    const antes = pegaDia(d);
    const x = Object.assign({ treino: !!f.get('treino'), cardio_min: min, refeicoes: form.dataset.ref.replace(/-+$/, ''), nota: String(f.get('nota') || '').trim(),
      salada: !!f.get('salada'), fruta: !!f.get('fruta'), legumes: !!f.get('legumes') }, agua);
    poeDia(d, x); fila(d, x); fecharFolha(); redesenhar();
    aviso(`${Maiusc(dataCurta(d))} salvo`, () => { poeDia(d, antes); fila(d, antes); redesenhar(); aviso('Desfeito'); });
  }
  async function apagarDia(d) {
    const x = pegaDia(d), ex = extrasDe(d), fora = ex.filter(C.ehExtra), co = ex.length - fora.length, regs = intestinoDe(d), ag = C.aguaDe(x);
    const fotos = E.fotos.filter((f) => f.tipo === 'refeicao' && (f.data === d || ex.some((e) => e.id === f.extra_id)));
    const hab = [x.salada ? 'a salada' : null, x.fruta ? 'a fruta' : null, x.legumes ? 'os legumes' : null].filter(Boolean);
    const itens = [x.treino ? 'o treino' : null, x.cardio_min ? `${int(x.cardio_min)} min de cardio` : null,
      /[pl]/.test(x.refeicoes) ? 'as refeições marcadas' : null, (x.nota || '').trim() ? 'a nota' : null,
      co ? plural(co, 'comida registrada', 'comidas registradas') : null, fora.length ? plural(fora.length, 'extra', 'extras') : null,
      hab.length ? lista(hab) : null, ag.total ? `${litros(ag.total)} L de água` : null,
      regs.length ? plural(regs.length, 'registro do Cocô bonito', 'registros do Cocô bonito') : null,
      fotos.length ? plural(fotos.length, 'foto', 'fotos') : null].filter(Boolean);
    const ok = await confirmar({ titulo: `Apagar ${dataNum(d)}?`, texto: itens.length ? `Somem ${lista(itens)} desse dia. Não dá para desfazer.` : 'O dia já está vazio.', botao: 'Apagar o dia' });
    if (!ok) return;
    try {
      await apagarFotos(fotos);
      if (ex.length) { await N.apagar('m27_extras', 'data=eq.' + d); E.extras = E.extras.filter((e) => e.data !== d); }
      if (regs.length) { await N.apagar('m27_intestino', 'data=eq.' + d); E.intestino = E.intestino.filter((r) => r.data !== d); }
      poeDia(d, vazioDia()); fila(d, vazioDia());
      fecharFolha(); redesenhar(); aviso(`${dataNum(d)} apagado`);
    } catch (e) { falhou(e, 'apagar'); }
  }

  // ======================================================================
  // AJUSTES — conta, dados, IA, saúde
  // ======================================================================
  function telaAjustes() {
    const n = { dias: E.dias.size, extras: E.extras.filter(C.ehExtra).length, comidas: E.extras.filter((e) => !C.ehExtra(e)).length, avaliacoes: E.avaliacoes.length, fotos: E.fotos.length, coco: E.intestino.length };
    const sec = $('[data-tela="ajustes"]');
    sec.innerHTML = `
      <div class="titulo"><h1 id="t-ajustes" tabindex="-1">Ajustes</h1><p>Sua conta, seus dados e os avisos de saúde.</p></div>
      <div class="bloco">
        <section class="secao" aria-labelledby="h-conta"><div class="secao-rotulo"><h2 id="h-conta">Conta</h2><p>${N.demo ? 'Demonstração: sem conta, os dados ficam só neste aparelho.' : 'Você entrou com o Google.'}</p></div>
          <div class="painel-dentro"><dl class="fatos"><div><dt>Nome</dt><dd>${esc(E.nome || '—')}</dd></div><div><dt>E-mail</dt><dd>${esc(E.email || '—')}</dd></div></dl>
            <div class="linha-botoes" style="margin-top:12px"><button type="button" class="botao" data-acao="sair">${N.demo ? 'Sair da demonstração' : 'Sair desta conta'}</button></div>
            <p class="nota" style="margin-top:10px">${N.demo ? 'Ao sair, os dados de exemplo e o que você marcou na demonstração são apagados deste aparelho.' : 'Ao sair, o que estava guardado neste aparelho é apagado dele. Na sua conta continua tudo.'}</p></div></section>
        <section class="secao" aria-labelledby="h-dados"><div class="secao-rotulo"><h2 id="h-dados">Seus dados</h2><p>Os registros e as fotos ficam na sua conta. Só você vê.</p></div>
          <div class="painel-dentro"><dl class="fatos">
              <div><dt>Dias marcados</dt><dd>${int(n.dias)}</dd></div><div><dt>Comidas nas refeições</dt><dd>${int(n.comidas)}</dd></div><div><dt>Extras</dt><dd>${int(n.extras)}</dd></div>
              <div><dt>Avaliações</dt><dd>${int(n.avaliacoes)}</dd></div><div><dt>Fotos</dt><dd>${int(n.fotos)}</dd></div>
              <div><dt>Registros do Cocô bonito</dt><dd>${E.intestinoCarregado ? int(n.coco) : '—'}</dd></div></dl>
            <div class="linha-botoes" style="margin-top:12px"><button type="button" class="botao" data-acao="baixar">Baixar meus dados</button></div>
            <p class="nota" style="margin-top:10px">Um arquivo com tudo o que você marcou (as fotos vão como lista).</p></div></section>
        <section class="secao" aria-labelledby="h-ia"><div class="secao-rotulo"><h2 id="h-ia">Estimativa por foto <span class="pilula">${iaLigada() ? 'ligada' : 'desligada'}</span></h2><p>Opcional. Fica desligada até você ligar.</p></div>
          <div class="painel-dentro"><p class="nota">Ligada, aparece o botão “Estimar pela foto” ao registrar uma comida ou um extra. Antes de enviar, você vê a foto e o texto que vão. A resposta é uma estimativa de calorias, com proteína, carboidrato e gordura aproximados. Ela entra no formulário marcada como estimativa, para você conferir e mudar.</p>
            <p class="nota">A foto e o texto passam pelo servidor do Meu 2027 e vão para o Gemini, do Google, que faz a estimativa. ${esc(AVISO_GRATIS)} A estimativa não guarda a foto na sua conta: ela só fica guardada se você salvar a comida com ela. Fotos do corpo nunca vão. Até ${LIMITE_IA} estimativas por dia; se a cota gratuita acabar ou der erro, as calorias são preenchidas à mão.</p>
            ${N.demo ? '' : `<p class="nota" data-p="ia-servidor">${esc(IA.conferidaEm ? TEXTO_IA_SERVIDOR[String(IA.pronta)] : 'No servidor: conferindo…')}</p>`}
            <div class="linha-botoes" style="margin-top:12px"><button type="button" class="botao${iaLigada() ? '' : ' primario'}" data-acao="${iaLigada() ? 'ia-desligar' : 'ia-ligar'}">${iaLigada() ? 'Desligar a estimativa' : 'Ligar a estimativa por foto'}</button></div></div></section>
        <section class="secao" aria-labelledby="h-coco-aj"><div class="secao-rotulo"><h2 id="h-coco-aj">Cocô bonito</h2><p>Os registros ficam só na sua conta: nada fica guardado neste aparelho.</p></div>
          <div class="painel-dentro"><p class="nota">${C.CORES.map((c) => `<span class="cor-linha"><i class="cor ${c}" aria-hidden="true"></i> ${esc(corTexto(c))}</span>`).join(' ')}</p>
            <div class="linha-botoes" style="margin-top:12px"><button type="button" class="botao" data-acao="coco-legenda">Legenda das cores</button></div></div></section>
        <section class="secao" aria-labelledby="h-saude"><div class="secao-rotulo"><h2 id="h-saude">Saúde</h2><p>Leia antes de seguir as metas.</p></div>
          <div class="painel-dentro"><p class="nota">O Meu 2027 organiza os seus registros. Ele não substitui médico, nutricionista nem profissional de educação física, e não promete resultado.</p>
            <p class="nota">Com dor, lesão ou alguma condição de saúde, procure um profissional antes de seguir as metas.</p></div></section>
        <section class="secao" aria-labelledby="h-app"><div class="secao-rotulo"><h2 id="h-app">App no aparelho</h2><p>Instale o Meu 2027 para abrir pelo ícone, em tela cheia.</p></div>
          <div class="painel-dentro instalar" data-instalar="ajustes"></div></section>
        <section class="secao" aria-labelledby="h-privacidade"><div class="secao-rotulo"><h2 id="h-privacidade">Privacidade</h2><p>Onde e como os dados ficam guardados.</p></div>
          <div class="painel-dentro"><a class="botao" href="/meu2027/privacidade.html">Ler a política de privacidade</a></div></section>
        <section class="secao" aria-labelledby="h-apagar"><div class="secao-rotulo"><h2 id="h-apagar">Apagar tudo</h2><p>Apaga dias, comidas, extras, água, Cocô bonito, metas, avaliações e fotos do Meu 2027.</p></div>
          <div class="painel-dentro"><p class="nota">Não dá para desfazer. Sua conta Google continua existindo, e outros sites em que você entra com ela não mudam.</p>
            <div class="linha-botoes" style="margin-top:12px"><button type="button" class="botao perigo" data-acao="apagar-tudo">Apagar tudo do Meu 2027</button></div></div></section>
      </div>`;
    if (!N.demo) conferirIa();
    if (window.M27App) window.M27App.preencher();
  }
  function baixar() {
    const dados = Object.assign({ app: 'Meu 2027', gerado_em: new Date().toISOString(), conta: E.email }, empacotar());
    dados.dias = Array.from(E.dias, ([data, x]) => Object.assign({ data }, x)).sort((a, b) => (a.data < b.data ? -1 : 1));
    dados.fotos = E.fotos.map((f) => ({ data: f.data, tipo: f.tipo, pose: f.pose, refeicao: f.refeicao, arquivo: f.caminho.split('/').pop() }));
    dados.perfil = E.perfil; // com a legenda das cores (o arquivo é para você; a cópia do aparelho fica sem ela)
    if (E.intestinoCarregado) dados.coco_bonito = E.intestino.map((r) => ({ data: r.data, hora: r.hora, cor: r.cor }));
    const url = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = `meu2027-dados-${hoje()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  async function apagarTudo() {
    const ok = await confirmar({ titulo: 'Apagar tudo do Meu 2027?', botao: 'Apagar tudo',
      texto: `Somem ${plural(E.dias.size, 'dia marcado', 'dias marcados')} (com salada, fruta, legumes e água), ${plural(E.extras.length, 'comida ou extra', 'comidas e extras')}, ${plural(E.avaliacoes.length, 'avaliação', 'avaliações')}, ${plural(E.fotos.length, 'foto', 'fotos')}, os registros do Cocô bonito e as suas metas. Não dá para desfazer.` });
    if (!ok) return;
    clearTimeout(tEnvio);
    salvar('', 'Apagando…');
    try {
      const caminhos = new Set(E.fotos.map((f) => f.caminho));
      for (const pasta of ['evolucao', 'refeicao']) (await N.listarPasta(`${E.uid}/${pasta}`)).forEach((c) => caminhos.add(c));
      if (caminhos.size) await N.apagarFotos(Array.from(caminhos));
      await N.rpc('m27_apagar_tudo', {});
      E.pend.clear();
      clearTimeout(tCache); tCache = 0;
      localStorage.removeItem(kPend()); localStorage.removeItem(kCache());
      aplicar({});
      E.intestinoCarregado = true; // apagado na conta: sabemos que está vazio
      salvar('', '');
      aviso('Seus dados do Meu 2027 foram apagados.');
      mostrar('avisos');
    } catch (e) { salvar('erro', ''); falhou(e, 'apagar tudo'); }
  }

  // ======================================================================
  // rotas, telas e cliques
  // ======================================================================
  const TELAS = { hoje: telaHoje, metas: telaMetas, resumo: telaResumo, corpo: telaCorpo, historico: telaHistorico, ajustes: telaAjustes };
  const NOMES = { hoje: 'Hoje', metas: 'Metas', resumo: 'Resumo', corpo: 'Corpo', historico: 'Histórico', ajustes: 'Ajustes' };
  let telaAtual = null;
  function rota(focar) {
    if ($('#painel').hidden) return;
    const t = (location.hash || '#hoje').slice(1);
    const tela = TELAS[t] ? t : 'hoje';
    telaAtual = tela;
    $$('[data-tela]').forEach((s) => { s.hidden = s.dataset.tela !== tela; if (s.hidden) s.innerHTML = ''; });
    $$('[data-ir]').forEach((a) => { if (a.dataset.ir === tela) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    TELAS[tela]();
    document.title = `${NOMES[tela]} · Meu 2027`;
    if (focar) { const h1 = $(`[data-tela="${tela}"] h1`); if (h1) h1.focus({ preventScroll: true }); scrollTo(0, 0); }
  }
  // depois de mudar dados: redesenha o que está na tela (em Hoje, só os blocos)
  function redesenhar() {
    if (telaAtual === 'hoje' && $('[data-tela="hoje"] [data-p="treino"]')) hojePartes();
    else if (telaAtual) TELAS[telaAtual]();
  }

  function mostrar(qual) {
    if (qual !== 'painel') { $$('[data-tela]').forEach((s) => { s.innerHTML = ''; }); telaAtual = null; } // fora do painel não fica dado nenhum na página
    $('#carregando').hidden = qual !== 'carregando';
    $('#entrada').hidden = qual !== 'entrada';
    $('#avisos').hidden = qual !== 'avisos';
    $('#painel').hidden = qual !== 'painel';
    if (qual === 'painel') {
      $('#faixa-demo').hidden = !N.demo;
      const ini = (E.nome || E.email || '?').trim().charAt(0).toUpperCase();
      $$('[data-avatar]').forEach((el) => { el.textContent = ini; });
      $$('[data-nome]').forEach((el) => { el.textContent = E.nome || 'Você'; });
      $$('[data-email]').forEach((el) => { el.textContent = E.email; });
      rota();
    }
    if (qual === 'entrada') {
      document.title = 'Meu 2027 — Treino, Cardio e Dieta';
      $('#demo-entrada').hidden = !(window.M27Demo && window.M27Demo.pode);
      desenharLogin();
    }
    if (qual === 'avisos') document.title = 'Antes de começar · Meu 2027';
  }
  function desenharLogin() {
    const alvo = $('#botao-google'), erro = $('#erro-entrada');
    erro.hidden = true;
    N.botaoGoogle(alvo, () => abrirPainel(), (e) => { erro.textContent = e.message; erro.hidden = false; })
      .catch((e) => {
        alvo.innerHTML = '<button type="button" class="botao" data-acao="tentar-login">Tentar de novo</button>';
        erro.textContent = e.message; erro.hidden = false;
      });
  }

  async function abrirPainel() {
    const s = N.sessao;
    if (!s) { mostrar('entrada'); return; }
    E.uid = s.user.id; E.nome = s.user.nome; E.email = s.user.email;
    E.carregou = false;
    const temCache = lerCache();
    if (temCache && E.perfil && E.perfil.aceitou_em) mostrar('painel'); else mostrar('carregando');
    try {
      await carregar();
      salvar('', E.pend.size ? 'Salvando…' : '');
    } catch (e) {
      if (e && e.status === 401) return; // a nuvem já avisou que saiu
      if (!temCache) {
        $('#carregando').innerHTML = `<p>${N.semRede(e) ? 'Sem internet para abrir seus dados agora.' : 'Não deu para abrir seus dados agora.'}</p>
          <div class="linha-botoes"><button type="button" class="botao" data-acao="tentar-carregar">Tentar de novo</button><button type="button" class="botao-texto" data-acao="sair">Sair</button></div>`;
        return;
      }
      salvar('erro', 'Sem internet: mostrando o que está neste aparelho');
    }
    if (!E.perfil || !E.perfil.aceitou_em) { mostrar('avisos'); return; }
    if (!$('#painel').hidden) redesenhar(); else mostrar('painel');
    if (E.pend.size) agendar(0);
  }
  async function aceitar(botao) {
    botao.disabled = true;
    try {
      E.perfil = await N.inserir('m27_perfil', { user_id: E.uid, aceitou_em: new Date().toISOString(), atualizado_em: new Date().toISOString() }, { upsert: true, conflito: 'user_id' });
      guardarCache();
      location.hash = '#hoje';
      mostrar('painel');
    } catch (e) {
      botao.disabled = false;
      const er = $('#erro-avisos'); er.textContent = N.semRede(e) ? 'Sem internet. Tente de novo quando voltar.' : 'Não deu para continuar agora. Tente de novo.'; er.hidden = false;
    }
  }

  document.addEventListener('click', async (ev) => {
    const alvo = ev.target.closest('[data-acao], [data-ir]');
    if (!alvo) return;
    if (alvo.dataset.ir && !alvo.dataset.acao) { if (location.hash === '#' + alvo.dataset.ir) { ev.preventDefault(); rota(true); } else E.focarProxima = true; return; }
    const a = alvo.dataset.acao, d = E.dia;
    switch (a) {
      case 'treino': {
        const feito = !pegaDia(d).treino;
        mudarDia(d, (x) => { x.treino = feito; }, feito ? 'Treino marcado' : 'Treino desmarcado');
        break;
      }
      case 'somar': {
        const v = Number(alvo.dataset.min);
        if (pegaDia(d).cardio_min + v > 1440) { aviso('Um dia tem no máximo 1.440 minutos.'); break; }
        mudarDia(d, (x) => { x.cardio_min = (x.cardio_min || 0) + v; }, `+${v} min de cardio`);
        break;
      }
      case 'corrigir': { const f = $('[data-form="cardio"]'); f.hidden = !f.hidden; if (!f.hidden) { const i = $('input', f); i.focus(); i.select(); } break; }
      case 'refeicao': {
        const i = Number(alvo.dataset.i), v = alvo.dataset.v, n = metasDe(d).refeicoes_dia;
        const atual = C.refeicoesDe(pegaDia(d).refeicoes, n)[i];
        const novo = atual === v ? null : v;
        const nome = Maiusc(nomeRefeicao(i, n));
        mudarDia(d, (x) => { x.refeicoes = C.marcarRefeicao(x.refeicoes, i, novo, n); }, novo === 'p' ? `${nome}: no plano` : novo === 'l' ? `${nome}: livre` : `${nome}: sem marcar`);
        break;
      }
      case 'rascunho-refeicao': {
        const form = alvo.closest('form'), i = Number(alvo.dataset.i), v = alvo.dataset.v, n = metasDe(form.dataset.d).refeicoes_dia;
        const atual = C.refeicoesDe(form.dataset.ref, n)[i];
        form.dataset.ref = C.marcarRefeicao(form.dataset.ref, i, atual === v ? null : v, n);
        $$(`[data-acao="rascunho-refeicao"][data-i="${i}"]`, form).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v && atual !== v)));
        break;
      }
      case 'dia-ant': if (!E.intervalo || d > E.intervalo.de) { E.dia = C.somaDias(d, -1); hojePartes(); } break;
      case 'dia-prox': if (d < hoje()) { E.dia = C.somaDias(d, 1); hojePartes(); } break;
      case 'dia-hoje': E.dia = hoje(); hojePartes(); break;
      case 'ir-dia': if (alvo.dataset.d <= hoje()) { E.dia = alvo.dataset.d; hojePartes(); } break;
      case 'desfazer': { const f = E.desfazer; E.desfazer = null; $('#aviso-rapido').hidden = true; if (f) f(); break; }
      case 'comida-camera': case 'comida-galeria': {
        const arq = await escolherFoto(a === 'comida-camera');
        if (!arq) break;
        const t = new Date(), n = metasDe(d).refeicoes_dia;
        formExtra(null, d, { arquivo: arq, refeicao: C.refeicaoDaHora(t.getHours() * 60 + t.getMinutes(), n) });
        break;
      }
      case 'comida-sem-foto': {
        const t = new Date();
        formExtra(null, d, { comida: true, refeicao: C.refeicaoDaHora(t.getHours() * 60 + t.getMinutes(), metasDe(d).refeicoes_dia) });
        break;
      }
      case 'habito': {
        const k = alvo.dataset.h, nome = { salada: 'Salada', fruta: 'Fruta', legumes: 'Legumes' }[k];
        if (!nome) break;
        const v = !pegaDia(d)[k];
        mudarDia(d, (x) => { x[k] = v; }, v ? `${nome}: marcado` : `${nome}: desmarcado`);
        break;
      }
      case 'agua-periodo': E.aguaPeriodo = alvo.dataset.per; hojeAgua(d, hoje()); break;
      case 'agua-somar': somarAgua(Number(alvo.dataset.ml)); break;
      case 'agua-outro': case 'agua-corrigir': {
        const f = $(`[data-form="${a}"]`);
        if (!f) break;
        f.hidden = !f.hidden;
        if (!f.hidden) { const i = $('input', f); i.focus(); if (i.select) i.select(); }
        break;
      }
      case 'coco': registrarCoco(alvo.dataset.cor, alvo); break;
      case 'coco-editar': formCoco(alvo.dataset.id); break;
      case 'coco-novo': formCoco(null, alvo.dataset.d || d); break;
      case 'coco-legenda': formLegenda(); break;
      case 'apagar-coco': apagarCoco(alvo.dataset.id); break;
      case 'foto-refeicao': {
        const i = Number(alvo.dataset.i), arq = await escolherFoto();
        if (!arq) break;
        aviso('Enviando a foto…');
        try { await guardarFoto(arq, { tipo: 'refeicao', data: d, refeicao: i + 1 }); redesenhar(); aviso('Foto guardada'); } catch (e) { falhou(e, 'enviar a foto'); }
        break;
      }
      case 'ver-foto': verFoto(alvo.dataset.id); break;
      case 'apagar-foto': {
        const f = E.fotos.find((x) => x.id === alvo.dataset.id);
        if (!f) break;
        const ok = await confirmar({ titulo: 'Apagar esta foto?', texto: `${descreverFoto(f)}. Ela sai da sua conta e não dá para desfazer.`, botao: 'Apagar foto' });
        if (!ok) break;
        try { await apagarFotos([f]); fecharFolha(); redesenhar(); aviso('Foto apagada'); } catch (e) { falhou(e, 'apagar'); }
        break;
      }
      case 'extra-novo': formExtra(null, alvo.dataset.d || d, alvo.dataset.comida ? { comida: true, refeicao: 1 } : {}); break;
      case 'extra-editar': formExtra(alvo.dataset.id); break;
      case 'repetir-extra': {
        const form = alvo.closest('form');
        form.descricao.value = alvo.dataset.d; form.kcal.value = alvo.dataset.k; form.estimativa.checked = alvo.dataset.e === '1';
        break;
      }
      case 'escolher-foto-extra': case 'escolher-foto-evolucao': {
        const arq = await escolherFoto();
        if (!arq) break;
        E.fotoEscolhida = arq;
        E.iaFoto = null;
        mostrarFotoEscolhida($(a === 'escolher-foto-extra' ? '[data-p="foto-extra"]' : '[data-p="foto-evolucao"]'), arq, a);
        const guardar = $('#folha-corpo [data-p="guardar-foto"]');
        if (guardar && a === 'escolher-foto-extra') guardar.hidden = false;
        const ia = $('#folha-corpo [data-p="ia"]');
        if (ia && a === 'escolher-foto-extra' && iaLigada()) ia.innerHTML = blocoIa(); // foto nova: a prévia da IA começa de novo
        break;
      }
      case 'ir-ajustes': fecharFolha(); break;
      case 'ia-ligar': mudarIa(true); break;
      case 'ia-desligar': mudarIa(false); break;
      case 'ia-previa': {
        const form = alvo.closest('form'), caixa = form && $('[data-p="ia"]', form);
        if (!caixa) break;
        if (!E.fotoEscolhida) {
          const arq = await escolherFoto();
          if (!arq || !form.isConnected) break;
          E.fotoEscolhida = arq;
          mostrarFotoEscolhida($('[data-p="foto-extra"]', form), arq, 'escolher-foto-extra');
        }
        try { E.iaFoto = await reduzir(E.fotoEscolhida, 768); } catch (e) { caixaIa(caixa, erroIa({ dados: { erro: 'foto_invalida' } })); break; }
        if (form.isConnected) caixaIa(caixa, previaIa(form));
        break;
      }
      case 'ia-cancelar': { const caixa = $('#folha-corpo [data-p="ia"]'); E.iaFoto = null; if (caixa) caixa.innerHTML = blocoIa(); break; }
      case 'ia-enviar': {
        const form = alvo.closest('form'), caixa = form && $('[data-p="ia"]', form);
        if (!caixa || !E.iaFoto) break;
        alvo.disabled = true; alvo.textContent = 'Estimando…';
        try {
          const x = await N.estimarFoto(E.iaFoto.blob, String(form.descricao.value || '').trim());
          if (!form.isConnected) break;
          if (!String(form.descricao.value || '').trim() && x.descricao) form.descricao.value = String(x.descricao).slice(0, 120);
          form.kcal.value = String(x.kcal);
          form.estimativa.checked = true;
          form.dataset.kcalIa = String(x.kcal);
          if (x.kcal_min != null && x.kcal_max != null) { form.dataset.kcalMin = String(x.kcal_min); form.dataset.kcalMax = String(x.kcal_max); }
          else { delete form.dataset.kcalMin; delete form.dataset.kcalMax; }
          caixaIa(caixa, resultadoIa(x));
        } catch (e) { if (form.isConnected) caixaIa(caixa, erroIa(e)); }
        break;
      }
      case 'abrir-demo': if (window.M27Demo) window.M27Demo.ligar(); break;
      case 'apagar-extra': apagarExtra(alvo.dataset.id); break;
      case 'ano-metas': E.anoMetas = Number(alvo.dataset.ano); telaMetas(); break;
      case 'mudar-metas': formMetas(Number(alvo.dataset.ano)); break;
      case 'modo-resumo': E.resumo.modo = alvo.dataset.modo; telaResumo(); break;
      case 'periodo-ant': mudarPeriodo(-1); break;
      case 'periodo-prox': mudarPeriodo(1); break;
      case 'avaliacao-nova': formAvaliacao(null); break;
      case 'avaliacao-editar': formAvaliacao(alvo.dataset.id); break;
      case 'apagar-avaliacao': {
        const x = E.avaliacoes.find((v) => v.id === alvo.dataset.id);
        if (!x) break;
        const ok = await confirmar({ titulo: `Apagar a avaliação de ${dataNum(x.data)}?`, texto: 'Peso, % de gordura, massa magra e a nota dessa data somem. Não dá para desfazer.', botao: 'Apagar avaliação' });
        if (!ok) break;
        try { await N.apagar('m27_avaliacoes', 'id=eq.' + encodeURIComponent(x.id)); E.avaliacoes = E.avaliacoes.filter((v) => v.id !== x.id); guardarCache(); fecharFolha(); telaCorpo(); aviso('Avaliação apagada'); } catch (e) { falhou(e, 'apagar'); }
        break;
      }
      case 'foto-evolucao': formFotoEvolucao(); break;
      case 'comparar': E.corpo = { comparar: !E.corpo.comparar, escolhidas: [] }; telaCorpo(); break;
      case 'escolher-comparar': {
        const id = alvo.dataset.id, es = E.corpo.escolhidas;
        E.corpo.escolhidas = es.includes(id) ? es.filter((x) => x !== id) : es.concat([id]).slice(-2);
        if (E.corpo.escolhidas.length === 2) compararFotos(); else telaCorpo();
        break;
      }
      case 'mes-ant': case 'mes-prox': {
        const [y, m] = partes(E.hist.mes + '-01');
        E.hist.mes = C.iso(new Date(y, m - 1 + (a === 'mes-ant' ? -1 : 1), 1, 12)).slice(0, 7);
        telaHistorico();
        break;
      }
      case 'editar-dia': editarDia(alvo.dataset.d); break;
      case 'apagar-dia': apagarDia(alvo.dataset.d); break;
      case 'fechar-folha': fecharFolha(); break;
      case 'confirmar-sim': case 'confirmar-nao': {
        const r = respostaConfirmar; respostaConfirmar = null;
        $('#confirmar').close(a === 'confirmar-sim' ? 'sim' : 'nao');
        if (r) r(a === 'confirmar-sim');
        break;
      }
      case 'aceitar': aceitar(alvo); break;
      case 'sair': await N.sair(); break;
      case 'baixar': baixar(); break;
      case 'apagar-tudo': apagarTudo(); break;
      case 'tentar-login': N.carregarGoogle && desenharLogin(); break;
      case 'tentar-carregar': $('#carregando').innerHTML = '<img src="/meu2027/icone.svg" alt="" width="40" height="40"><span>Abrindo o Meu 2027…</span>'; abrirPainel(); break;
      default: break;
    }
  });

  document.addEventListener('submit', (ev) => {
    const form = ev.target.closest('form[data-form]');
    if (!form) return;
    ev.preventDefault();
    const t = form.dataset.form;
    if (t === 'cardio') {
      const v = Math.round(Number(form.min.value));
      if (!(v >= 0 && v <= 1440)) { aviso('Coloque de 0 a 1.440 minutos.'); return; }
      mudarDia(E.dia, (x) => { x.cardio_min = v; }, `Cardio: ${int(v)} min`);
    } else if (t === 'agua-outro') {
      const ml = C.lerMl(form.valor.value);
      if (ml == null || ml === 0) { aviso('Coloque quanto bebeu, em ml (300) ou litros (1,5).'); return; }
      somarAgua(ml);
    } else if (t === 'agua-corrigir') salvarAgua(form);
    else if (t === 'coco') salvarCoco(form);
    else if (t === 'legenda') salvarLegenda(form);
    else if (t === 'extra') salvarExtra(form);
    else if (t === 'metas') salvarMetas(form);
    else if (t === 'avaliacao') salvarAvaliacao(form);
    else if (t === 'foto-evolucao') salvarFotoEvolucao(form);
    else if (t === 'dia') salvarDia(form);
    else if (t === 'outro-dia') {
      const d = String(new FormData(form).get('data') || '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d <= hoje()) editarDia(d); else aviso('Escolha uma data até hoje.');
    }
  });

  // massa magra sugerida enquanto a pessoa não mexer no campo
  document.addEventListener('input', (ev) => {
    const form = ev.target.closest('form[data-form="avaliacao"]');
    if (!form) return;
    if (ev.target.name === 'massa_magra_kg') { ev.target.dataset.tocado = ev.target.value === '' ? '0' : '1'; return; }
    if (ev.target.name === 'peso_kg' || ev.target.name === 'gordura_pct') {
      const mm = form.massa_magra_kg;
      if (mm.dataset.tocado === '1') return;
      const s = C.massaMagra(String(form.peso_kg.value).replace(',', '.'), String(form.gordura_pct.value).replace(',', '.'));
      mm.value = s == null ? '' : String(s);
    }
  });

  addEventListener('hashchange', () => { const f = !!E.focarProxima; E.focarProxima = false; rota(f); });
  // virou o dia com o app aberto: "Hoje" passa a ser o novo dia
  setInterval(() => { const h = hoje(); if (E.ultimoHoje && E.ultimoHoje !== h && E.dia === E.ultimoHoje) { E.dia = h; if (telaAtual === 'hoje') hojePartes(); } E.ultimoHoje = h; }, 60000);
  E.ultimoHoje = hoje();

  N.aoMudar((ev) => {
    if (ev === 'saiu') { clearTimeout(tEnvio); clearTimeout(tCache); tCache = 0; E.uid = null; E.pend = new Map(); aplicar({}); fecharFolha(); mostrar('entrada'); }
  });
  if (N.sessao) abrirPainel(); else mostrar('entrada');
})();

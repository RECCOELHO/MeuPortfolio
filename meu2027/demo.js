/* Meu 2027 — a demonstração: o app inteiro sem login e sem nuvem, para conferir as telas numa prévia.
   Só existe fora do domínio de verdade (na prévia da Vercel e no computador de quem desenvolve); em
   jessecoelho.com.br o login Google continua obrigatório e este arquivo não faz nada.
   Os dados (de exemplo e o que a pessoa marcar) ficam só neste aparelho: a tabela no localStorage e as
   fotos no IndexedDB. Nada sai daqui, e tudo é apagado ao sair da demonstração. */
(function (raiz) {
  'use strict';
  const real = raiz.M27Nuvem;
  const C = raiz.M27Calc;
  const PRODUCAO = /^(www\.)?jessecoelho\.com\.br$/i.test(location.hostname);
  const K_LIGADA = 'm27.demo', K_DB = 'm27.demo.db', UID = '00000000-0000-4000-8000-000000002027';
  const LIMITE_IA = 5;

  raiz.M27Demo = {
    pode: !PRODUCAO,
    ativa: false,
    ligar() { if (PRODUCAO) return; localStorage.setItem(K_LIGADA, '1'); location.hash = '#hoje'; location.reload(); },
  };
  if (PRODUCAO || localStorage.getItem(K_LIGADA) !== '1') return;
  raiz.M27Demo.ativa = true;

  const Erro = real.Erro;
  const copia = (x) => JSON.parse(JSON.stringify(x));
  const agora = () => new Date().toISOString();
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const id = () => (crypto.randomUUID ? crypto.randomUUID() : 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2));

  // ---------- dados de exemplo (as últimas 6 semanas, sempre as mesmas) ----------
  function exemplo() {
    let s = 2027;
    const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    const hoje = C.iso(new Date()), ini = C.somaDias(hoje, -44);
    const dias = {}, extras = [], intestino = [];
    let s2 = 31; // um segundo sorteio para as partes novas (água, salada…), sem mudar o resto do exemplo
    const rnd2 = () => { s2 = (s2 * 1103515245 + 12345) % 2147483648; return s2 / 2147483648; };
    const COMIDAS = [[2, 'Arroz, feijão e frango (exemplo)', 650, 550, 750], [4, 'Omelete com salada (exemplo)', 420, 350, 500], [1, 'Pão com ovo e café (exemplo)', 380, 320, 450]];
    const LANCHES = [['Pizza, 2 fatias', 570], ['Sorvete', 260], ['Hambúrguer', 650], ['Chocolate', 220], ['Refrigerante', 140], ['Pão de queijo', 300]];
    for (let k = 0; k < 44; k++) {
      const d = C.somaDias(ini, k), dom = C.diaSemana(d) === 6;
      const treino = rnd() < (dom ? 0.15 : 0.66);
      const cardio = [0, 0, 20, 30, 30, 45, 60][Math.floor(rnd() * 7)];
      let r = '';
      for (let i = 0; i < 4; i++) { const x = rnd(); r += x < 0.06 ? '-' : x < 0.2 ? 'l' : 'p'; }
      const ag = (v) => [0, 250, 500, 750, 1000, 1500][Math.floor(v * 6)];
      const leg = C.diaSemana(d) === 2 && rnd2() < 0.8;
      dias[d] = [treino, cardio, r.replace(/-+$/, ''), null, rnd2() < 0.7, rnd2() < 0.75, leg, Math.min(1500, ag(rnd2()) + 500), ag(rnd2()), Math.min(500, ag(rnd2()))];
      if (rnd2() < 0.35) { const [ref, desc, kcal, mi, ma] = COMIDAS[Math.floor(rnd2() * COMIDAS.length)]; extras.push({ id: id(), data: d, descricao: desc, kcal, estimativa: true, fonte: 'manual', refeicao: ref, kcal_min: mi, kcal_max: ma, criado_em: `${d}T13:00:00.000Z` }); }
      if (k >= 30) for (let q = 0; q < (rnd2() < 0.5 ? 1 : 2); q++) intestino.push({ id: id(), data: d, hora: q ? '19:10' : '08:30', cor: C.CORES[Math.floor(rnd2() * 3)] });
      if (rnd() < 0.27) { const [desc, kcal] = LANCHES[Math.floor(rnd() * LANCHES.length)]; extras.push({ id: id(), data: d, descricao: desc, kcal, estimativa: true, fonte: 'manual', criado_em: `${d}T20:00:00.000Z` }); }
    }
    const av = (dd, peso, gord, nota) => ({ id: id(), data: C.somaDias(hoje, dd), peso_kg: peso, gordura_pct: gord, massa_magra_kg: C.massaMagra(peso, gord), nota, criado_em: agora() });
    return {
      perfil: { aceitou_em: `${ini}T12:00:00.000Z`, ia_ligada: false, ia_ligada_em: null, criado_em: `${ini}T12:00:00.000Z`, atualizado_em: agora() },
      metas: [], dias, extras, intestino,
      avaliacoes: [av(-42, 84.6, 23.1, 'Avaliação de exemplo'), av(-21, 83.8, 22.4, null), av(-3, 83.1, 21.8, null)],
      fotos: [], iaUso: null,
    };
  }
  let db;
  try { db = JSON.parse(localStorage.getItem(K_DB) || 'null'); } catch (e) { db = null; }
  if (!db || !db.dias) db = exemplo();
  if (!db.intestino) db.intestino = []; // demonstração aberta antes do Cocô bonito
  const gravar = () => { try { localStorage.setItem(K_DB, JSON.stringify(db)); } catch (e) { /* aparelho cheio: segue na memória */ } };
  gravar();

  // ---------- fotos no IndexedDB (só neste aparelho) ----------
  let banco = null;
  const abrir = () => banco || (banco = new Promise((ok, falha) => {
    const r = indexedDB.open('m27-demo', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('fotos');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error);
  }));
  async function loja(modo, f) {
    const b = await abrir();
    return new Promise((ok, falha) => { const t = b.transaction('fotos', modo); const r = f(t.objectStore('fotos')); t.oncomplete = () => ok(r && r.result); t.onerror = () => falha(t.error); });
  }
  const urls = new Map();

  // ---------- o que o app pede à "nuvem" ----------
  const TABELAS = { m27_extras: 'extras', m27_avaliacoes: 'avaliacoes', m27_fotos: 'fotos', m27_intestino: 'intestino' };
  const NOVOS = ['salada', 'fruta', 'legumes', 'agua_manha_ml', 'agua_tarde_ml', 'agua_noite_ml'];
  async function rpc(nome, args) {
    await espera(60);
    if (nome === 'm27_carregar') {
      const { p_de: de, p_ate: ate } = args;
      const a1 = Number(de.slice(0, 4)), a2 = Number(ate.slice(0, 4));
      return copia({
        perfil: db.perfil, metas: db.metas.filter((m) => m.ano >= a1 && m.ano <= a2),
        dias: Object.keys(db.dias).filter((d) => d >= de && d <= ate).sort().map((d) => [d].concat(db.dias[d])),
        extras: db.extras.filter((e) => e.data >= de && e.data <= ate), avaliacoes: db.avaliacoes, fotos: db.fotos,
        intestino: db.intestino.filter((x) => x.data >= de && x.data <= ate).sort((a, b) => (a.data + a.hora < b.data + b.hora ? -1 : 1)),
      });
    }
    if (nome === 'm27_salvar_dias') {
      // como no banco: o campo que não veio fica como estava
      for (const d of args.p_dias) {
        const v = db.dias[d.data] || [];
        const x = [!!d.treino, d.cardio_min || 0, d.refeicoes || '', (d.nota || '').trim() || null];
        NOVOS.forEach((k, i) => { const antes = v[4 + i]; x.push(k in d ? (k.startsWith('agua') ? Number(d[k]) || 0 : !!d[k]) : (k.startsWith('agua') ? Number(antes) || 0 : !!antes)); });
        const vazio = !x[0] && !(x[1] > 0) && !/[pl]/.test(x[2]) && !x[3] && !x[4] && !x[5] && !x[6] && !(x[7] + x[8] + x[9] > 0);
        if (vazio) delete db.dias[d.data]; else db.dias[d.data] = x;
      }
      gravar();
      return args.p_dias.length;
    }
    if (nome === 'm27_ia_hoje') {
      const dia = C.iso(new Date());
      return { usos: db.iaUso && db.iaUso.dia === dia ? db.iaUso.usos : 0, limite: LIMITE_IA };
    }
    if (nome === 'm27_registrar_acesso') return { ok: true, novo: false }; // a demonstração não registra acesso
    if (nome === 'm27_apagar_tudo') {
      db = { perfil: null, metas: [], dias: {}, extras: [], avaliacoes: [], fotos: [], intestino: [], iaUso: db.iaUso };
      gravar();
      return {};
    }
    throw new Erro('função desconhecida na demonstração', 404);
  }
  async function inserir(tabela, linha) {
    await espera(60);
    const l = copia(linha); delete l.user_id;
    if (tabela === 'm27_perfil') { db.perfil = Object.assign({ aceitou_em: null, ia_ligada: false, criado_em: agora() }, db.perfil || {}, l); gravar(); return copia(db.perfil); }
    if (tabela === 'm27_metas') { db.metas = db.metas.filter((m) => m.ano !== l.ano).concat([l]); gravar(); return copia(l); }
    const t = TABELAS[tabela];
    if (!t) throw new Erro('tabela desconhecida na demonstração', 404);
    const nova = Object.assign(t === 'extras' ? { estimativa: true, fonte: 'manual', refeicao: null, kcal_min: null, kcal_max: null } : {}, l, { id: id(), criado_em: agora() });
    db[t].push(nova); gravar();
    return copia(nova);
  }
  async function mudar(tabela, chave, campos) {
    await espera(60);
    const t = TABELAS[tabela], x = t && db[t].find((v) => v.id === chave);
    if (!x) throw new Erro('não encontrado', 404);
    Object.assign(x, copia(campos)); gravar();
    return copia(x);
  }
  // os filtros que o app usa: id=eq.X, id=in.(a,b) e data=eq.AAAA-MM-DD
  async function apagar(tabela, filtro) {
    await espera(40);
    const t = TABELAS[tabela];
    if (!t) throw new Erro('tabela desconhecida na demonstração', 404);
    const m = /^(id|data)=(eq|in)\.(.*)$/.exec(filtro);
    if (!m) throw new Erro('filtro desconhecido na demonstração', 400);
    const vals = m[2] === 'in' ? m[3].replace(/^\(|\)$/g, '').split(',') : [decodeURIComponent(m[3])];
    db[t] = db[t].filter((x) => !vals.includes(String(x[m[1]])));
    gravar();
    return null;
  }
  async function enviarFoto(caminho, blob) { await loja('readwrite', (s) => s.put(blob, caminho)); return { Key: caminho }; }
  async function linksDasFotos(caminhos) {
    const out = {};
    for (const c of caminhos) {
      if (!urls.has(c)) { const b = await loja('readonly', (s) => s.get(c)); if (b) urls.set(c, URL.createObjectURL(b)); }
      if (urls.has(c)) out[c] = urls.get(c);
    }
    return out;
  }
  async function baixarFoto(caminho) {
    const b = await loja('readonly', (s) => s.get(caminho));
    if (!b) throw new Erro('foto_nao_encontrada', 404);
    return b;
  }
  async function ler(tabela) { await espera(40); if (tabela === 'm27_acessos') return []; throw new Erro('tabela desconhecida na demonstração', 404); }
  async function apagarFotos(caminhos) {
    for (const c of caminhos) { await loja('readwrite', (s) => s.delete(c)); if (urls.has(c)) { URL.revokeObjectURL(urls.get(c)); urls.delete(c); } }
    return caminhos.length;
  }
  async function listarPasta(pasta) {
    const chaves = await loja('readonly', (s) => s.getAllKeys());
    return (chaves || []).filter((c) => String(c).startsWith(pasta + '/'));
  }
  // a "estimativa" da demonstração: um valor de exemplo fixo, para ver o caminho todo. Nenhuma IA é chamada.
  async function estimarFoto(blob, descricao, op = {}) {
    if (!db.perfil || !db.perfil.ia_ligada) throw new Erro('ia_desligada', 403, { erro: 'ia_desligada' });
    const dia = C.iso(new Date());
    if (!db.iaUso || db.iaUso.dia !== dia) db.iaUso = { dia, usos: 0 };
    if (db.iaUso.usos >= LIMITE_IA) throw new Erro('limite_do_dia', 429, { erro: 'limite_do_dia' });
    const cancelado = () => { const e = new DOMException('cancelado', 'AbortError'); e.cancelado = true; return e; };
    if (op.sinal && op.sinal.aborted) throw cancelado();
    // as mesmas etapas do app de verdade, sem mandar nada para fora deste aparelho
    for (const f of [0.35, 0.7, 1]) { await espera(120); if (op.aoEnviar) op.aoEnviar(f); }
    db.iaUso.usos++; gravar();
    await espera(900);
    if (op.sinal && op.sinal.aborted) throw cancelado();
    return { descricao: descricao || 'Prato de exemplo', kcal: 480, kcal_min: 400, kcal_max: 580, proteina_g: 24, carboidratos_g: 52, gorduras_g: 19,
      confianca: 'media', observacao: null, estimativa: true, demo: true };
  }

  const ouvintes = new Set();
  async function sair() {
    const fora = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('m27.') && k !== 'm27.teste.api') fora.push(k); }
    fora.forEach((k) => localStorage.removeItem(k));
    urls.forEach((u) => URL.revokeObjectURL(u));
    try { if (banco) (await banco).close(); indexedDB.deleteDatabase('m27-demo'); } catch (e) { /* ok */ }
    location.replace(location.pathname);
  }
  const SESSAO = { access_token: 'demo', refresh_token: 'demo', expires_at: 4102444800, user: { id: UID, email: 'só neste aparelho', nome: 'Demonstração' } };

  raiz.M27Nuvem = {
    get sessao() { return SESSAO; },
    botaoGoogle: async (alvo, aoEntrar) => { alvo.innerHTML = '<button type="button" class="botao primario largo">Entrar na demonstração</button>'; alvo.firstChild.onclick = () => aoEntrar(SESSAO); },
    carregarGoogle: async () => {}, sair, token: async () => 'demo', rpc, inserir, mudar, apagar, ler,
    enviarFoto, linksDasFotos, baixarFoto, apagarFotos, listarPasta, estimarFoto, estadoIa: async () => true, semRede: real.semRede, Erro, aoMudar: (f) => ouvintes.add(f), teste: false, demo: true,
  };
})(window);

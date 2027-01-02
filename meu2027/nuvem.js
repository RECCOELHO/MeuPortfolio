/* Meu 2027 — a conversa com o Supabase (login, banco e fotos), sem biblioteca.
   Login: o botão do Google (GIS) devolve um id_token; ele vai para o Supabase Auth com o nonce cru
   (o Google recebeu o sha256 dele), e o Supabase devolve a sessão da pessoa. Toda chamada ao banco e às
   fotos vai com o token dessa sessão, e as regras do banco (RLS) só mostram o que é da própria pessoa. */
(function (raiz) {
  'use strict';

  const PRODUCAO = {
    url: 'https://vhdjqppzylxdksgjzvsh.supabase.co',
    chave: 'sb_publishable_y-rrBFvf0QRFG3WL3P0kxQ_gItonE2U', // chave pública (publishable): sozinha não abre dado nenhum
    google: '399889578261-33gg9c2uq7d40v6nba2qf1g3b87qfugj.apps.googleusercontent.com',
  };
  let C = PRODUCAO;
  // só no computador de quem desenvolve (localhost) dá para apontar para um banco de teste
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    try { const t = JSON.parse(localStorage.getItem('m27.teste.api') || 'null'); if (t && t.url) C = Object.assign({}, PRODUCAO, t); } catch (e) { /* sem teste */ }
  }

  const K_SESSAO = 'm27.sessao';
  let sessao = null, renovando = null;
  const ouvintes = new Set();
  const avisar = (ev) => ouvintes.forEach((f) => { try { f(ev); } catch (e) { console.error(e); } });

  function lerSessao() {
    try { sessao = JSON.parse(localStorage.getItem(K_SESSAO) || 'null'); } catch (e) { sessao = null; }
    if (sessao && !(sessao.access_token && sessao.refresh_token && sessao.user && sessao.user.id)) sessao = null;
    return sessao;
  }
  function guardar(s) {
    const meta = (s.user && s.user.user_metadata) || {};
    sessao = {
      access_token: s.access_token, refresh_token: s.refresh_token,
      expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600),
      user: { id: s.user.id, email: s.user.email || meta.email || '', nome: meta.full_name || meta.name || '' },
    };
    localStorage.setItem(K_SESSAO, JSON.stringify(sessao));
    return sessao;
  }

  class Erro extends Error {
    constructor(msg, status, dados) { super(msg); this.status = status; this.dados = dados; }
  }
  const semRede = (e) => e instanceof TypeError || (e && e.name === 'AbortError');

  async function pedir(metodo, caminho, { corpo, token, cabecalhos, manter, prazo = 20000 } = {}) {
    const h = Object.assign({ apikey: C.chave }, cabecalhos || {});
    if (token) h.Authorization = 'Bearer ' + token;
    let body = corpo;
    if (corpo !== undefined && !(corpo instanceof Blob)) { h['Content-Type'] = 'application/json'; body = JSON.stringify(corpo); }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), prazo);
    let r;
    try {
      r = await fetch(C.url + caminho, { method: metodo, headers: h, body, signal: ctrl.signal, keepalive: !!manter, credentials: 'omit', cache: 'no-store' });
    } finally { clearTimeout(t); }
    const txt = await r.text();
    let dados = null;
    try { dados = txt ? JSON.parse(txt) : null; } catch (e) { dados = txt; }
    if (!r.ok) throw new Erro((dados && (dados.message || dados.msg || dados.error_description || dados.error)) || 'HTTP ' + r.status, r.status, dados);
    return dados;
  }

  // ---------- login ----------
  function hex(buf) { return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join(''); }
  async function novoNonce() {
    const cru = hex(crypto.getRandomValues(new Uint8Array(32)));
    const hash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cru)));
    return { cru, hash };
  }
  let gis = null;
  function carregarGoogle() {
    if (gis) return gis;
    gis = new Promise((ok, falha) => {
      if (raiz.google && raiz.google.accounts && raiz.google.accounts.id) return ok();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client?hl=pt-BR'; // botão do Google em português mesmo com o navegador em outra língua
      s.async = true;
      s.onload = () => ok();
      s.onerror = () => { gis = null; falha(new Error('Não deu para abrir o login do Google agora. Confira a internet e tente de novo.')); };
      document.head.appendChild(s);
    });
    return gis;
  }
  // desenha o botão do Google em `alvo`; quando a pessoa escolhe a conta, `aoEntrar` recebe a sessão
  async function botaoGoogle(alvo, aoEntrar, aoFalhar) {
    await carregarGoogle();
    const n = await novoNonce();
    raiz.google.accounts.id.initialize({
      client_id: C.google, nonce: n.hash, use_fedcm_for_prompt: true, itp_support: true, cancel_on_tap_outside: true,
      callback: async (resp) => {
        try {
          const s = await pedir('POST', '/auth/v1/token?grant_type=id_token', { corpo: { provider: 'google', id_token: resp.credential, nonce: n.cru } });
          guardar(s);
          avisar('entrou');
          aoEntrar(sessao);
        } catch (e) {
          aoFalhar(semRede(e) ? new Error('Sem conexão. Tente de novo quando tiver internet.') : new Error('O login não foi aceito agora. Tente de novo em alguns minutos.'));
          botaoGoogle(alvo, aoEntrar, aoFalhar).catch(() => {}); // cada tentativa usa um nonce novo
        }
      },
    });
    alvo.textContent = '';
    raiz.google.accounts.id.renderButton(alvo, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', locale: 'pt-BR', width: Math.min(320, alvo.clientWidth || 320) });
  }

  // um token válido (renova sozinho perto de vencer; se não der, a pessoa precisa entrar de novo)
  async function token() {
    if (!sessao) lerSessao();
    if (!sessao) throw new Erro('sem_login', 401);
    if (sessao.expires_at - 60 > Date.now() / 1000) return sessao.access_token;
    if (!renovando) {
      renovando = pedir('POST', '/auth/v1/token?grant_type=refresh_token', { corpo: { refresh_token: sessao.refresh_token } })
        .then((s) => guardar(s))
        .catch((e) => {
          if (!semRede(e) && e.status >= 400 && e.status < 500) { limparSessao(); avisar('saiu'); }
          throw e;
        })
        .finally(() => { renovando = null; });
    }
    return (await renovando).access_token;
  }

  async function comToken(metodo, caminho, op = {}) {
    try {
      return await pedir(metodo, caminho, Object.assign({}, op, { token: await token() }));
    } catch (e) {
      if (e.status === 401 && sessao) { // o token pode ter sido trocado em outra aba
        sessao.expires_at = 0;
        return pedir(metodo, caminho, Object.assign({}, op, { token: await token() }));
      }
      throw e;
    }
  }

  function limparSessao() {
    sessao = null;
    const fora = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('m27.') && k !== 'm27.teste.api') fora.push(k); }
    fora.forEach((k) => localStorage.removeItem(k));
  }
  async function sair() {
    const t = sessao && sessao.access_token;
    limparSessao();
    try { if (raiz.google && raiz.google.accounts) raiz.google.accounts.id.disableAutoSelect(); } catch (e) { /* ok */ }
    if (t) { try { await pedir('POST', '/auth/v1/logout', { token: t }); } catch (e) { /* o token vence sozinho */ } }
    avisar('saiu');
  }

  // ---------- banco ----------
  const rpc = (nome, args, op) => comToken('POST', '/rest/v1/rpc/' + nome, Object.assign({ corpo: args || {} }, op));
  const inserir = (tabela, linha, { upsert, conflito } = {}) => comToken('POST', '/rest/v1/' + tabela + (conflito ? '?on_conflict=' + conflito : ''), {
    corpo: linha, cabecalhos: { Prefer: 'return=representation' + (upsert ? ',resolution=merge-duplicates' : '') },
  }).then((r) => (Array.isArray(r) ? r[0] : r));
  const mudar = (tabela, id, campos) => comToken('PATCH', '/rest/v1/' + tabela + '?id=eq.' + encodeURIComponent(id), {
    corpo: campos, cabecalhos: { Prefer: 'return=representation' },
  }).then((r) => (Array.isArray(r) ? r[0] : r));
  const apagar = (tabela, filtro) => comToken('DELETE', '/rest/v1/' + tabela + '?' + filtro, { cabecalhos: { Prefer: 'return=minimal' } });
  const ler = (tabela, consulta) => comToken('GET', '/rest/v1/' + tabela + '?' + consulta);

  // ---------- fotos (pasta privada "meu2027"; cada pessoa só na pasta do próprio id) ----------
  const BALDE = 'meu2027';
  const links = new Map(); // caminho -> { url, vence }
  const enc = (c) => c.split('/').map(encodeURIComponent).join('/');
  const enviarFoto = (caminho, blob) => comToken('POST', `/storage/v1/object/${BALDE}/${enc(caminho)}`, {
    corpo: blob, cabecalhos: { 'Content-Type': blob.type, 'x-upsert': 'false', 'cache-control': '3600' },
  });
  // links que vencem em 10 min (guardados por 8 min para não pedir de novo a cada tela)
  async function linksDasFotos(caminhos) {
    const agora = Date.now(), falta = caminhos.filter((c) => !(links.has(c) && links.get(c).vence > agora));
    for (let i = 0; i < falta.length; i += 100) {
      const r = await comToken('POST', `/storage/v1/object/sign/${BALDE}`, { corpo: { expiresIn: 600, paths: falta.slice(i, i + 100) } });
      for (const x of r || []) if (x && x.signedURL) links.set(x.path, { url: C.url + '/storage/v1' + x.signedURL, vence: agora + 8 * 60000 });
    }
    const out = {};
    caminhos.forEach((c) => { if (links.has(c)) out[c] = links.get(c).url; });
    return out;
  }
  // o arquivo de uma foto (para o "Baixar meus dados" levar as fotos dentro)
  async function baixarFoto(caminho) {
    const u = (await linksDasFotos([caminho]))[caminho];
    if (!u) throw new Erro('foto_nao_encontrada', 404);
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 30000);
    try {
      const r = await fetch(u, { credentials: 'omit', cache: 'no-store', signal: ctrl.signal });
      if (!r.ok) throw new Erro('HTTP ' + r.status, r.status);
      return await r.blob();
    } finally { clearTimeout(t); }
  }
  async function apagarFotos(caminhos) {
    let n = 0;
    for (let i = 0; i < caminhos.length; i += 100) {
      const r = await comToken('DELETE', `/storage/v1/object/${BALDE}`, { corpo: { prefixes: caminhos.slice(i, i + 100) } });
      n += Array.isArray(r) ? r.length : 0;
    }
    caminhos.forEach((c) => links.delete(c));
    return n;
  }
  // tudo o que está numa pasta (para o "apagar tudo" não deixar arquivo para trás)
  async function listarPasta(pasta) {
    const nomes = [];
    for (let off = 0; ; off += 1000) {
      const r = await comToken('POST', `/storage/v1/object/list/${BALDE}`, { corpo: { prefix: pasta, limit: 1000, offset: off } });
      (r || []).forEach((x) => { if (x && x.name && x.id) nomes.push(pasta + '/' + x.name); });
      if (!r || r.length < 1000) break;
    }
    return nomes;
  }

  // ---------- estimativa por foto (função m27-estimar; só funciona depois de ligada no servidor) ----------
  const paraBase64 = (blob) => new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = () => falha(new Error('Não deu para ler a foto.'));
    r.readAsDataURL(blob);
  });
  // o mesmo pedido, por XMLHttpRequest, para saber quanto da foto já foi (a etapa "Enviando a foto" é de verdade).
  // `sinal` cancela; passou do `prazo`, o erro vem com .prazo = true.
  function postarComProgresso(caminho, corpo, tok, { aoEnviar, sinal, prazo = 45000 } = {}) {
    return new Promise((ok, falha) => {
      const x = new XMLHttpRequest();
      const parar = (nome, msg, extra) => { const e = new DOMException(msg, nome); Object.assign(e, extra || {}); return e; };
      const soltar = () => { if (sinal) sinal.removeEventListener('abort', cancelar); };
      const cancelar = () => x.abort();
      if (sinal && sinal.aborted) { falha(parar('AbortError', 'cancelado', { cancelado: true })); return; }
      x.open('POST', C.url + caminho);
      x.setRequestHeader('apikey', C.chave);
      x.setRequestHeader('Authorization', 'Bearer ' + tok);
      x.setRequestHeader('Content-Type', 'application/json');
      x.timeout = prazo;
      if (aoEnviar) {
        x.upload.onprogress = (ev) => aoEnviar(ev.lengthComputable && ev.total ? ev.loaded / ev.total : null);
        x.upload.onload = () => aoEnviar(1);
      }
      if (sinal) sinal.addEventListener('abort', cancelar, { once: true });
      x.onload = () => {
        soltar();
        let dados = null;
        try { dados = x.responseText ? JSON.parse(x.responseText) : null; } catch (e) { dados = x.responseText; }
        if (x.status >= 200 && x.status < 300) ok(dados);
        else falha(new Erro((dados && (dados.message || dados.msg || dados.error)) || 'HTTP ' + x.status, x.status, dados));
      };
      x.onerror = () => { soltar(); falha(new TypeError('Failed to fetch')); };
      x.ontimeout = () => { soltar(); falha(parar('AbortError', 'passou do prazo', { prazo: true })); };
      x.onabort = () => { soltar(); falha(parar('AbortError', 'cancelado', { cancelado: true })); };
      x.send(JSON.stringify(corpo));
    });
  }
  // manda só a foto (já reduzida e sem localização) e o texto; volta { kcal, kcal_min, kcal_max, ..., estimativa: true }
  // op: { aoEnviar(fração 0–1 ou null), sinal (AbortSignal), prazo (ms) }
  async function estimarFoto(blob, descricao, op = {}) {
    const imagem = await paraBase64(blob);
    const corpo = { imagem, tipo: blob.type, descricao: descricao || null };
    let r;
    try { r = await postarComProgresso('/functions/v1/m27-estimar', corpo, await token(), op); } catch (e) {
      if (e.status !== 401 || !sessao) throw e;
      sessao.expires_at = 0; // o token pode ter sido trocado em outra aba
      r = await postarComProgresso('/functions/v1/m27-estimar', corpo, await token(), op);
    }
    if (!r || !r.estimativa) throw new Erro('resposta_invalida', 502, r);
    return r.estimativa;
  }

  // a estimativa já está pronta no servidor (a chave do Gemini foi colocada)? Só pergunta: não conta uso e não chama a IA.
  async function estadoIa() {
    const r = await pedir('GET', '/functions/v1/m27-estimar', { prazo: 8000 });
    return !!(r && r.pronta === true);
  }

  lerSessao();
  raiz.M27Nuvem = {
    get sessao() { return sessao; }, botaoGoogle, carregarGoogle, sair, token, rpc, inserir, mudar, apagar, ler,
    enviarFoto, linksDasFotos, baixarFoto, apagarFotos, listarPasta, estimarFoto, estadoIa, semRede, Erro, aoMudar: (f) => ouvintes.add(f), teste: C !== PRODUCAO, demo: false,
  };
})(window);

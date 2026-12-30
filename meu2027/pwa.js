/* Meu 2027 — instalar como app: registra o service worker (sw.js), cuida do "Instalar app" e avisa quando há
   versão nova. O service worker só guarda os arquivos do app, nunca dados (ver sw.js).

   Onde a página tem um elemento [data-instalar], este arquivo põe ali o que cabe no aparelho:
   - o navegador oferece a instalação (Chrome, Edge, Samsung Internet no Android e no computador): botão "Instalar app";
   - iPhone/iPad (Safari não oferece): o passo a passo do "Adicionar à Tela de Início";
   - Android sem a oferta: o caminho pelo menu do Chrome;
   - já instalado (aberto pelo ícone): diz isso. */
(function (raiz) {
  'use strict';
  const nav = raiz.navigator;
  const ua = nav.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  const naJanelaDoApp = () => raiz.matchMedia('(display-mode: standalone)').matches || raiz.matchMedia('(display-mode: window-controls-overlay)').matches || nav.standalone === true;
  const E = { oferta: null, instalado: false, versao: null };
  // a versão desta página aberta (o ?v= deste arquivo); a do service worker pode ficar mais nova com a página aberta
  const VERSAO_PAGINA = (() => { try { return new URL(raiz.document.currentScript.src).searchParams.get('v'); } catch (e) { return null; } })();
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- instalar ----------
  raiz.addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); E.oferta = ev; preencher(); });
  raiz.addEventListener('appinstalled', () => { E.oferta = null; E.instalado = true; preencher(); });
  async function instalar() {
    const ev = E.oferta;
    if (!ev) return 'sem_oferta';
    E.oferta = null; // a oferta só vale uma vez
    try {
      await ev.prompt();
      const r = await ev.userChoice;
      if (r && r.outcome === 'accepted') E.instalado = true;
      return r ? r.outcome : 'dismissed';
    } finally { preencher(); }
  }

  const PASSOS_IPHONE = `<ol class="passos">
      <li>Abra <b>jessecoelho.com.br/meu2027</b> no <b>Safari</b> (no Chrome do iPhone também dá).</li>
      <li>Toque em <b>Compartilhar</b>, o quadrado com a seta para cima.</li>
      <li>Role e toque em <b>Adicionar à Tela de Início</b>, depois em <b>Adicionar</b>.</li></ol>
    <p class="nota">No iPhone, o app instalado guarda o login separado do Safari: na primeira vez, entre com o Google dentro dele. Se a janela do Google não voltar para o app, use o Meu 2027 pelo Safari mesmo: a conta e os dados são os mesmos.</p>`;
  const PASSOS_ANDROID = `<ol class="passos">
      <li>Abra <b>jessecoelho.com.br/meu2027</b> no <b>Chrome</b>.</li>
      <li>Toque no menu <b>⋮</b> (canto de cima) e em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</li>
      <li>Confirme em <b>Instalar</b>. O ícone do Meu 2027 aparece junto dos outros apps.</li></ol>`;
  const PASSOS_COMPUTADOR = `<ol class="passos">
      <li>No <b>Chrome</b> ou no <b>Edge</b>, clique no ícone de instalar na barra de endereço (ou no menu <b>⋮</b> → <b>Instalar Meu 2027</b>).</li>
      <li>No <b>Safari do Mac</b>: menu <b>Arquivo</b> → <b>Adicionar ao Dock</b>.</li></ol>`;

  function html(onde) {
    if (naJanelaDoApp()) return onde === 'entrada' ? '' : `<p>Você está usando o Meu 2027 instalado.${E.versao ? ` <span class="mudo">Versão ${esc(E.versao)}.</span>` : ''}</p>
      <p class="nota">Quando sai uma versão nova, ela chega sozinha na próxima vez que o app abre com internet.</p>`;
    if (E.instalado) return `<p>Pronto: o Meu 2027 foi instalado. Abra pelo ícone dele.</p>`;
    const titulo = onde === 'entrada' ? '<h2>Use como app</h2>' : '';
    if (E.oferta) return `${titulo}<p class="nota">Fica com ícone na tela do celular ou do computador e abre direto no Meu 2027, em tela cheia.</p>
      <div class="linha-botoes"><button type="button" class="botao primario" data-acao="instalar-app">Instalar app</button></div>`;
    const outros = (a, b) => `<details class="outros-aparelhos"><summary>Instruções para outro aparelho</summary><p class="nota"><b>${a[0]}</b></p>${a[1]}<p class="nota"><b>${b[0]}</b></p>${b[1]}</details>`;
    if (ios) return `${titulo}<p class="nota">No iPhone e no iPad, a instalação é pelo Safari:</p>${PASSOS_IPHONE}${outros(['Android', PASSOS_ANDROID], ['Computador', PASSOS_COMPUTADOR])}`;
    if (android) return `${titulo}<p class="nota">Este navegador não ofereceu a instalação agora. Pelo Chrome:</p>${PASSOS_ANDROID}
      <p class="nota">Se a opção não aparecer, o app pode já estar instalado: procure o ícone do Meu 2027.</p>${outros(['iPhone e iPad', PASSOS_IPHONE], ['Computador', PASSOS_COMPUTADOR])}`;
    return `${titulo}<p class="nota">No computador:</p>${PASSOS_COMPUTADOR}${outros(['Android', PASSOS_ANDROID], ['iPhone e iPad', PASSOS_IPHONE])}`;
  }
  // põe o conteúdo em todo [data-instalar] da página (a entrada e Ajustes chamam de novo quando redesenham)
  function preencher() {
    raiz.document.querySelectorAll('[data-instalar]').forEach((el) => {
      const h = html(el.dataset.instalar);
      if (el.dataset.ultimo === h) return;
      el.dataset.ultimo = h;
      el.innerHTML = h;
      el.hidden = !h;
    });
  }
  raiz.document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-acao="instalar-app"]');
    if (b) instalar();
    const v = ev.target.closest && ev.target.closest('[data-acao="atualizar-app"]');
    if (v) raiz.location.reload();
  });
  raiz.matchMedia('(display-mode: standalone)').addEventListener('change', preencher);

  // ---------- service worker e versão nova ----------
  function avisarVersaoNova() {
    const el = raiz.document.getElementById('aviso-versao');
    if (el) el.hidden = false;
  }
  function perguntarVersao(trocou) {
    const sw = nav.serviceWorker && nav.serviceWorker.controller;
    if (!sw) return;
    const canal = new MessageChannel();
    canal.port1.onmessage = (ev) => {
      E.versao = String(ev.data || '');
      // só avisa se a página aberta ficou para trás (ao abrir o app já na versão nova, não há o que atualizar)
      if (trocou && VERSAO_PAGINA && E.versao && E.versao !== VERSAO_PAGINA) avisarVersaoNova();
      preencher();
    };
    sw.postMessage('versao', [canal.port2]);
  }
  const podeSW = 'serviceWorker' in nav && (raiz.location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(raiz.location.hostname));
  if (podeSW) {
    // a primeira vez que o service worker assume a página não é versão "nova"; as trocas seguintes são
    let tinha = !!nav.serviceWorker.controller;
    nav.serviceWorker.addEventListener('controllerchange', () => { perguntarVersao(tinha); tinha = true; });
    raiz.addEventListener('load', () => {
      nav.serviceWorker.register('/meu2027/sw.js', { scope: '/meu2027/', updateViaCache: 'none' }).then((reg) => {
        // abriu o app: confere já se saiu versão nova (sem esperar o navegador), para a cópia sem internet ficar em dia
        if (tinha) reg.update().catch(() => {});
        // o app instalado pode ficar dias aberto: ao voltar para ele, confere de novo
        raiz.document.addEventListener('visibilitychange', () => { if (raiz.document.visibilityState === 'visible') reg.update().catch(() => {}); });
      }).catch(() => { /* sem service worker o site funciona igual, só não abre sem internet */ });
      perguntarVersao();
    });
  }

  raiz.M27App = { instalar, preencher, get podeInstalar() { return !!E.oferta; }, get instalado() { return naJanelaDoApp(); }, get versao() { return E.versao; }, ios, android };
  if (raiz.document.readyState === 'loading') raiz.document.addEventListener('DOMContentLoaded', preencher); else preencher();
})(window);

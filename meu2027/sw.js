/* Meu 2027 — service worker: é o que deixa o app instalado abrir pelo ícone, rápido e mesmo sem internet.

   Guarda SÓ os arquivos do próprio app (página, estilos, scripts, ícones, fontes), que são iguais para todo mundo.
   Nunca guarda dado de ninguém: nada do Supabase (login, banco, fotos, estimativa por foto), nada do Google e
   nenhuma resposta de API. Esses pedidos nem passam por aqui: vão direto para a rede.

   Versão nova: VERSAO muda junto com o ?v= do index.html. O service worker novo baixa os arquivos da versão
   nova, assume no lugar do antigo e apaga os caches das versões anteriores. A página é sempre buscada na rede
   primeiro; a cópia guardada só aparece sem internet (ou com a rede travada), então ninguém fica preso numa
   versão velha. */
'use strict';
const VERSAO = '20270101-01';
const PREFIXO = 'm27-app-';
const CACHE = PREFIXO + VERSAO;
const BASE = '/meu2027/';
const PAGINAS = [BASE, BASE + 'privacidade.html'];
const ARQUIVOS = [
  ...PAGINAS, BASE + 'manifest.webmanifest', BASE + 'icone.svg', BASE + 'imagens/vovo-juju.webp',
  ...['app.css', 'calc.js', 'charts.js', 'nuvem.js', 'demo.js', 'pwa.js', 'app.js'].map((a) => `${BASE}${a}?v=${VERSAO}`),
  ...['Regular', 'Medium', 'SemiBold'].map((p) => `${BASE}fontes/montserrat-${p}.woff2`),
  ...['icone-192.png', 'icone-512.png', 'icone-maskable-192.png', 'icone-maskable-512.png', 'apple-touch-icon.png'].map((a) => `${BASE}icones/${a}`),
];
const NA_LISTA = new Set(ARQUIVOS);
const ESPERA_REDE_MS = 5000;

self.addEventListener('install', (ev) => {
  // cache: 'reload' pula o cache do navegador, para não guardar um arquivo velho com o nome da versão nova
  ev.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(ARQUIVOS.map((u) => new Request(u, { cache: 'reload', credentials: 'omit' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIXO) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// a página pergunta qual versão está guardada (aparece em Ajustes)
self.addEventListener('message', (ev) => {
  if (ev.data === 'versao' && ev.ports && ev.ports[0]) ev.ports[0].postMessage(VERSAO);
});

// a página: rede primeiro; sem internet (ou rede travada por mais de 5 s), a cópia desta versão
async function pagina(req, caminho) {
  const rede = fetch(req);
  try {
    return await Promise.race([rede, new Promise((_, falha) => setTimeout(() => falha(new Error('rede lenta')), ESPERA_REDE_MS))]);
  } catch (e) {
    const guardada = await caches.open(CACHE).then((c) => c.match(caminho === BASE + 'index.html' ? BASE : caminho));
    return guardada || rede;
  }
}

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Supabase (login, dados, fotos, IA), Google e o resto do site: não passam por aqui e nada é guardado
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  if (req.mode === 'navigate') {
    if (PAGINAS.includes(url.pathname) || url.pathname === BASE + 'index.html') ev.respondWith(pagina(req, url.pathname));
    return;
  }
  // só os arquivos da lista desta versão; qualquer outra coisa vai para a rede, sem guardar
  if (!NA_LISTA.has(url.pathname + url.search)) return;
  ev.respondWith(caches.open(CACHE).then((c) => c.match(url.pathname + url.search)).then((r) => r || fetch(req)));
});

// Botão "Atualizar" quando sai versão nova do app.
// - O service worker novo baixa e fica esperando (sw.js não chama skipWaiting na instalação).
// - Aparece um botão amarelo "Atualizar" no alto da tela. Ao tocar, a versão nova entra na hora.
// - Se a pessoa sair do app (segundo plano) sem tocar, a troca acontece sozinha,
//   a menos que haja texto digitado e ainda não salvo na tela.
// - Depois da troca aparece "App atualizado" em verde por 6 segundos.
// - iPhone demora a achar o service worker novo: por isso o app também compara a
//   versão do sw.js publicado (VERSAO ou CACHE_NAME) com a versão em uso.
// Para segurar a troca automática em outro caso, use window.__editando = true (e false depois).
// Este arquivo é igual nos três repositórios (Gestão e Operação, Gestão de Atuadores e App Operador).
(function () {
  if (!('serviceWorker' in navigator) || window.__botaoAtualizar) return;
  window.__botaoAtualizar = true;

  var sw = navigator.serviceWorker;
  var CHAVE_VISTA = 'app_versao_vista';
  var tinhaControle = !!sw.controller;
  var reg = null;
  var novaNoServidor = false;
  var recarregando = false;
  var pedido = false;
  var soRecarregar = false; // outra aba já trocou a versão: basta recarregar
  var versaoEmUso = null;
  var escondidoEm = 0;
  var tocados = [];
  var botao = null;

  // ---------- texto digitado e ainda não salvo ----------
  document.addEventListener('input', function (e) {
    var c = e.target;
    if (c && (c.tagName === 'INPUT' || c.tagName === 'TEXTAREA') && tocados.indexOf(c) < 0) tocados.push(c);
  }, true);

  function ocupado() {
    if (window.__editando) return true;
    tocados = tocados.filter(function (c) { return c.isConnected; });
    return tocados.some(function (c) {
      var tipo = (c.type || '').toLowerCase();
      if (tipo === 'checkbox' || tipo === 'radio' || tipo === 'range' || tipo === 'search') return false;
      return c.value !== '' && c.getClientRects().length > 0;
    });
  }

  // ---------- versão ----------
  function lerVersaoDoTexto(txt) {
    var m = /(?:VERSAO|CACHE_NAME)\s*=\s*['"]([^'"]+)['"]/.exec(txt || '');
    return m ? m[1] : null;
  }

  function perguntarVersao(alvo) {
    return new Promise(function (ok) {
      if (!alvo || typeof MessageChannel === 'undefined') return ok(null);
      var canal = new MessageChannel();
      var fim = setTimeout(function () { ok(null); }, 2000);
      canal.port1.onmessage = function (e) { clearTimeout(fim); ok(e.data || null); };
      try { alvo.postMessage({ type: 'VERSAO' }, [canal.port2]); } catch (err) { clearTimeout(fim); ok(null); }
    });
  }

  function conferirServidor() {
    if (!versaoEmUso || !reg) return;
    var url = (reg.active && reg.active.scriptURL) || 'sw.js';
    fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (txt) {
        var publicada = lerVersaoDoTexto(txt);
        if (publicada && publicada !== versaoEmUso) { novaNoServidor = true; mostrar(); }
      })
      .catch(function () { /* sem sinal: tenta depois */ });
  }

  function temEspera() { return !!(reg && reg.waiting && sw.controller); }
  function haVersaoNova() { return temEspera() || novaNoServidor; }

  function conferir() {
    if (reg) reg.update().catch(function () {});
    conferirServidor();
  }

  // ---------- troca ----------
  function recarregar() {
    if (recarregando) return;
    recarregando = true;
    location.reload();
  }

  // Espera o service worker novo terminar de baixar (até 10 s).
  function esperarNovo() {
    return new Promise(function (ok) {
      if (!reg) return ok(null);
      if (reg.waiting) return ok(reg.waiting);
      var fim = setTimeout(function () { ok(reg.waiting); }, 10000);
      function ver() { if (reg.waiting) { clearTimeout(fim); ok(reg.waiting); } }
      reg.addEventListener('updatefound', function () { if (reg.installing) reg.installing.addEventListener('statechange', ver); });
      if (reg.installing) reg.installing.addEventListener('statechange', ver);
      reg.update().catch(function () {});
    });
  }

  function atualizarAgora() {
    if (recarregando) return;
    if (soRecarregar) return recarregar();
    pedido = true;
    esperarNovo().then(function (novo) {
      if (novo && sw.controller) {
        novo.postMessage({ type: 'SKIP_WAITING' });
        setTimeout(recarregar, 3000); // reserva, se o controllerchange não chegar
      } else {
        recarregar();
      }
    });
  }

  function trocarSozinho() {
    if (temEspera() && !ocupado()) {
      pedido = true;
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
  }

  // ---------- botão ----------
  function estilos() {
    if (document.getElementById('aviso-atualizar-css')) return;
    var css = document.createElement('style');
    css.id = 'aviso-atualizar-css';
    css.textContent =
      '.aviso-atualizar{position:fixed;z-index:2147483000;left:50%;top:calc(env(safe-area-inset-top,0px) + 8px);' +
      'transform:translateX(-50%);display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 16px;white-space:nowrap;max-width:calc(100vw - 32px);box-sizing:border-box;' +
      'border:0;border-radius:999px;background:#f2a900;color:#0b2545;font:700 15px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;' +
      'cursor:pointer;box-shadow:0 4px 16px rgba(11,37,69,.25);-webkit-tap-highlight-color:transparent;' +
      'animation:aviso-entrar .3s ease-out,aviso-pulsar 2s ease-in-out .3s infinite}' +
      '.aviso-atualizar:disabled{opacity:.9;cursor:progress}' +
      '.aviso-atualizar svg{flex:none}' +
      '.aviso-atualizar .girando{animation:aviso-girar .9s linear infinite}' +
      '.aviso-atualizar.feito{background:#1b8a5a;color:#fff;cursor:default;animation:aviso-entrar .3s ease-out}' +
      '.aviso-atualizar span{overflow:hidden;text-overflow:ellipsis}' +
      '.aviso-atualizar small{font-weight:500;opacity:.85}' +
      '@keyframes aviso-entrar{from{transform:translate(-50%,-8px);opacity:0}to{transform:translateX(-50%);opacity:1}}' +
      '@keyframes aviso-pulsar{50%{box-shadow:0 0 0 6px rgba(242,169,0,.35),0 4px 16px rgba(11,37,69,.25)}}' +
      '@keyframes aviso-girar{to{transform:rotate(360deg)}}' +
      '@media (prefers-reduced-motion:reduce){.aviso-atualizar,.aviso-atualizar .girando{animation:none}}' +
      '@media print{.aviso-atualizar{display:none!important}}';
    document.head.appendChild(css);
  }

  var ICONE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" ' +
    'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function quandoPronto(f) {
    if (document.body) f(); else document.addEventListener('DOMContentLoaded', f);
  }

  function mostrar() {
    if (!haVersaoNova() || recarregando) return;
    quandoPronto(function () {
      if (botao && botao.isConnected && !botao.classList.contains('feito')) return;
      if (botao) botao.remove();
      estilos();
      botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'aviso-atualizar';
      botao.setAttribute('aria-live', 'polite');
      botao.title = 'Saiu uma versão nova do app. Toque para atualizar.';
      botao.innerHTML = ICONE + '<span>Atualizar</span>';
      botao.addEventListener('click', function () {
        if (ocupado() && !confirm('Há informações não salvas nesta tela. Atualizar agora vai perdê-las. Continuar?')) return;
        botao.disabled = true;
        botao.querySelector('svg').setAttribute('class', 'girando');
        botao.querySelector('span').textContent = 'Atualizando…';
        atualizarAgora();
      });
      document.body.appendChild(botao);
    });
  }

  function avisarQueAtualizou(versao) {
    var antes = null;
    try { antes = localStorage.getItem(CHAVE_VISTA); localStorage.setItem(CHAVE_VISTA, versao); } catch (e) { return; }
    if (!antes || antes === versao) return;
    quandoPronto(function () {
      if (botao) return;
      estilos();
      botao = document.createElement('div');
      botao.className = 'aviso-atualizar feito';
      botao.setAttribute('role', 'status');
      var span = document.createElement('span');
      span.textContent = '✓ App atualizado ';
      var peq = document.createElement('small');
      peq.textContent = 'v. ' + versao;
      span.appendChild(peq);
      botao.appendChild(span);
      var fechar = function () { if (botao && botao.classList.contains('feito')) { botao.remove(); botao = null; mostrar(); } };
      botao.addEventListener('click', fechar);
      document.body.appendChild(botao);
      setTimeout(fechar, 6000);
    });
  }

  // ---------- início ----------
  function vigiar(r) {
    if (!r || reg === r) return;
    reg = r;
    function seguir(novo) {
      if (novo) novo.addEventListener('statechange', function () { if (novo.state === 'installed') mostrar(); });
    }
    seguir(r.installing);
    r.addEventListener('updatefound', function () { seguir(r.installing); });
    mostrar();
  }

  sw.addEventListener('controllerchange', function () {
    // Primeiro acesso: o app acabou de ganhar o service worker, não há o que trocar.
    if (!tinhaControle) { tinhaControle = true; return; }
    if (pedido || document.visibilityState === 'hidden') recarregar();
    else { soRecarregar = true; novaNoServidor = true; mostrar(); }
  });

  // O registro é feito pelo próprio app; aqui só acompanha.
  sw.ready.then(function (r) {
    vigiar(r);
    perguntarVersao(sw.controller).then(function (v) {
      if (!v) return;
      versaoEmUso = v;
      avisarQueAtualizou(v);
      conferirServidor();
    });
  }).catch(function () {});

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      escondidoEm = Date.now();
      trocarSozinho();
    } else {
      // Se o celular congelou o app antes de trocar, troca ao voltar depois de 1 minuto fora.
      if (escondidoEm && Date.now() - escondidoEm > 60000) trocarSozinho();
      conferir();
    }
  });

  window.addEventListener('online', conferir);
  setInterval(function () { if (document.visibilityState === 'visible') conferir(); }, 10 * 60 * 1000);
})();

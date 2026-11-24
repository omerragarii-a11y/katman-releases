// Sıfır bağımlılıklı anlık açılış animasyonu: xterm / Three.js / app.js yüklenmeden ilk karede başlar.
(function () {
  function katmanLogoSvg(cls) {
    return `<svg class="${cls || 'ks-logo-svg'}" viewBox="0 0 96 100" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="ksTopGrad" x1="12" y1="6" x2="84" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#ecfad0"/>
          <stop offset="52%" stop-color="#d3ed94"/>
          <stop offset="100%" stop-color="#aad268"/>
        </linearGradient>
        <linearGradient id="ksMidGrad" x1="12" y1="26" x2="84" y2="74" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#b4d584"/>
          <stop offset="100%" stop-color="#80a457"/>
        </linearGradient>
        <linearGradient id="ksBotGrad" x1="12" y1="46" x2="84" y2="94" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#7c985a"/>
          <stop offset="100%" stop-color="#526a39"/>
        </linearGradient>
      </defs>
      <g class="ks-layer ks-layer-1">
        <polygon points="8,62 48,40 88,62 88,73 48,95 8,73" fill="url(#ksBotGrad)"/>
        <polygon points="8,62 48,40 88,62 48,84" fill="#779355" fill-opacity="0.45"/>
      </g>
      <g class="ks-layer ks-layer-2">
        <polygon points="8,43 48,21 88,43 88,54 48,76 8,54" fill="url(#ksMidGrad)"/>
        <polygon points="8,43 48,21 88,43 48,65" fill="#b4d585" fill-opacity="0.38"/>
      </g>
      <g class="ks-layer ks-layer-3">
        <polygon points="8,24 48,2 88,24 88,35 48,57 8,35" fill="url(#ksTopGrad)"/>
        <polyline points="10,24 48,4 86,24" stroke="#f5fee4" stroke-opacity="0.78" stroke-width="1.5" fill="none"/>
      </g>
    </svg>`;
  }

  function agariEmblemSvg() {
    return `<svg class="agari-mark-svg" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M18 3L32.5 31H26.2L18 14.8L9.8 31H3.5L18 3Z" fill="currentColor"/>
      <polygon points="12.2,24.4 23.8,24.4 25.8,28.4 10.2,28.4" fill="#d3ed94"/>
      <path d="M18 3L21.1 9.2L18 11.4L14.9 9.2L18 3Z" fill="#ecfad0"/>
    </svg>`;
  }

  function splashMarkupHtml() {
    var letters = 'Katman'.split('').map(function (ch, idx) {
      return '<span class="ks-char" data-idx="' + idx + '">' + ch + '</span>';
    }).join('');
    return '<div class="ks-bg" aria-hidden="true">'
      + '<div class="ks-grid"></div>'
      + '<div class="ks-glow"></div>'
      + '</div>'
      + '<div class="ks-stage">'
      + '<div class="ks-lockup">'
      + '<div class="ks-logo-wrap">' + katmanLogoSvg('ks-logo-svg') + '</div>'
      + '<div class="ks-divider" aria-hidden="true"></div>'
      + '<div class="ks-title-slot">'
      + '<div class="ks-title-main" aria-label="Katman">' + letters + '<span class="ks-caret" aria-hidden="true"></span></div>'
      + '<div class="ks-title-sub">AJAN OFİSİ</div>'
      + '</div>'
      + '</div>'
      + '<div class="ks-agari-wrap">'
      + '<div class="ks-agari-lockup">'
      + '<span class="ks-agari-emblem">' + agariEmblemSvg() + '</span>'
      + '<span class="ks-agari-stack">'
      + '<span class="ks-agari-primary">AGARI</span>'
      + '<span class="ks-agari-secondary">SOFTWARE</span>'
      + '</span>'
      + '</div>'
      + '<div class="ks-agari-rule" aria-hidden="true"></div>'
      + '</div>'
      + '</div>'
      + '<div class="ks-footer">'
      + '<span class="ks-credit">AGARI SOFTWARE</span>'
      + '<span class="ks-skip-hint">Atlamak için tıkla</span>'
      + '</div>';
  }

  function startSequence(el, opts) {
    var waitReady = Boolean(opts && opts.waitReady);
    var reduced = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var ready = !waitReady;
    var minElapsed = false;
    var dismissed = false;
    var timers = [];
    var doneResolvers = [];

    function resolveDone() {
      while (doneResolvers.length) {
        try { doneResolvers.shift()(); } catch (_) {}
      }
    }

    function clearTimers() {
      while (timers.length) clearTimeout(timers.pop());
      document.removeEventListener('keydown', onKey);
    }

    function dismiss() {
      if (dismissed) return;
      dismissed = true;
      clearTimers();
      el.classList.add('is-leaving');
      resolveDone();
      setTimeout(function () {
        if (el.isConnected) el.remove();
      }, reduced ? 120 : 480);
    }

    function tryFinish() {
      if (ready && minElapsed) dismiss();
    }

    function onKey(e) {
      if ((e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') && ready) {
        e.preventDefault();
        dismiss();
      }
    }

    el.addEventListener('click', function () {
      if (ready) dismiss();
    });
    document.addEventListener('keydown', onKey);

    var chars = Array.prototype.slice.call(el.querySelectorAll('.ks-char'));

    if (reduced) {
      el.classList.add('is-phase-logo', 'is-phase-agari', 'is-phase-lockup', 'is-typed', 'is-sub-in');
      chars.forEach(function (c) { c.classList.add('is-in'); });
      timers.push(setTimeout(function () { minElapsed = true; tryFinish(); }, 450));
    } else {
      // 1. Faz (0ms): Büyük logo ekranın tam ortasında katman katman açılır
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          el.classList.add('is-phase-logo');
        });
      });

      // 2. Faz (850ms): Büyük logonun altında özel fontlu AGARI SOFTWARE logosu belirir
      timers.push(setTimeout(function () {
        el.classList.add('is-phase-agari');
      }, 850));

      // 3. Faz (2250ms): Agari Software aşağı zarifçe iner, logo sola kayar
      timers.push(setTimeout(function () {
        el.classList.add('is-phase-lockup');
      }, 2250));

      // 3b. Faz (2520ms): Logo sola kayarken "Katman" harf harf klavyeden yazılıyormuş gibi sağa doğru açılır
      timers.push(setTimeout(function () {
        el.classList.add('is-typing');
        chars.forEach(function (ch, idx) {
          timers.push(setTimeout(function () {
            ch.classList.add('is-in');
          }, idx * 96));
        });
        // Son harf indikten hemen sonra "AJAN OFİSİ" alt başlığı belirir
        timers.push(setTimeout(function () {
          el.classList.add('is-sub-in');
        }, chars.length * 96 + 130));
        // İmleç 2 kez yanıp söndükten sonra sönümlenir
        timers.push(setTimeout(function () {
          el.classList.add('is-typed');
        }, chars.length * 96 + 560));
      }, 2520));

      // 4. Faz (3950ms): Uygulama hazırsa perde kalkar ve ofise girilir
      timers.push(setTimeout(function () {
        minElapsed = true;
        tryFinish();
      }, 3950));
    }

    // Emniyet tavanı: durum gelmese bile ekran asla takılı kalmaz
    timers.push(setTimeout(function () {
      ready = true;
      minElapsed = true;
      dismiss();
    }, 7500));

    return {
      ready: function () {
        ready = true;
        tryFinish();
      },
      dismiss: dismiss,
      whenExiting: function () {
        if (dismissed) return Promise.resolve();
        return new Promise(function (resolve) { doneResolvers.push(resolve); });
      }
    };
  }

  var api = {
    katmanLogoSvg: katmanLogoSvg,
    agariEmblemSvg: agariEmblemSvg,
    splashMarkupHtml: splashMarkupHtml,
    startSequence: startSequence,
    controller: null
  };

  window.__katmanSplash = api;

  var initial = document.getElementById('katmanSplash');
  if (initial) {
    initial.innerHTML = splashMarkupHtml();
    api.controller = startSequence(initial, { waitReady: true });
  }
})();

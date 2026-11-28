// Sağ alt köşe bildirim kartları: yeni feed olaylarında kısa ses + kendiliğinden kapanan kart.
const LIFE_MS = 6500;        // kart ekranda kalma süresi
const MAX_CARDS = 3;         // aynı anda en fazla kart
const SOUND_GAP_MS = 1500;   // art arda olaylarda sesi tekrar çalmadan önce bekleme
let audioCtx = null;
let lastSound = 0;

function chime(type) {
  const now = Date.now();
  if (now - lastSound < SOUND_GAP_MS) return;
  lastSound = now;
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    // Hata: inen iki ton; diğerleri: yükselen yumuşak iki ton
    const notes = type === 'error' ? [660, 440] : type === 'question' ? [587, 880] : [784, 1175];
    const t0 = audioCtx.currentTime;
    notes.forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const start = t0 + i * 0.12;
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.38);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + 0.4);
    });
  } catch { /* ses yoksa sessiz kart yeterli */ }
}

function host() {
  let el = document.getElementById('notifyPopups');
  if (!el) {
    el = document.createElement('div');
    el.id = 'notifyPopups';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Anlık bildirimler');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  return el;
}

function dismiss(card) {
  if (card.dataset.closing) return;
  card.dataset.closing = '1';
  clearTimeout(card._timer);
  card.classList.add('out');
  setTimeout(() => card.remove(), 220);
}

/**
 * @param {{ type: string, title: string, sub?: string, detail?: string, iconHtml?: string }} item
 * @param {() => void} [onOpen] karta tıklanınca
 */
function showCard(item, onOpen) {
  const root = host();
  const card = document.createElement('div');
  card.className = 'notify-pop ' + (item.type || 'done');
  card.innerHTML = '<div class="notify-pop-icon"></div><div class="notify-pop-text"><b></b><small></small><p></p></div>'
    + '<button type="button" class="notify-pop-close" aria-label="Bildirimi kapat" title="Kapat">×</button><i class="notify-pop-bar"></i>';
  card.querySelector('.notify-pop-icon').innerHTML = item.iconHtml || '';
  card.querySelector('b').textContent = item.title || 'Bildirim';
  card.querySelector('small').textContent = item.sub || '';
  card.querySelector('p').textContent = String(item.detail || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  card.style.setProperty('--life', LIFE_MS + 'ms');
  card.querySelector('.notify-pop-close').onclick = e => { e.stopPropagation(); dismiss(card) };
  card.onclick = () => { dismiss(card); onOpen?.() };
  // Fare üstündeyken süre durur, çıkınca baştan sayar
  const arm = () => { clearTimeout(card._timer); card._timer = setTimeout(() => dismiss(card), LIFE_MS) };
  card.onmouseenter = () => { clearTimeout(card._timer); card.classList.add('hold') };
  card.onmouseleave = () => {
    const bar = card.querySelector('.notify-pop-bar');
    bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = ''; // çubuğu baştan başlat
    card.classList.remove('hold'); arm();
  };
  root.appendChild(card);
  const live = [...root.querySelectorAll('.notify-pop:not(.out)')];
  live.slice(0, Math.max(0, live.length - MAX_CARDS)).forEach(dismiss);
  arm();
}

/**
 * Yeni olayları kart olarak gösterir; birden fazlaysa tek ses çalar.
 * @param {Array<{ type: string, title: string, sub?: string, detail?: string, iconHtml?: string }>} items
 * @param {() => void} [onOpen]
 */
export function notifyPopups(items, onOpen) {
  if (!items.length) return;
  const loudest = items.find(i => i.type === 'error') || items.find(i => i.type === 'question') || items[0];
  chime(loudest.type);
  items.slice(-MAX_CARDS).forEach(i => showCard(i, onOpen));
}

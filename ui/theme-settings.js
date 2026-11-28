import {icon} from './shared.js';
import {activeThemeId, DEFAULT_THEME, setTheme, THEMES} from './themes.js';

const groups = [['dark', 'Koyu temalar', 'moon'], ['light', 'Açık temalar', 'sun']];
const swatches = [['bg','Arka plan'], ['nav','Yan menü'], ['panel','Panel'], ['card','Kart / seçim'],
  ['line','Kenarlık'], ['ink','Ana metin'], ['muted','İkincil metin'], ['accent','Vurgu']];
let previewId;
let applying = false;

function sample(id) {
  const theme = THEMES[id];
  const colors = swatches.map(([key])=>`--sample-${key}:${theme[key]}`).join(';');
  const foreground = theme.mode === 'light' ? '#fff' : theme.nav;
  return `<div class="theme-sample" aria-hidden="true" style="${colors};--sample-on-accent:${foreground}">
    <aside class="theme-sample-nav">
      <strong>${icon('layers')} Katman</strong>
      <span>Ofis</span><span>Takımlar ve Ajanlar</span><b>Sohbetler</b><span>Terminal</span>
    </aside>
    <div class="theme-sample-work">
      <strong>Sohbetler</strong>
      <div class="theme-sample-tabs"><b>Normal Sohbet</b><span>Bireysel Ajan</span><span>Ekip Modu</span></div>
      <div class="theme-sample-chat">
        <div class="theme-sample-sessions"><b>Proje planı</b><span>Toplantı notları</span></div>
        <div class="theme-sample-thread">
          <b>Proje planı</b><p>Bugünkü öncelikleri sırala.</p>
          <div class="theme-sample-input"><span>Bir mesaj yaz…</span><b>Gönder</b></div>
        </div>
      </div>
    </div>
  </div>
  <dl class="theme-palette theme-sample-swatches" style="${colors}">
    ${swatches.map(([key,label])=>`<div><i style="--sample-swatch:var(--sample-${key})"></i><dt>${label}</dt><dd>${theme[key].toUpperCase()}</dd></div>`).join('')}
  </dl>`;
}

function options(mode, title, glyph, selected) {
  const items = Object.entries(THEMES).filter(([, theme])=>theme.mode === mode);
  return `<fieldset class="theme-options"><legend>${icon(glyph)} ${title}</legend>
    ${items.map(([id,theme])=>`<label class="theme-choice">
      <input type="radio" name="katman-theme-preview" value="${id}" ${id===selected?'checked':''}>
      <span class="theme-choice-sample" style="--choice-nav:${theme.nav};--choice-panel:${theme.panel};--choice-accent:${theme.accent}"></span>
      <span class="theme-choice-copy"><strong>${theme.name}${id===DEFAULT_THEME?' <small>Varsayılan</small>':''}</strong><span>${theme.description}</span></span>
    </label>`).join('')}
  </fieldset>`;
}

export function resetThemePreview() {
  previewId = undefined;
}

export function renderThemeSettings() {
  const active = activeThemeId();
  const selected = previewId || active;
  return `<section class="panel theme-settings" aria-labelledby="themeHeading">
    <header class="theme-heading"><div>
      <h2 id="themeHeading">Tema</h2><p>Bir tema seçerek önizle. Uyguladığında görünüm Katman genelinde değişir.</p>
    </div><span class="theme-active" data-theme-active aria-live="polite">Etkin tema · ${THEMES[active].name}</span></header>
    <div class="theme-settings-layout">
      <div class="theme-chooser">${groups.map(group=>options(...group,selected)).join('')}</div>
      <section class="theme-preview" aria-labelledby="themePreviewHeading">
        <div class="theme-preview-head"><div><p>Önizleme · Sohbetler</p><h3 id="themePreviewHeading" data-theme-preview-name>${THEMES[selected].name}</h3></div>
          <button type="button" class="theme-apply" data-tools="applyTheme" ${applying || selected===active?'disabled':''}>Temayı uygula</button>
        </div>
        <div data-theme-preview>${sample(selected)}</div>
      </section>
    </div>
  </section>`;
}

export function previewTheme(id, settings) {
  if (!Object.hasOwn(THEMES,id) || !settings) return;
  previewId = id;
  settings.querySelector('[data-theme-preview-name]').textContent = THEMES[id].name;
  settings.querySelector('[data-theme-preview]').innerHTML = sample(id);
  settings.querySelector('[data-tools="applyTheme"]').disabled = applying || id === activeThemeId();
}

export async function applyThemePreview(button) {
  if (!previewId || applying) return true;
  const id = previewId;
  applying = true;
  button.disabled = true;
  try {
    return await setTheme(id);
  } finally {
    applying = false;
    const settings = document.querySelector('.theme-settings');
    if (settings) {
      const active = activeThemeId();
      settings.querySelector('[data-theme-active]').textContent = `Etkin tema · ${THEMES[active].name}`;
      settings.querySelector('[data-tools="applyTheme"]').disabled = (previewId || active) === active;
    }
  }
}

// Hakkında sayfası: Agari Software ve Katman Ajan Ofisi mimari özeti.
import { esc, icon, btn, registry, mark } from './shared.js';
import { katmanLogoSvg, agariWordmarkHtml } from './splash.js';

const PILLARS = [
  {
    ico: 'users',
    title: 'Bireysel ve ekip orkestrasyonu',
    body: 'Tek bir sohbet penceresine sıkışmak yerine her yapay zeka modeline ayrı rol, yetki sınırı ve sorumluluk tanımlayın. İster doğrudan CLI oturumu açın, ister uzman bireysel ajanla derinleşin, ister lider-uzman-doğrulama akışıyla çalışan çoklu ajan takımları kurun.'
  },
  {
    ico: 'git-branch',
    title: 'İzole çalışma ve tam kontrol',
    body: 'Görevler izole Git çalışma ağaçlarında yürütülür; her araç çağrısı, değişen dosya, doğrulama adımı ve terminal çıktısı canlı olarak izlenir. Hangi motorun hangi MCP sunucusuna, beceriye veya eklentiye erişeceğini tek panelden belirlersiniz.'
  },
  {
    ico: 'brain',
    title: 'Kalıcı proje hafızası ve bağlam ölçümü',
    body: 'Mimari kararlar, ekip kuralları ve proje notları oturumlar arasında kaybolmaz. Hafıza Bahçıvanı şişen notları sıkıştırıp birleştirirken, Bağlam denetçisi gerçek token ve önbellek kullanımını anlık olarak takip eder.'
  },
  {
    ico: 'cpu',
    title: 'Çoklu motor özgürlüğü',
    body: 'Tek bir sağlayıcıya bağımlı kalmadan Claude Code, Codex, Antigravity ve OpenCode motorlarını aynı proje üzerinde birleştirin. Planlamayı bir modele, kodlamayı diğerine, inceleme ve doğrulamayı üçüncüsüne devredin.'
  }
];

export function aboutPage(s) {
  const version = s?.appVersion ? 'v' + s.appVersion : 'v1.5.3';
  const engineEntries = Object.entries(registry);
  const installed = engineEntries.filter(([k]) => s?.engines?.[k]?.installed);
  const installedNames = installed.length
    ? installed.map(([, r]) => r.name).join(', ')
    : 'Yerel CLI motorları bekleniyor';

  const enginePills = engineEntries.map(([k, r]) => {
    const ok = Boolean(s?.engines?.[k]?.installed);
    return `<span class="ab-eng-pill${ok ? ' is-on' : ''}">${mark(k)}<span>${esc(r.name)}</span><em>${ok ? 'Kurulu' : 'Pasif'}</em></span>`;
  }).join('');

  return `<div class="about-page">
    <section class="ab-hero">
      <div class="ab-hero-grid" aria-hidden="true"></div>
      <div class="ab-hero-top">
        <div class="ab-brand-lockup">
          <div class="ab-logo-box">${katmanLogoSvg('ab-logo-svg')}</div>
          <div class="ab-brand-copy">
            <div class="ab-brand-row">
              <h1>Katman</h1>
              <span class="ab-ver-pill mono">${esc(version)}</span>
            </div>
            <div class="ab-brand-kicker">AJAN OFİSİ · ÇOKLU YAPAY ZEKA ÇALIŞMA STÜDYOSU</div>
          </div>
        </div>
        <div class="ab-studio-badge">
          <span class="ab-studio-caption">GELİŞTİRİCİ</span>
          ${agariWordmarkHtml('badge')}
        </div>
      </div>
      <p class="ab-hero-lead">Tek bir sohbet penceresine tüm işi yığmak yerine, farklı yapay zeka modellerini tanımlı rollere sahip uzman ajanlara dönüştüren ve onları gerçek bir mühendislik ekibi gibi yönetmenizi sağlayan yerel masaüstü kontrol merkezi.</p>
    </section>

    <section class="ab-split">
      <article class="ab-panel ab-manifesto">
        <div class="eyebrow">FELSEFE VE ÇIKIŞ AMACI</div>
        <h2>Neden tek model değil, çoklu ajan ofisi?</h2>
        <p>Karmaşık yazılım projelerinde tüm analiz, mimari tasarım, uygulama, hata ayıklama ve kalite kontrol yükünü tek bir yapay zeka modeline ve tek bir sohbet bağlamına bırakmak kısa sürede bağlam kirlenmesine, odak kaybına ve tek noktadan darboğaza yol açar. Her modelin güçlü olduğu alan farklıdır; uzun ufuklu mimaride öne çıkan bir motorla hızlı yineleme veya derin kod incelemesinde öne çıkan motoru aynı iş akışında birleştirmek çok daha tutarlı sonuçlar üretir.</p>
        <p><strong>Katman</strong>, bu yaklaşımla <strong>Agari Software</strong> tarafından geliştirildi. Amaç, yapay zeka modellerini yalnızca soru-cevap veren izole pencereler olmaktan çıkarıp; her birini kendi rol yönergesi, yetki sınırı, çalışma belleği ve araç setiyle donatılmış birer <strong>yazılım ajanına</strong> dönüştürmektir.</p>
        <p>Geliştirici bu ortamda kodu tek başına yazdıran pasif bir izleyici değil; bireysel ajanlarla doğrudan çalışabilen, büyük işleri lider ve uzmanlardan oluşan ekiplere bölebilen, görev panosu, canlı 3B ofis görünümü, dosya diff denetimi ve kalıcı proje hafızasıyla tüm süreci yöneten <strong>teknik yönetmendir</strong>.</p>
      </article>

      <aside class="ab-panel ab-dossier">
        <div class="ab-dossier-brand">
          <span class="eyebrow">YAPIMCI STÜDYO</span>
          ${agariWordmarkHtml('card')}
          <p class="ab-dossier-note">Yerel öncelikli geliştirici araçları ve çoklu ajan orkestrasyon sistemleri.</p>
        </div>

        <dl class="ab-specs">
          <div><dt>Şirket</dt><dd>Agari Software</dd></div>
          <div><dt>Ürün</dt><dd>Katman · Ajan Ofisi</dd></div>
          <div><dt>Sürüm</dt><dd class="mono">${esc(version)}</dd></div>
          <div><dt>Çalışma modeli</dt><dd>Yerel masaüstü · Çoklu CLI ajan</dd></div>
          <div><dt>Aktif motorlar</dt><dd>${esc(installedNames)}</dd></div>
          <div><dt>Veri gizliliği</dt><dd>Proje hafızası ve oturumlar yerel diskte tutulur</dd></div>
        </dl>

        <div class="ab-dossier-actions">
          ${btn('replaySplash', 'Açılış animasyonunu izle', 'play', 'ab-replay-btn')}
        </div>
      </aside>
    </section>

    <section class="ab-section">
      <div class="ab-section-head">
        <div>
          <div class="eyebrow">MİMARİ TEMELLER</div>
          <h2>Kontrollü yapay zeka mühendisliği için tasarlandı</h2>
        </div>
        <div class="ab-eng-strip">${enginePills}</div>
      </div>
      <div class="ab-pillars">
        ${PILLARS.map(p => `<article class="ab-pillar">
          <div class="ab-pillar-ico">${icon(p.ico)}</div>
          <h3>${esc(p.title)}</h3>
          <p>${esc(p.body)}</p>
        </article>`).join('')}
      </div>
    </section>

    <footer class="ab-colophon">
      <span>© 2026 Agari Software · Katman Ajan Ofisi</span>
      <span class="mono">Yerel çalışma alanı · Çoklu ajan kontrol stüdyosu</span>
    </footer>
  </div>`;
}

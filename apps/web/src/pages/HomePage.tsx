import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useSession } from "../app/session";
import { Icon, type IconName } from "../components/Icon";
import { Page, Tile, useTitle } from "../components/ui";
import { LS } from "../lib/format";
import { DISCLAIMER } from "../lib/labels";
import { CONTACT, mailLink, PENDING_LINK, waLink } from "../lib/site";

const Step = ({ n, t, d }: { n: string; t: string; d: string }) => (
  <div className="glass card sm lp-step">
    <div className="stepn">{n}</div>
    <h3>{t}</h3>
    <p className="sub">{d}</p>
  </div>
);

/** Section heading: small label, title, one line of context. */
const Head = ({ eyebrow, title, sub }: { eyebrow: string; title: ReactNode; sub?: string }) => (
  <div className="lp-head">
    <span className="eyebrow">{eyebrow}</span>
    <h2>{title}</h2>
    {sub && <p className="sub">{sub}</p>}
  </div>
);

const Feature = ({ icon, t, d }: { icon: IconName; t: string; d: string }) => (
  <div className="glass card sm lp-feat">
    <span className="lp-ic">
      <Icon name={icon} size={22} />
    </span>
    <h3>{t}</h3>
    <p className="sub">{d}</p>
  </div>
);

const Ck = ({ children }: { children: ReactNode }) => (
  <li>
    <span className="lp-ck">
      <Icon name="check" size={14} />
    </span>
    <span>{children}</span>
  </li>
);

/** A static picture of a finished report, so a visitor sees what they get before signing up. */
function ReportPreview() {
  return (
    <div className="lp-preview" aria-hidden="true">
      <div className="glass lp-shot">
        <div className="lp-bar">
          <i />
          <i />
          <i />
          <span>ventra.web.id/missions/…</span>
        </div>
        <div className="lp-shot-body">
          <div className="lp-shot-main">
            <span className="chip warn">Perlu berhati-hati</span>
            <div className="lp-prod">iPhone 16 Plus 128GB Garansi Resmi</div>
            <div className="lp-meta">Toko Gawai Kita · Tokopedia · rating 4.9</div>
            <div className="lp-price">
              <div>
                <small>Harga iklan</small>
                <b>Rp18.132.000</b>
              </div>
              <div>
                <small>Harga pasar</small>
                <b>Rp17,2–19,7 jt</b>
              </div>
            </div>
            <div className="lp-range">
              <span className="lp-range-fill" />
              <span className="lp-range-dot" />
            </div>
            <ul className="lp-checks">
              <li className="ok">Pembayaran lewat sistem resmi platform</li>
              <li className="ok">Toko terdaftar dengan banyak penilaian</li>
              <li className="warn">Rating produk hanya dari 2 ulasan</li>
            </ul>
          </div>
          <div className="lp-shot-side">
            <small className="lp-side-t">Penawaran lain</small>
            <div className="lp-offer best">
              <span>Gerai Resmi Contoh</span>
              <b>Rp16.249.000</b>
              <em>Hemat Rp1,89 jt</em>
            </div>
            <div className="lp-offer">
              <span>Pusat Ponsel</span>
              <b>Rp18.716.000</b>
            </div>
            <div className="lp-offer">
              <span>Toko Gawai Kita</span>
              <b>Rp18.140.000</b>
            </div>
          </div>
        </div>
      </div>
      <div className="glass lp-float f1">
        <span className="lp-ic sm">
          <Icon name="spark" size={16} />
        </span>
        <div>
          <b>41 sumber diperiksa</b>
          <small>semua bisa diklik</small>
        </div>
      </div>
      <div className="glass lp-float f2">
        <span className="lp-ic sm ok">
          <Icon name="check" size={16} />
        </span>
        <div>
          <b>Menunggu persetujuan Anda</b>
          <small>AI tidak bertindak sendiri</small>
        </div>
      </div>
    </div>
  );
}

/** Hero form: paste an ad link, then (after sign-in) the Smart Purchase form opens with it filled in. */
function HeroCheck() {
  const { user } = useSession();
  const nav = useNavigate();
  const [link, setLink] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = link.trim();
    if (v) LS.set(PENDING_LINK, v);
    nav(user ? "/new/smart" : "/register");
  };
  return (
    <form className="glass lp-try" onSubmit={submit}>
      <Icon name="external" size={18} />
      <label className="sr" htmlFor="lp-link">
        Tautan iklan
      </label>
      <input id="lp-link" type="text" inputMode="url" autoComplete="off" placeholder="Tempel tautan iklan Tokopedia, Shopee, Lazada…" value={link} onChange={(e) => setLink(e.target.value)} />
      <button className="btn press" type="submit">
        Cek sekarang
        <Icon name="arrow" size={18} />
      </button>
    </form>
  );
}

const DEMO: [string, string][] = [
  ["Membaca iklan", "Produk, harga Rp18.132.000, toko, rating 4.9 dari 9 rb penilaian"],
  ["Mencari toko lain", "12 hasil diperiksa, 3 penawaran produk yang sama ditemukan"],
  ["Memeriksa penjual", "Jejak publik toko dan ulasan dibandingkan dari berbagai sumber"],
  ["Menyusun laporan", "Status risiko, harga pasar, dan saran sebelum membayar"],
];

/** A looping picture of the agent at work: each step turns from "working" to done, then the report is ready. */
function AgentDemo() {
  const [step, setStep] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setStep(DEMO.length);
    let t: ReturnType<typeof setInterval> | undefined;
    const io = new IntersectionObserver(([e]) => {
      clearInterval(t);
      if (e?.isIntersecting) t = setInterval(() => setStep((n) => (n >= DEMO.length + 2 ? 0 : n + 1)), 1300);
    });
    if (ref.current) io.observe(ref.current);
    return () => {
      clearInterval(t);
      io.disconnect();
    };
  }, []);
  return (
    <div className="glass lp-demo" ref={ref} aria-label="Contoh langkah agen AI">
      <div className="lp-demo-head">
        <span className="lp-pulse" />
        Agen AI VENTRA {step >= DEMO.length ? "selesai" : "sedang bekerja…"}
      </div>
      <ol className="lp-demo-steps">
        {DEMO.map(([t, d], i) => (
          <li key={t} className={i < step ? "done" : i === step ? "now" : ""}>
            <span className="lp-dot">{i < step ? <Icon name="check" size={13} /> : i + 1}</span>
            <div>
              <b>{t}</b>
              <small>{d}</small>
            </div>
          </li>
        ))}
      </ol>
      <div className={"lp-demo-done" + (step >= DEMO.length ? " on" : "")}>
        <span className="chip warn">Perlu berhati-hati</span>
        <span>Laporan siap · ada penawaran lebih murah Rp1,89 jt</span>
      </div>
    </div>
  );
}

/** Business Starter at a glance: the numbers it works out (illustration). */
function BusinessPreview() {
  const bars = [18, 34, 52, 71, 88, 100];
  return (
    <div className="glass lp-biz">
      <div className="lp-biz-text">
        <span className="chip info">Business Starter</span>
        <h3>Mau mulai jualan? Hitung dulu angkanya.</h3>
        <p className="sub">Ceritakan ide usaha Anda. Agen AI meriset peluang dan pemasok, lalu menghitung modal, margin, dan kapan modal kembali, lengkap dengan asumsi yang dipakai.</p>
        <ul className="lp-list">
          <Ck>Riset peluang dan pesaing</Ck>
          <Ck>Daftar pemasok yang bisa ditelusuri</Ck>
          <Ck>Hitungan modal, margin, dan titik impas</Ck>
        </ul>
        <Link className="btn ghost press" to="/contoh/bisnis">
          Lihat contoh Business Starter
          <Icon name="arrow" size={18} />
        </Link>
      </div>
      <div className="lp-biz-card" aria-hidden="true">
        <small className="lp-side-t">Contoh: kedai kopi susu rumahan</small>
        <div className="lp-kpis">
          <div>
            <small>Modal awal</small>
            <b>Rp6,5 jt</b>
          </div>
          <div>
            <small>Margin kotor</small>
            <b>42%</b>
          </div>
          <div>
            <small>Titik impas</small>
            <b>±5 bulan</b>
          </div>
        </div>
        <div className="lp-bars">
          {bars.map((h, i) => (
            <span key={i} style={{ height: h + "%" }}>
              <em>B{i + 1}</em>
            </span>
          ))}
        </div>
        <small className="lp-note">Ilustrasi. Angka sebenarnya dihitung dari riset untuk ide Anda.</small>
      </div>
    </div>
  );
}

/** Fades sections in as they scroll into view (skipped with reduced motion and in print). */
function useReveal() {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(".reveal"));
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
      els.forEach((e) => e.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }),
      { rootMargin: "0px 0px -8% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
}

/** "/#faq" from the top bar: scroll to the section once the page has drawn (after the router's jump to the top). */
function useHashScroll() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    return () => clearTimeout(t);
  }, [hash]);
}

/** FAQ as schema.org data, so search engines can show the answers. */
function useFaqSchema() {
  useEffect(() => {
    const s = document.createElement("script");
    s.type = "application/ld+json";
    s.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
    });
    document.head.appendChild(s);
    return () => s.remove();
  }, []);
}

const FAQ: [string, string][] = [
  [
    "Apa itu VENTRA?",
    "VENTRA adalah asisten riset berbasis agen AI. Anda mengirim tautan atau screenshot iklan, lalu VENTRA membaca iklannya, mencari penawaran yang sama di toko lain, memeriksa jejak publik penjual, dan menyusun laporan lengkap dengan sumbernya.",
  ],
  [
    "Apakah VENTRA bisa menjamin penjual aman?",
    "Tidak. VENTRA melaporkan apa yang ditunjukkan bukti publik pada saat pengecekan, lengkap dengan tingkat keyakinannya. Keputusan tetap di tangan Anda, dan kami selalu menyarankan memakai metode pembayaran yang terlindungi.",
  ],
  [
    "Iklan dari mana saja yang bisa dicek?",
    "Tautan produk dari Tokopedia, Shopee, Lazada, Blibli, dan toko online lain. Untuk iklan di media sosial atau chat, cukup kirim screenshot-nya.",
  ],
  [
    "Apakah AI akan bertransaksi atas nama saya?",
    "Tidak pernah. VENTRA hanya meneliti dan memberi usulan. Setiap tindakan penting baru dijalankan setelah Anda menekan tombol Setujui.",
  ],
  [
    "Berapa lama satu pengecekan?",
    "Umumnya beberapa menit, tergantung seberapa banyak sumber yang perlu diperiksa. Anda bisa melihat langkah agen AI secara langsung selama proses berjalan.",
  ],
  [
    "Apakah gratis?",
    "Ya. Paket Free memberi 5 misi per bulan tanpa kartu kredit. Paket Pro dan Tim tersedia untuk kebutuhan yang lebih banyak.",
  ],
  [
    "Bagaimana cara berlangganan Pro atau Tim?",
    "Pembayaran online segera hadir. Untuk saat ini, hubungi kami lewat WhatsApp atau email dan paket Anda akan diaktifkan secara manual.",
  ],
  ["Bagaimana cara menghubungi VENTRA?", `Kirim email ke ${CONTACT.email} atau WhatsApp ke ${CONTACT.phone}. Kami membalas pada jam kerja.`],
];

const COMPARE: [string, string, string][] = [
  ["Waktu yang dibutuhkan", "30–60 menit membuka banyak tab", "Beberapa menit, otomatis"],
  ["Perbandingan harga", "Cari manual satu per satu", "Toko lain dibandingkan otomatis"],
  ["Jejak penjual", "Mudah terlewat", "Diperiksa dari berbagai sumber publik"],
  ["Bukti", "Tersebar dan tidak tercatat", "Satu laporan, setiap klaim bersumber"],
  ["Hasil", "Tergantung firasat", "Status risiko + saran sebelum membayar"],
];

/** Landing page: what VENTRA is, how it works, why trust it, what it costs, then a clear next step. */
export function HomePage() {
  useTitle(null);
  const { user } = useSession();
  const start = user ? "/new/smart" : "/register";
  useReveal();
  useHashScroll();
  useFaqSchema();
  return (
    <Page>
      <section className="hero">
        <div className="orb" aria-hidden="true" />
        <span className="eyebrow">From Complexity to Clarity.</span>
        <h1>
          Cek penjualnya sebelum <span className="grad-text">membayar.</span>
        </h1>
        <p className="lead">
          Kirim tautan atau screenshot iklan. Agen AI VENTRA membaca iklan, mencari toko lain, dan memeriksa jejak penjual, lalu memberi laporan bersumber.
          Tindakan penting hanya dijalankan setelah Anda setujui.
        </p>
        <HeroCheck />
        <p className="lp-or">
          Punya screenshot dari media sosial? <Link to="/new/smart">Unggah screenshot</Link> · <Link to="/contoh">Lihat contoh laporan</Link>
        </p>
        <ul className="lp-trust">
          <li>
            <Icon name="check" size={16} /> Gratis 5 misi per bulan
          </li>
          <li>
            <Icon name="check" size={16} /> Tanpa kartu kredit
          </li>
          <li>
            <Icon name="check" size={16} /> Setiap klaim ada sumbernya
          </li>
        </ul>
      </section>

      <div className="reveal">
        <ReportPreview />
      </div>

      <section className="lp-platforms reveal">
        <p>Bisa membaca iklan dari</p>
        <div className="lp-logos">
          {["Tokopedia", "Shopee", "Lazada", "Blibli", "Toko online lain", "Screenshot media sosial"].map((p) => (
            <span key={p}>{p}</span>
          ))}
        </div>
      </section>

      <section className="lp-sec reveal">
        <Head
          eyebrow="Masalahnya"
          title={
            <>
              Belanja online itu cepat. <span className="grad-text">Tertipu juga.</span>
            </>
          }
          sub="Tanda bahaya sering terlihat jelas, tetapi baru disadari setelah uang terkirim."
        />
        <div className="grid3">
          <Feature icon="tag" t="Harga terlalu murah" d="Jauh di bawah harga pasar sering menjadi umpan. Tanpa pembanding, sulit tahu harga yang wajar." />
          <Feature icon="user" t="Penjual tanpa jejak" d="Toko baru, ulasan sedikit, atau akun yang tidak muncul di tempat lain. Informasi ini tersebar dan jarang dicek." />
          <Feature icon="ban" t="Diajak keluar platform" d="Transfer langsung atau pindah ke chat pribadi menghilangkan perlindungan pembeli dari marketplace." />
        </div>
      </section>

      <section className="lp-sec reveal" id="cara-kerja">
        <Head eyebrow="Cara kerja" title="Tiga langkah, beberapa menit." sub="Anda cukup mengirim iklannya. Sisanya dikerjakan agen AI, dan Anda yang memutuskan." />
        <div className="grid3">
          <Step n="1" t="Kirim iklannya" d="Tautan Tokopedia, Shopee, Lazada, Blibli, toko online lain, atau screenshot dari media sosial." />
          <Step n="2" t="Agen AI bekerja" d="AI memilih sendiri langkahnya: membaca iklan, mencari toko lain, memeriksa penjual. Setiap keputusan dan alasannya terlihat." />
          <Step n="3" t="Anda yang memutuskan" d="Laporan dengan sumber dan perbandingan harga. Usulan tindakan baru dijalankan setelah Anda menekan Setujui." />
        </div>
        <AgentDemo />
      </section>

      <section className="lp-sec reveal" id="fitur">
        <Head eyebrow="Fitur" title="Semua yang Anda perlukan sebelum checkout." />
        <div className="grid3">
          <Feature icon="upload" t="Baca iklan otomatis" d="Dari tautan atau screenshot: nama produk, harga, toko, rating, dan jumlah ulasan diambil langsung." />
          <Feature icon="refresh" t="Bandingkan harga" d="Mencari produk yang sama di toko lain dan menunjukkan mana yang lebih murah dengan penjual sebanding." />
          <Feature icon="shield" t="Periksa jejak penjual" d="Menelusuri sumber publik untuk melihat apakah penjual konsisten dan dapat dipercaya." />
          <Feature icon="list" t="Laporan bersumber" d="Setiap temuan disertai tautan sumbernya, jadi Anda bisa memeriksa sendiri." />
          <Feature icon="check" t="Anda yang menyetujui" d="AI mengusulkan, Anda yang memutuskan. Tidak ada tindakan penting tanpa persetujuan Anda." />
          <Feature icon="download" t="Simpan & ekspor PDF" d="Semua laporan tersimpan di riwayat dan bisa diekspor ke PDF untuk dibagikan." />
        </div>
      </section>

      <section className="lp-sec reveal" id="produk">
        <Head eyebrow="Produk" title="Dua cara memakai VENTRA." />
        <div className="grid2">
          <Tile
            to="/new/smart"
            icon="shield"
            label="Fitur utama"
            title="Beli dengan cerdas"
            desc="Periksa penjual, harga pasar, dan penawaran yang sama di toko lain sebelum Anda membayar."
            green
          />
          <Tile to="/new/business" icon="brief" label="Fitur tambahan" title="Business Starter" desc="Untuk calon penjual: riset peluang, pemasok, modal, margin, dan titik impas." />
        </div>
        <BusinessPreview />
      </section>

      <section className="lp-sec reveal">
        <Head eyebrow="Kenapa VENTRA" title="Lebih cepat dari mengecek sendiri." />
        <div className="glass lp-compare">
          <div className="lp-row lp-row-h">
            <span />
            <span>Cek sendiri</span>
            <span>
              <Icon name="spark" size={16} /> Dengan VENTRA
            </span>
          </div>
          {COMPARE.map(([k, a, b]) => (
            <div className="lp-row" key={k}>
              <span className="lp-k">{k}</span>
              <span className="lp-a">
                <Icon name="x" size={15} />
                {a}
              </span>
              <span className="lp-b">
                <Icon name="check" size={15} />
                {b}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="lp-sec lp-split reveal">
        <div>
          <Head eyebrow="Transparan" title="Dibangun untuk dipercaya." sub="Kami lebih memilih berkata belum tahu daripada menebak." />
          <ul className="lp-list">
            <Ck>Setiap klaim disertai sumber yang bisa Anda buka sendiri.</Ck>
            <Ck>Bila bukti kurang, laporan menyatakannya dengan jujur, bukan menebak.</Ck>
            <Ck>Langkah dan alasan agen AI terlihat dari awal sampai akhir.</Ck>
            <Ck>Kami tidak pernah meminta kata sandi akun marketplace Anda.</Ck>
          </ul>
          <Link className="btn ghost press" to="/privasi">
            Baca kebijakan privasi
          </Link>
        </div>
        <div className="glass card lp-quote">
          <Icon name="lock" size={26} />
          <p>
            "VENTRA melaporkan apa yang ditunjukkan bukti publik pada saat pengecekan, lengkap dengan tingkat keyakinannya. Keputusan akhir selalu di tangan Anda."
          </p>
          <small>Prinsip kerja VENTRA</small>
        </div>
      </section>

      <section className="lp-sec reveal" id="harga">
        <Head eyebrow="Harga" title="Mulai gratis, upgrade kapan saja." />
        <div className="lp-plans">
          <div className="glass lp-plan">
            <h3>Free</h3>
            <div className="lp-pr">
              Rp0<small>/bulan</small>
            </div>
            <p className="sub">5 misi per bulan untuk mencoba VENTRA.</p>
          </div>
          <div className="glass lp-plan pop">
            <h3>
              Pro <span className="chip info">Paling populer</span>
            </h3>
            <div className="lp-pr">
              Rp50.000<small>/bulan</small>
            </div>
            <p className="sub">50 misi per bulan untuk pembeli aktif dan pelaku usaha.</p>
          </div>
          <div className="glass lp-plan">
            <h3>Tim</h3>
            <div className="lp-pr">
              Rp100.000<small>/bulan</small>
            </div>
            <p className="sub">200 misi per bulan, hingga 5 anggota.</p>
          </div>
        </div>
        <p className="lp-paynote">
          <Icon name="clock" size={16} /> Pembayaran online segera hadir. Untuk Pro dan Tim, <a href={waLink("Halo Ventra, saya ingin berlangganan paket Pro/Tim.")} target="_blank" rel="noopener noreferrer">hubungi kami</a> dan paket diaktifkan manual.
        </p>
        <div className="row c">
          <Link className="btn ghost press" to="/pricing">
            Bandingkan semua paket
            <Icon name="arrow" size={18} />
          </Link>
        </div>
      </section>

      <section className="lp-sec lp-faq reveal" id="faq">
        <Head eyebrow="FAQ" title="Pertanyaan yang sering diajukan" />
        <div className="stack sm">
          {FAQ.map(([q, a]) => (
            <details className="more" key={q}>
              <summary>{q}</summary>
              <p className="sub">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="lp-sec reveal" id="kontak">
        <Head eyebrow="Kontak" title="Ada pertanyaan? Kami siap membantu." sub="Pertanyaan tentang laporan, paket, kerja sama, atau privasi data. Kami membalas pada jam kerja." />
        <div className="grid2 lp-contact">
          <a className="glass card sm lp-ct press" href={waLink()} target="_blank" rel="noopener noreferrer">
            <span className="lp-ic ok">
              <Icon name="chat" size={22} />
            </span>
            <div>
              <small>WhatsApp</small>
              <b>{CONTACT.phone}</b>
            </div>
            <Icon name="external" size={18} />
          </a>
          <a className="glass card sm lp-ct press" href={mailLink()}>
            <span className="lp-ic">
              <Icon name="mail" size={22} />
            </span>
            <div>
              <small>Email</small>
              <b>{CONTACT.email}</b>
            </div>
            <Icon name="external" size={18} />
          </a>
        </div>
      </section>

      <section className="glass lp-cta reveal">
        <div className="orb" aria-hidden="true" />
        <h2>Jangan bayar sebelum yakin.</h2>
        <p>Cek iklan pertama Anda sekarang. Gratis, tanpa kartu kredit.</p>
        <div className="row c">
          <Link className="btn press" to={start}>
            {user ? "Mulai pengecekan" : "Daftar gratis"}
            <Icon name="arrow" size={18} />
          </Link>
          <Link className="btn ghost press" to="/contoh">
            Lihat contoh laporan
          </Link>
        </div>
      </section>

      <p className="disclaimer">{DISCLAIMER}</p>
    </Page>
  );
}

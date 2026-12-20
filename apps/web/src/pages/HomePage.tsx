import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useSession } from "../app/session";
import { Icon, type IconName } from "../components/Icon";
import { useTitle } from "../components/ui";
import { LS } from "../lib/format";
import { DISCLAIMER } from "../lib/labels";
import { CONTACT, mailLink, PENDING_LINK } from "../lib/site";

/* ------------------------------------------------------------------ small parts */

const Head = ({ eyebrow, title, sub, left }: { eyebrow: string; title: ReactNode; sub?: string; left?: boolean }) => (
  <div className={"lp-head" + (left ? " left" : "")}>
    <span className="eyebrow">{eyebrow}</span>
    <h2>{title}</h2>
    {sub && <p className="sub">{sub}</p>}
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
      <input id="lp-link" type="text" inputMode="url" autoComplete="off" placeholder="Tempel tautan iklan di sini…" value={link} onChange={(e) => setLink(e.target.value)} />
      <button className="btn press" type="submit">
        Cek gratis
        <Icon name="arrow" size={18} />
      </button>
    </form>
  );
}

/** A number that counts up once it scrolls into view (shows the final value straight away with reduced motion). */
function CountUp({ to, delay = 0, ms = 1100, fmt = (n: number) => n.toLocaleString("id-ID") }: { to: number; delay?: number; ms?: number; fmt?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [n, setN] = useState(to);
  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    setN(0);
    let raf = 0;
    let t: ReturnType<typeof setTimeout> | undefined;
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      t = setTimeout(() => {
        const start = performance.now();
        const tick = (now: number) => {
          const p = Math.min(1, (now - start) / ms);
          setN(Math.round(to * (1 - Math.pow(1 - p, 3))));
          if (p < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      }, delay);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      clearTimeout(t);
      cancelAnimationFrame(raf);
    };
  }, [to, delay, ms]);
  return <span ref={ref}>{fmt(n)}</span>;
}

/** A static picture of a finished report, so a visitor sees what they get before signing up. */
function ReportPreview() {
  return (
    <div className="lp-preview reveal" aria-hidden="true">
      <div className="glass lp-shot">
        <div className="lp-bar">
          <i />
          <i />
          <i />
          <span>Laporan · Beli dengan cerdas</span>
        </div>
        <div className="lp-shot-body">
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
          <div className="lp-offer best">
            <div>
              <span>Gerai Resmi Contoh</span>
              <b>
                <CountUp to={16249000} delay={1350} ms={900} fmt={(n) => "Rp" + n.toLocaleString("id-ID")} />
              </b>
            </div>
            <em>Hemat Rp1,89 jt</em>
          </div>
        </div>
      </div>
      <div className="glass lp-float f1">
        <span className="lp-ic sm">
          <Icon name="spark" size={16} />
        </span>
        <div>
          <b>
            <CountUp to={41} delay={1600} /> sumber diperiksa
          </b>
          <small>semua bisa diklik</small>
        </div>
      </div>
      <div className="glass lp-float f2">
        <span className="lp-ic sm ok">
          <Icon name="check" size={16} />
        </span>
        <div>
          <b>Menunggu persetujuan</b>
          <small>AI tidak bertindak sendiri</small>
        </div>
      </div>
    </div>
  );
}

/* Feature cards: each carries a tiny picture of that part of the product. */

function MiniRead() {
  const rows: [string, string][] = [
    ["Produk", "iPhone 16 Plus 128GB"],
    ["Harga", "Rp18.132.000"],
    ["Toko", "Toko Gawai Kita"],
    ["Rating", "4.9 · 9 rb penilaian"],
  ];
  return (
    <div className="lp-mini" aria-hidden="true">
      {rows.map(([k, v], i) => (
        <div className="lp-mini-row" key={k} style={{ ["--i" as string]: i }}>
          <small>{k}</small>
          <b>{v}</b>
          <span className="lp-tag">terbaca</span>
        </div>
      ))}
    </div>
  );
}

function MiniCompare() {
  const rows: [string, string, number, boolean][] = [
    ["Gerai Resmi Contoh", "Rp16,25 jt", 72, true],
    ["Toko Gawai Kita", "Rp18,13 jt", 86, false],
    ["Pusat Ponsel", "Rp18,72 jt", 92, false],
  ];
  return (
    <div className="lp-mini" aria-hidden="true">
      {rows.map(([n, p, w, best], i) => (
        <div className={"lp-mini-bar" + (best ? " best" : "")} key={n} style={{ ["--i" as string]: i }}>
          <div>
            <small>{n}</small>
            <b>{p}</b>
          </div>
          <span className="lp-track">
            <span style={{ width: w + "%" }} />
          </span>
        </div>
      ))}
    </div>
  );
}

function MiniSeller() {
  return (
    <div className="lp-mini" aria-hidden="true">
      <div className="lp-mini-head">
        <b>Toko Gawai Kita</b>
        <span className="chip warn">Perlu dicek</span>
      </div>
      <ul className="lp-checks">
        <li className="ok">Terdaftar di Tokopedia</li>
        <li className="ok">Pembayaran lewat platform</li>
        <li className="warn">Jejak publik masih sedikit</li>
      </ul>
    </div>
  );
}

const FEATURES: [string, string, string, () => ReactNode][] = [
  ["violet", "Baca iklan otomatis", "Dari tautan atau screenshot: produk, harga, toko, dan rating diambil langsung.", MiniRead],
  ["mint", "Bandingkan harga", "Produk yang sama di toko lain dibandingkan, lengkap dengan selisih harganya.", MiniCompare],
  ["amber", "Periksa jejak penjual", "Sumber publik ditelusuri untuk melihat apakah penjual konsisten dan dapat dipercaya.", MiniSeller],
];

const EXTRAS: [IconName, string, string][] = [
  ["list", "Laporan bersumber", "Setiap temuan disertai tautan sumbernya."],
  ["check", "Anda yang menyetujui", "Tidak ada tindakan tanpa persetujuan Anda."],
  ["download", "Ekspor PDF", "Simpan dan bagikan laporan kapan saja."],
];

const DEMO: [string, string][] = [
  ["Membaca iklan", "Produk, harga, toko, dan rating terbaca"],
  ["Mencari toko lain", "12 hasil diperiksa, 3 penawaran sama ditemukan"],
  ["Memeriksa penjual", "Jejak publik dan ulasan dibandingkan"],
  ["Menyusun laporan", "Status risiko, harga pasar, dan saran"],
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
    <div className="lp-card lp-demo" ref={ref} aria-label="Contoh langkah agen AI">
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
        <span>Laporan siap · ada penawaran lebih murah</span>
      </div>
    </div>
  );
}

/** Business Starter numbers at a glance (illustration). */
function BizCard() {
  const bars = [18, 34, 52, 71, 88, 100];
  return (
    <div className="lp-card lp-biz-card" aria-hidden="true">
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
          <span key={i} style={{ height: h + "%", ["--i" as string]: i }}>
            <em>B{i + 1}</em>
          </span>
        ))}
      </div>
      <small className="lp-note">Ilustrasi. Angka sebenarnya dihitung dari riset untuk ide Anda.</small>
    </div>
  );
}

const COMPARE: [string, string, string][] = [
  ["Waktu", "30–60 menit membuka banyak tab", "Beberapa menit, otomatis"],
  ["Perbandingan harga", "Cari manual satu per satu", "Toko lain dibandingkan otomatis"],
  ["Jejak penjual", "Mudah terlewat", "Diperiksa dari berbagai sumber publik"],
  ["Bukti", "Tersebar, tidak tercatat", "Satu laporan, setiap klaim bersumber"],
  ["Bila data kurang", "Menebak", "Dinyatakan dengan jujur di laporan"],
];

const PLANS: [string, string, string, boolean][] = [
  ["Free", "Rp0", "5 misi per bulan untuk mencoba VENTRA.", false],
  ["Pro", "Rp50.000", "50 misi per bulan untuk pembeli aktif dan pelaku usaha.", true],
  ["Tim", "Rp100.000", "200 misi per bulan, hingga 5 anggota.", false],
];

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
  ["Apakah AI akan bertransaksi atas nama saya?", "Tidak pernah. VENTRA hanya meneliti dan memberi usulan. Setiap tindakan penting baru dijalankan setelah Anda menekan tombol Setujui."],
  ["Berapa lama satu pengecekan?", "Umumnya beberapa menit, tergantung banyaknya sumber yang perlu diperiksa. Anda bisa melihat langkah agen AI secara langsung selama proses berjalan."],
  ["Apakah gratis?", "Ya. Paket Free memberi 5 misi per bulan tanpa kartu kredit. Paket Pro dan Tim tersedia untuk kebutuhan yang lebih banyak."],
  ["Bagaimana cara berlangganan Pro atau Tim?", `Pembayaran online segera hadir. Untuk saat ini, kirim email ke ${CONTACT.email} dan paket Anda akan diaktifkan secara manual.`],
];

/* ------------------------------------------------------------------ page behaviour */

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

/** FAQ as schema.org data, so search engines can show the answers; body class for landing-only styling. */
function usePageSetup() {
  useEffect(() => {
    const s = document.createElement("script");
    s.type = "application/ld+json";
    s.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
    });
    document.head.appendChild(s);
    document.body.classList.add("home");
    return () => {
      s.remove();
      document.body.classList.remove("home");
    };
  }, []);
}

/* ------------------------------------------------------------------ page */

/** Landing page: what VENTRA is, how it works, why trust it, what it costs, then a clear next step. */
export function HomePage() {
  useTitle(null);
  const { user } = useSession();
  useReveal();
  useHashScroll();
  usePageSetup();
  return (
    <div className="lp">
      {/* hero */}
      <section className="lp-hero">
        <div className="orb" aria-hidden="true" />
        <div className="lp-hero-text">
          <span className="eyebrow">Agen AI untuk belanja online yang lebih aman</span>
          <h1>
            Cek penjualnya <br className="lp-br" />
            sebelum <span className="grad-text">membayar.</span>
          </h1>
          <p className="lead">Kirim tautan atau screenshot iklan. VENTRA membaca iklan, membandingkan harga di toko lain, dan memeriksa jejak penjual, lalu memberi laporan bersumber dalam hitungan menit.</p>
          <HeroCheck />
          <p className="lp-or">
            Punya screenshot? <Link to="/new/smart">Unggah di sini</Link> · <Link to="/contoh">Lihat contoh laporan</Link>
          </p>
          <ul className="lp-trust">
            <li>
              <Icon name="check" size={16} /> Gratis 5 misi/bulan
            </li>
            <li>
              <Icon name="check" size={16} /> Tanpa kartu kredit
            </li>
            <li>
              <Icon name="check" size={16} /> Setiap klaim bersumber
            </li>
          </ul>
        </div>
        <ReportPreview />
      </section>

      <section className="lp-platforms">
        <p>Bisa membaca iklan dari</p>
        <div className="lp-logos">
          {["Tokopedia", "Shopee", "Lazada", "Blibli", "Toko online lain", "Screenshot media sosial"].map((p) => (
            <span key={p}>{p}</span>
          ))}
        </div>
      </section>

      {/* everything below sits on one calm panel */}
      <div className="lp-panel">
        <div className="lp-inner">
          <section className="lp-sec reveal" id="fitur">
            <Head eyebrow="Fitur" title="Semua yang perlu dicek, dalam satu laporan." sub="Tiga pemeriksaan utama yang biasanya memakan waktu lama, dikerjakan otomatis oleh agen AI." />
            <div className="lp-feats">
              {FEATURES.map(([tone, t, d, Mini]) => (
                <div className={"lp-feat " + tone} key={t}>
                  <h3>{t}</h3>
                  <p>{d}</p>
                  <Mini />
                </div>
              ))}
            </div>
            <div className="lp-extras">
              {EXTRAS.map(([ic, t, d]) => (
                <div key={t}>
                  <span className="lp-ic">
                    <Icon name={ic} size={20} />
                  </span>
                  <div>
                    <b>{t}</b>
                    <small>{d}</small>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="lp-sec lp-row reveal" id="cara-kerja">
            <AgentDemo />
            <div className="lp-row-text">
              <Head left eyebrow="Cara kerja" title="Agen AI yang menunjukkan setiap langkahnya." />
              <ol className="lp-steps">
                <li>
                  <span>1</span>
                  <div>
                    <b>Kirim iklannya</b>
                    <small>Tautan marketplace, toko online, atau screenshot dari media sosial.</small>
                  </div>
                </li>
                <li>
                  <span>2</span>
                  <div>
                    <b>Agen AI bekerja</b>
                    <small>Membaca iklan, mencari toko lain, memeriksa penjual. Setiap keputusan dan alasannya terlihat.</small>
                  </div>
                </li>
                <li>
                  <span>3</span>
                  <div>
                    <b>Anda yang memutuskan</b>
                    <small>Laporan bersumber dengan perbandingan harga. Usulan tindakan baru dijalankan setelah Anda setujui.</small>
                  </div>
                </li>
              </ol>
              <Link className="btn ghost press" to="/contoh">
                Lihat contoh laporan
                <Icon name="arrow" size={18} />
              </Link>
            </div>
          </section>

          <section className="lp-sec lp-row rev reveal" id="bisnis">
            <div className="lp-row-text">
              <Head left eyebrow="Business Starter" title="Mau mulai jualan? Hitung dulu angkanya." />
              <p className="sub">Ceritakan ide usaha Anda. Agen AI meriset peluang dan pemasok, lalu menghitung modal, margin, dan kapan modal kembali, lengkap dengan asumsi yang dipakai.</p>
              <ul className="lp-list">
                <Ck>Riset peluang dan pesaing</Ck>
                <Ck>Daftar pemasok yang bisa ditelusuri</Ck>
                <Ck>Hitungan modal, margin, dan titik impas</Ck>
              </ul>
              <div className="row">
                <Link className="btn press" to="/new/business">
                  Coba Business Starter
                  <Icon name="arrow" size={18} />
                </Link>
                <Link className="btn ghost press" to="/contoh/bisnis">
                  Lihat contoh
                </Link>
              </div>
            </div>
            <BizCard />
          </section>

          <section className="lp-sec reveal">
            <Head eyebrow="Kenapa VENTRA" title="Lebih cepat, lebih lengkap, lebih jujur." />
            <div className="lp-card lp-compare">
              <div className="lp-crow lp-crow-h">
                <span />
                <span>Cek sendiri</span>
                <span>
                  <Icon name="spark" size={16} /> Dengan VENTRA
                </span>
              </div>
              {COMPARE.map(([k, a, b]) => (
                <div className="lp-crow" key={k}>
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

          <section className="lp-sec reveal" id="harga">
            <Head eyebrow="Harga" title="Mulai gratis, upgrade kapan saja." sub="Harga dalam Rupiah per bulan, sudah termasuk pajak." />
            <div className="lp-plans">
              {PLANS.map(([n, p, d, pop]) => (
                <div className={"lp-card lp-plan" + (pop ? " pop" : "")} key={n}>
                  <h3>
                    {n} {pop && <span className="chip info">Paling populer</span>}
                  </h3>
                  <div className="lp-pr">
                    {p}
                    <small>/bulan</small>
                  </div>
                  <p className="sub">{d}</p>
                </div>
              ))}
            </div>
            <p className="lp-paynote">
              Pembayaran online segera hadir. Untuk Pro dan Tim, <a href={mailLink("Aktivasi paket Pro/Tim")}>kirim email</a> dan paket diaktifkan manual.
            </p>
            <div className="row c">
              <Link className="btn ghost press" to="/pricing">
                Bandingkan semua paket
                <Icon name="arrow" size={18} />
              </Link>
            </div>
          </section>

          <section className="lp-sec lp-faq reveal" id="faq">
            <div className="lp-faq-side">
              <Head left eyebrow="FAQ" title="Pertanyaan yang sering diajukan" />
              <p className="sub">
                Tidak menemukan jawabannya? <a href={mailLink()}>Kirim email ke kami</a>.
              </p>
            </div>
            <div className="lp-faq-list">
              {FAQ.map(([q, a]) => (
                <details className="more" key={q}>
                  <summary>{q}</summary>
                  <p className="sub">{a}</p>
                </details>
              ))}
            </div>
          </section>

          <section className="lp-band reveal">
            <div className="lp-band-text">
              <h2>Jangan bayar sebelum yakin.</h2>
              <p>Cek iklan pertama Anda sekarang. Gratis, tanpa kartu kredit.</p>
              <Link className="btn press lp-band-btn" to={user ? "/new/smart" : "/register"}>
                {user ? "Mulai pengecekan" : "Daftar gratis"}
                <Icon name="arrow" size={18} />
              </Link>
            </div>
            <div className="lp-band-art" aria-hidden="true">
              <div className="lp-band-card a">
                <span className="chip ok">Lebih murah ditemukan</span>
                <b>Rp16.249.000</b>
                <small>Hemat Rp1,89 jt</small>
              </div>
              <div className="lp-band-card b">
                <span className="lp-pulse" />
                <b>Laporan siap</b>
                <small>41 sumber diperiksa</small>
              </div>
            </div>
          </section>

          <section className="lp-connect reveal" id="kontak">
            <h2>
              Mari <span className="grad-text">terhubung.</span>
            </h2>
            <div className="lp-connect-side">
              <p className="sub">Pertanyaan tentang laporan, paket, kerja sama, atau privasi data? Kami membalas pada jam kerja.</p>
              <a className="btn press" href={mailLink()}>
                <Icon name="mail" size={18} />
                {CONTACT.email}
              </a>
            </div>
          </section>

          <p className="lp-disclaimer">{DISCLAIMER}</p>
        </div>
      </div>
    </div>
  );
}

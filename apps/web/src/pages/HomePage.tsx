import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useSession } from "../app/session";
import { Icon, type IconName } from "../components/Icon";
import { useTitle } from "../components/ui";
import { LS } from "../lib/format";
import { useLang, useT } from "../lib/i18n";
import { DISCLAIMER } from "../lib/labels";
import { CONTACT, mailLink, PENDING_LINK } from "../lib/site";

/** Indonesian and English side by side: [id, en]. */
type P = [string, string];

const DISCLAIMER_EN =
  "VENTRA reports what public evidence shows at the time of the check. VENTRA cannot guarantee that a particular seller or transaction is safe. Use a protected payment method.";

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
  const t = useT();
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
        {t("Tautan iklan", "Ad link")}
      </label>
      <input
        id="lp-link"
        type="text"
        inputMode="url"
        autoComplete="off"
        placeholder={t("Tempel tautan iklan di sini…", "Paste an ad link here…")}
        value={link}
        onChange={(e) => setLink(e.target.value)}
      />
      <button className="btn press" type="submit">
        {t("Cek gratis", "Check free")}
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

const rupiah = (n: number) => "Rp" + n.toLocaleString("id-ID");

/** A static picture of a finished report, so a visitor sees what they get before signing up. */
function ReportPreview() {
  const t = useT();
  return (
    <div className="lp-preview reveal" aria-hidden="true">
      <div className="glass lp-shot">
        <div className="lp-bar">
          <i />
          <i />
          <i />
          <span>{t("Laporan · Beli dengan cerdas", "Report · Smart Purchase")}</span>
        </div>
        <div className="lp-shot-body">
          <span className="chip warn">{t("Perlu berhati-hati", "Use caution")}</span>
          <div className="lp-prod">{t("iPhone 16 Plus 128GB Garansi Resmi", "iPhone 16 Plus 128GB Official Warranty")}</div>
          <div className="lp-meta">Toko Gawai Kita · Tokopedia · rating 4.9</div>
          <div className="lp-price">
            <div>
              <small>{t("Harga iklan", "Listed price")}</small>
              <b>Rp18.132.000</b>
            </div>
            <div>
              <small>{t("Harga pasar", "Market price")}</small>
              <b>{t("Rp17,2–19,7 jt", "Rp17.2–19.7M")}</b>
            </div>
          </div>
          <div className="lp-range">
            <span className="lp-range-fill" />
            <span className="lp-range-dot" />
          </div>
          <ul className="lp-checks">
            <li className="ok">{t("Pembayaran lewat sistem resmi platform", "Payment through the platform's official system")}</li>
            <li className="ok">{t("Toko terdaftar dengan banyak penilaian", "Registered store with many reviews")}</li>
            <li className="warn">{t("Rating produk hanya dari 2 ulasan", "Product rating from only 2 reviews")}</li>
          </ul>
          <div className="lp-offer best">
            <div>
              <span>{t("Gerai Resmi Contoh", "Sample Official Store")}</span>
              <b>
                <CountUp to={16249000} delay={1350} ms={900} fmt={rupiah} />
              </b>
            </div>
            <em>{t("Hemat Rp1,89 jt", "Save Rp1.89M")}</em>
          </div>
        </div>
      </div>
      <div className="glass lp-float f1">
        <span className="lp-ic sm">
          <Icon name="spark" size={16} />
        </span>
        <div>
          <b>
            <CountUp to={41} delay={1600} /> {t("sumber diperiksa", "sources checked")}
          </b>
          <small>{t("semua bisa diklik", "all clickable")}</small>
        </div>
      </div>
      <div className="glass lp-float f2">
        <span className="lp-ic sm ok">
          <Icon name="check" size={16} />
        </span>
        <div>
          <b>{t("Menunggu persetujuan", "Awaiting approval")}</b>
          <small>{t("AI tidak bertindak sendiri", "The AI never acts on its own")}</small>
        </div>
      </div>
    </div>
  );
}

/* Feature cards: each carries a tiny picture of that part of the product. */

function MiniRead() {
  const t = useT();
  const rows: [P, string][] = [
    [["Produk", "Product"], "iPhone 16 Plus 128GB"],
    [["Harga", "Price"], "Rp18.132.000"],
    [["Toko", "Store"], "Toko Gawai Kita"],
    [["Rating", "Rating"], t("4.9 · 9 rb penilaian", "4.9 · 9K reviews")],
  ];
  return (
    <div className="lp-mini" aria-hidden="true">
      {rows.map(([k, v], i) => (
        <div className="lp-mini-row" key={k[0]} style={{ ["--i" as string]: i }}>
          <small>{t(...k)}</small>
          <b>{v}</b>
          <span className="lp-tag">{t("terbaca", "read")}</span>
        </div>
      ))}
    </div>
  );
}

function MiniCompare() {
  const t = useT();
  const rows: [P, P, number, boolean][] = [
    [["Gerai Resmi Contoh", "Sample Official Store"], ["Rp16,25 jt", "Rp16.25M"], 72, true],
    [["Toko Gawai Kita", "Toko Gawai Kita"], ["Rp18,13 jt", "Rp18.13M"], 86, false],
    [["Pusat Ponsel", "Pusat Ponsel"], ["Rp18,72 jt", "Rp18.72M"], 92, false],
  ];
  return (
    <div className="lp-mini" aria-hidden="true">
      {rows.map(([n, p, w, best], i) => (
        <div className={"lp-mini-bar" + (best ? " best" : "")} key={n[0]} style={{ ["--i" as string]: i }}>
          <div>
            <small>{t(...n)}</small>
            <b>{t(...p)}</b>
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
  const t = useT();
  return (
    <div className="lp-mini" aria-hidden="true">
      <div className="lp-mini-head">
        <b>Toko Gawai Kita</b>
        <span className="chip warn">{t("Perlu dicek", "Check needed")}</span>
      </div>
      <ul className="lp-checks">
        <li className="ok">{t("Terdaftar di Tokopedia", "Registered on Tokopedia")}</li>
        <li className="ok">{t("Pembayaran lewat platform", "Payment through the platform")}</li>
        <li className="warn">{t("Jejak publik masih sedikit", "Little public footprint so far")}</li>
      </ul>
    </div>
  );
}

const FEATURES: [string, P, P, () => ReactNode][] = [
  [
    "violet",
    ["Baca iklan otomatis", "Reads the ad for you"],
    ["Dari tautan atau screenshot: produk, harga, toko, dan rating diambil langsung.", "From a link or a screenshot: product, price, store, and rating are picked up directly."],
    MiniRead,
  ],
  [
    "mint",
    ["Bandingkan harga", "Compares prices"],
    ["Produk yang sama di toko lain dibandingkan, lengkap dengan selisih harganya.", "The same product at other stores is compared, with the price difference spelled out."],
    MiniCompare,
  ],
  [
    "amber",
    ["Periksa jejak penjual", "Checks the seller's track record"],
    ["Sumber publik ditelusuri untuk melihat apakah penjual konsisten dan dapat dipercaya.", "Public sources are traced to see whether the seller is consistent and trustworthy."],
    MiniSeller,
  ],
];

const EXTRAS: [IconName, P, P][] = [
  ["list", ["Laporan bersumber", "Sourced reports"], ["Setiap temuan disertai tautan sumbernya.", "Every finding comes with a link to its source."]],
  ["check", ["Anda yang menyetujui", "You approve"], ["Tidak ada tindakan tanpa persetujuan Anda.", "Nothing happens without your approval."]],
  ["download", ["Ekspor PDF", "PDF export"], ["Simpan dan bagikan laporan kapan saja.", "Save and share reports any time."]],
];

const DEMO: [P, P][] = [
  [["Membaca iklan", "Reading the ad"], ["Produk, harga, toko, dan rating terbaca", "Product, price, store, and rating read"]],
  [["Mencari toko lain", "Searching other stores"], ["12 hasil diperiksa, 3 penawaran sama ditemukan", "12 results checked, 3 matching offers found"]],
  [["Memeriksa penjual", "Checking the seller"], ["Jejak publik dan ulasan dibandingkan", "Public footprint and reviews compared"]],
  [["Menyusun laporan", "Writing the report"], ["Status risiko, harga pasar, dan saran", "Risk status, market price, and advice"]],
];

/** A looping picture of the agent at work: each step turns from "working" to done, then the report is ready. */
function AgentDemo() {
  const t = useT();
  const [step, setStep] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setStep(DEMO.length);
    let tm: ReturnType<typeof setInterval> | undefined;
    const io = new IntersectionObserver(([e]) => {
      clearInterval(tm);
      if (e?.isIntersecting) tm = setInterval(() => setStep((n) => (n >= DEMO.length + 2 ? 0 : n + 1)), 1300);
    });
    if (ref.current) io.observe(ref.current);
    return () => {
      clearInterval(tm);
      io.disconnect();
    };
  }, []);
  const done = step >= DEMO.length;
  return (
    <div className="lp-card lp-demo" ref={ref} aria-label={t("Contoh langkah agen AI", "Example of the AI agent's steps")}>
      <div className="lp-demo-head">
        <span className="lp-pulse" />
        {done ? t("Agen AI VENTRA selesai", "VENTRA's AI agent is done") : t("Agen AI VENTRA sedang bekerja…", "VENTRA's AI agent is working…")}
      </div>
      <ol className="lp-demo-steps">
        {DEMO.map(([title, d], i) => (
          <li key={title[0]} className={i < step ? "done" : i === step ? "now" : ""}>
            <span className="lp-dot">{i < step ? <Icon name="check" size={13} /> : i + 1}</span>
            <div>
              <b>{t(...title)}</b>
              <small>{t(...d)}</small>
            </div>
          </li>
        ))}
      </ol>
      <div className={"lp-demo-done" + (done ? " on" : "")}>
        <span className="chip warn">{t("Perlu berhati-hati", "Use caution")}</span>
        <span>{t("Laporan siap · ada penawaran lebih murah", "Report ready · a cheaper offer exists")}</span>
      </div>
    </div>
  );
}

/** Business Starter numbers at a glance (illustration). */
function BizCard() {
  const t = useT();
  const bars = [18, 34, 52, 71, 88, 100];
  return (
    <div className="lp-card lp-biz-card" aria-hidden="true">
      <small className="lp-side-t">{t("Contoh: kedai kopi susu rumahan", "Example: a home-based milk coffee stall")}</small>
      <div className="lp-kpis">
        <div>
          <small>{t("Modal awal", "Starting capital")}</small>
          <b>{t("Rp6,5 jt", "Rp6.5M")}</b>
        </div>
        <div>
          <small>{t("Margin kotor", "Gross margin")}</small>
          <b>42%</b>
        </div>
        <div>
          <small>{t("Titik impas", "Break-even")}</small>
          <b>{t("±5 bulan", "±5 months")}</b>
        </div>
      </div>
      <div className="lp-bars">
        {bars.map((h, i) => (
          <span key={i} style={{ height: h + "%", ["--i" as string]: i }}>
            <em>{t("B", "M") + (i + 1)}</em>
          </span>
        ))}
      </div>
      <small className="lp-note">{t("Ilustrasi. Angka sebenarnya dihitung dari riset untuk ide Anda.", "Illustration. Real figures are calculated from research on your idea.")}</small>
    </div>
  );
}

const COMPARE: [P, P, P][] = [
  [["Waktu", "Time"], ["30–60 menit membuka banyak tab", "30–60 minutes across many tabs"], ["Beberapa menit, otomatis", "A few minutes, automatic"]],
  [["Perbandingan harga", "Price comparison"], ["Cari manual satu per satu", "Search one store at a time"], ["Toko lain dibandingkan otomatis", "Other stores compared automatically"]],
  [["Jejak penjual", "Seller track record"], ["Mudah terlewat", "Easy to miss"], ["Diperiksa dari berbagai sumber publik", "Checked across many public sources"]],
  [["Bukti", "Evidence"], ["Tersebar, tidak tercatat", "Scattered, not recorded"], ["Satu laporan, setiap klaim bersumber", "One report, every claim sourced"]],
  [["Bila data kurang", "When data is thin"], ["Menebak", "Guesswork"], ["Dinyatakan dengan jujur di laporan", "Stated honestly in the report"]],
];

const PLANS: [string, string, P, boolean][] = [
  ["Free", "Rp0", ["5 misi per bulan untuk mencoba VENTRA.", "5 missions a month to try VENTRA."], false],
  ["Pro", "Rp50.000", ["50 misi per bulan untuk pembeli aktif dan pelaku usaha.", "50 missions a month for active buyers and business owners."], true],
  ["Tim", "Rp100.000", ["200 misi per bulan, hingga 5 anggota.", "200 missions a month, up to 5 members."], false],
];

const FAQ: [P, P][] = [
  [
    ["Apa itu VENTRA?", "What is VENTRA?"],
    [
      "VENTRA adalah asisten riset berbasis agen AI. Anda mengirim tautan atau screenshot iklan, lalu VENTRA membaca iklannya, mencari penawaran yang sama di toko lain, memeriksa jejak publik penjual, dan menyusun laporan lengkap dengan sumbernya.",
      "VENTRA is a research assistant powered by an AI agent. You send an ad link or screenshot; VENTRA reads the ad, looks for the same offer at other stores, checks the seller's public footprint, and writes a report with its sources.",
    ],
  ],
  [
    ["Apakah VENTRA bisa menjamin penjual aman?", "Can VENTRA guarantee a seller is safe?"],
    [
      "Tidak. VENTRA melaporkan apa yang ditunjukkan bukti publik pada saat pengecekan, lengkap dengan tingkat keyakinannya. Keputusan tetap di tangan Anda, dan kami selalu menyarankan memakai metode pembayaran yang terlindungi.",
      "No. VENTRA reports what public evidence shows at the time of the check, with how confident it is. The decision stays yours, and we always recommend a protected payment method.",
    ],
  ],
  [
    ["Iklan dari mana saja yang bisa dicek?", "Which ads can be checked?"],
    [
      "Tautan produk dari Tokopedia, Shopee, Lazada, Blibli, dan toko online lain. Untuk iklan di media sosial atau chat, cukup kirim screenshot-nya.",
      "Product links from Tokopedia, Shopee, Lazada, Blibli, and other online stores. For ads on social media or in chats, just send a screenshot.",
    ],
  ],
  [
    ["Apakah AI akan bertransaksi atas nama saya?", "Will the AI make transactions on my behalf?"],
    [
      "Tidak pernah. VENTRA hanya meneliti dan memberi usulan. Setiap tindakan penting baru dijalankan setelah Anda menekan tombol Setujui.",
      "Never. VENTRA only researches and suggests. Any important action runs only after you press Approve.",
    ],
  ],
  [
    ["Berapa lama satu pengecekan?", "How long does a check take?"],
    [
      "Umumnya beberapa menit, tergantung banyaknya sumber yang perlu diperiksa. Anda bisa melihat langkah agen AI secara langsung selama proses berjalan.",
      "Usually a few minutes, depending on how many sources need checking. You can watch the AI agent's steps live while it works.",
    ],
  ],
  [
    ["Apakah gratis?", "Is it free?"],
    [
      "Ya. Paket Free memberi 5 misi per bulan tanpa kartu kredit. Paket Pro dan Tim tersedia untuk kebutuhan yang lebih banyak.",
      "Yes. The Free plan gives 5 missions a month with no credit card. Pro and Team plans are there when you need more.",
    ],
  ],
  [
    ["Bagaimana cara berlangganan Pro atau Tim?", "How do I subscribe to Pro or Team?"],
    [
      `Pembayaran online segera hadir. Untuk saat ini, kirim email ke ${CONTACT.email} dan paket Anda akan diaktifkan secara manual.`,
      `Online payment is coming soon. For now, email ${CONTACT.email} and your plan will be activated manually.`,
    ],
  ],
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

/** FAQ as schema.org data (in the interface language), so search engines can show the answers; body class for landing-only styling. */
function usePageSetup() {
  const { lang } = useLang();
  useEffect(() => {
    document.body.classList.add("home");
    return () => document.body.classList.remove("home");
  }, []);
  useEffect(() => {
    const k = lang === "en" ? 1 : 0;
    const s = document.createElement("script");
    s.type = "application/ld+json";
    s.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      inLanguage: lang,
      mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q[k], acceptedAnswer: { "@type": "Answer", text: a[k] } })),
    });
    document.head.appendChild(s);
    return () => s.remove();
  }, [lang]);
}

/* ------------------------------------------------------------------ page */

/** Landing page: what VENTRA is, how it works, why trust it, what it costs, then a clear next step. */
export function HomePage() {
  useTitle(null);
  const { user } = useSession();
  const t = useT();
  useReveal();
  useHashScroll();
  usePageSetup();
  return (
    <div className="lp">
      {/* hero */}
      <section className="lp-hero">
        <div className="orb" aria-hidden="true" />
        <div className="lp-hero-text">
          <span className="eyebrow">{t("Agen AI untuk belanja online yang lebih aman", "An AI agent for safer online shopping")}</span>
          <h1>
            {t("Cek penjualnya", "Check the seller")} <br className="lp-br" />
            {t("sebelum", "before you")} <span className="grad-text">{t("membayar.", "pay.")}</span>
          </h1>
          <p className="lead">
            {t(
              "Kirim tautan atau screenshot iklan. VENTRA membaca iklan, membandingkan harga di toko lain, dan memeriksa jejak penjual, lalu memberi laporan bersumber dalam hitungan menit.",
              "Send an ad link or screenshot. VENTRA reads the ad, compares prices at other stores, and checks the seller's track record, then gives you a sourced report in minutes.",
            )}
          </p>
          <HeroCheck />
          <p className="lp-or">
            {t("Punya screenshot?", "Have a screenshot?")} <Link to="/new/smart">{t("Unggah di sini", "Upload it here")}</Link> ·{" "}
            <Link to="/contoh">{t("Lihat contoh laporan", "See a sample report")}</Link>
          </p>
          <ul className="lp-trust">
            <li>
              <Icon name="check" size={16} /> {t("Gratis 5 misi/bulan", "5 free missions/month")}
            </li>
            <li>
              <Icon name="check" size={16} /> {t("Tanpa kartu kredit", "No credit card")}
            </li>
            <li>
              <Icon name="check" size={16} /> {t("Setiap klaim bersumber", "Every claim sourced")}
            </li>
          </ul>
        </div>
        <ReportPreview />
      </section>

      <section className="lp-platforms">
        <p>{t("Bisa membaca iklan dari", "Reads ads from")}</p>
        <div className="lp-logos">
          {(["Tokopedia", "Shopee", "Lazada", "Blibli"] as string[]).concat(t(["Toko online lain", "Screenshot media sosial"], ["Other online stores", "Social media screenshots"])).map((p) => (
            <span key={p}>{p}</span>
          ))}
        </div>
      </section>

      {/* everything below sits on one calm panel */}
      <div className="lp-panel">
        <div className="lp-inner">
          <section className="lp-sec reveal" id="fitur">
            <Head
              eyebrow={t("Fitur", "Features")}
              title={t("Semua yang perlu dicek, dalam satu laporan.", "Everything worth checking, in one report.")}
              sub={t("Tiga pemeriksaan utama yang biasanya memakan waktu lama, dikerjakan otomatis oleh agen AI.", "Three key checks that usually take ages, done automatically by an AI agent.")}
            />
            <div className="lp-feats">
              {FEATURES.map(([tone, title, d, Mini]) => (
                <div className={"lp-feat " + tone} key={tone}>
                  <h3>{t(...title)}</h3>
                  <p>{t(...d)}</p>
                  <Mini />
                </div>
              ))}
            </div>
            <div className="lp-extras">
              {EXTRAS.map(([ic, title, d]) => (
                <div key={ic}>
                  <span className="lp-ic">
                    <Icon name={ic} size={20} />
                  </span>
                  <div>
                    <b>{t(...title)}</b>
                    <small>{t(...d)}</small>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="lp-sec lp-row reveal" id="cara-kerja">
            <AgentDemo />
            <div className="lp-row-text">
              <Head left eyebrow={t("Cara kerja", "How it works")} title={t("Agen AI yang menunjukkan setiap langkahnya.", "An AI agent that shows every step.")} />
              <ol className="lp-steps">
                <li>
                  <span>1</span>
                  <div>
                    <b>{t("Kirim iklannya", "Send the ad")}</b>
                    <small>{t("Tautan marketplace, toko online, atau screenshot dari media sosial.", "A marketplace or online store link, or a screenshot from social media.")}</small>
                  </div>
                </li>
                <li>
                  <span>2</span>
                  <div>
                    <b>{t("Agen AI bekerja", "The AI agent gets to work")}</b>
                    <small>
                      {t(
                        "Membaca iklan, mencari toko lain, memeriksa penjual. Setiap keputusan dan alasannya terlihat.",
                        "It reads the ad, searches other stores, and checks the seller. Every decision and its reason is visible.",
                      )}
                    </small>
                  </div>
                </li>
                <li>
                  <span>3</span>
                  <div>
                    <b>{t("Anda yang memutuskan", "You decide")}</b>
                    <small>
                      {t(
                        "Laporan bersumber dengan perbandingan harga. Usulan tindakan baru dijalankan setelah Anda setujui.",
                        "A sourced report with price comparisons. Suggested actions run only after you approve them.",
                      )}
                    </small>
                  </div>
                </li>
              </ol>
              <Link className="btn ghost press" to="/contoh">
                {t("Lihat contoh laporan", "See a sample report")}
                <Icon name="arrow" size={18} />
              </Link>
            </div>
          </section>

          <section className="lp-sec lp-row rev reveal" id="bisnis">
            <div className="lp-row-text">
              <Head left eyebrow="Business Starter" title={t("Mau mulai jualan? Hitung dulu angkanya.", "Starting a business? Run the numbers first.")} />
              <p className="sub">
                {t(
                  "Ceritakan ide usaha Anda. Agen AI meriset peluang dan pemasok, lalu menghitung modal, margin, dan kapan modal kembali, lengkap dengan asumsi yang dipakai.",
                  "Describe your business idea. The AI agent researches the opportunity and suppliers, then works out capital, margin, and payback time, with every assumption shown.",
                )}
              </p>
              <ul className="lp-list">
                <Ck>{t("Riset peluang dan pesaing", "Opportunity and competitor research")}</Ck>
                <Ck>{t("Daftar pemasok yang bisa ditelusuri", "A traceable list of suppliers")}</Ck>
                <Ck>{t("Hitungan modal, margin, dan titik impas", "Capital, margin, and break-even figures")}</Ck>
              </ul>
              <div className="row">
                <Link className="btn press" to="/new/business">
                  {t("Coba Business Starter", "Try Business Starter")}
                  <Icon name="arrow" size={18} />
                </Link>
                <Link className="btn ghost press" to="/contoh/bisnis">
                  {t("Lihat contoh", "See an example")}
                </Link>
              </div>
            </div>
            <BizCard />
          </section>

          <section className="lp-sec reveal">
            <Head eyebrow={t("Kenapa VENTRA", "Why VENTRA")} title={t("Lebih cepat, lebih lengkap, lebih jujur.", "Faster, more thorough, more honest.")} />
            <div className="lp-card lp-compare">
              <div className="lp-crow lp-crow-h">
                <span />
                <span>{t("Cek sendiri", "Checking yourself")}</span>
                <span>
                  <Icon name="spark" size={16} /> {t("Dengan VENTRA", "With VENTRA")}
                </span>
              </div>
              {COMPARE.map(([k, a, b]) => (
                <div className="lp-crow" key={k[0]}>
                  <span className="lp-k">{t(...k)}</span>
                  <span className="lp-a">
                    <Icon name="x" size={15} />
                    {t(...a)}
                  </span>
                  <span className="lp-b">
                    <Icon name="check" size={15} />
                    {t(...b)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="lp-sec reveal" id="harga">
            <Head
              eyebrow={t("Harga", "Pricing")}
              title={t("Mulai gratis, upgrade kapan saja.", "Start free, upgrade any time.")}
              sub={t("Harga dalam Rupiah per bulan, sudah termasuk pajak.", "Prices in Indonesian Rupiah per month, tax included.")}
            />
            <div className="lp-plans">
              {PLANS.map(([n, p, d, pop]) => (
                <div className={"lp-card lp-plan" + (pop ? " pop" : "")} key={n}>
                  <h3>
                    {n === "Tim" ? t("Tim", "Team") : n} {pop && <span className="chip info">{t("Paling populer", "Most popular")}</span>}
                  </h3>
                  <div className="lp-pr">
                    {p}
                    <small>{t("/bulan", "/month")}</small>
                  </div>
                  <p className="sub">{t(...d)}</p>
                </div>
              ))}
            </div>
            <p className="lp-paynote">
              {t("Pembayaran online segera hadir. Untuk Pro dan Tim, ", "Online payment is coming soon. For Pro and Team, ")}
              <a href={mailLink(t("Aktivasi paket Pro/Tim", "Pro/Team plan activation"))}>{t("kirim email", "send an email")}</a>
              {t(" dan paket diaktifkan manual.", " and the plan is activated manually.")}
            </p>
            <div className="row c">
              <Link className="btn ghost press" to="/pricing">
                {t("Bandingkan semua paket", "Compare all plans")}
                <Icon name="arrow" size={18} />
              </Link>
            </div>
          </section>

          <section className="lp-sec lp-faq reveal" id="faq">
            <div className="lp-faq-side">
              <Head left eyebrow="FAQ" title={t("Pertanyaan yang sering diajukan", "Frequently asked questions")} />
              <p className="sub">
                {t("Tidak menemukan jawabannya?", "Can't find your answer?")} <a href={mailLink(t("Pertanyaan tentang Ventra", "A question about Ventra"))}>{t("Kirim email ke kami", "Email us")}</a>.
              </p>
            </div>
            <div className="lp-faq-list">
              {FAQ.map(([q, a]) => (
                <details className="more" key={q[0]}>
                  <summary>{t(...q)}</summary>
                  <p className="sub">{t(...a)}</p>
                </details>
              ))}
            </div>
          </section>

          <section className="lp-band reveal">
            <div className="lp-band-text">
              <h2>{t("Jangan bayar sebelum yakin.", "Don't pay until you're sure.")}</h2>
              <p>{t("Cek iklan pertama Anda sekarang. Gratis, tanpa kartu kredit.", "Check your first ad now. Free, no credit card.")}</p>
              <Link className="btn press lp-band-btn" to={user ? "/new/smart" : "/register"}>
                {user ? t("Mulai pengecekan", "Start a check") : t("Daftar gratis", "Sign up free")}
                <Icon name="arrow" size={18} />
              </Link>
            </div>
            <div className="lp-band-art" aria-hidden="true">
              <div className="lp-band-card a">
                <span className="chip ok">{t("Lebih murah ditemukan", "Cheaper offer found")}</span>
                <b>Rp16.249.000</b>
                <small>{t("Hemat Rp1,89 jt", "Save Rp1.89M")}</small>
              </div>
              <div className="lp-band-card b">
                <span className="lp-pulse" />
                <b>{t("Laporan siap", "Report ready")}</b>
                <small>{t("41 sumber diperiksa", "41 sources checked")}</small>
              </div>
            </div>
          </section>

          <section className="lp-connect reveal" id="kontak">
            <h2>
              {t("Mari", "Let's")} <span className="grad-text">{t("terhubung.", "connect.")}</span>
            </h2>
            <div className="lp-connect-side">
              <p className="sub">
                {t(
                  "Pertanyaan tentang laporan, paket, kerja sama, atau privasi data? Kami membalas pada jam kerja.",
                  "Questions about reports, plans, partnerships, or data privacy? We reply during business hours.",
                )}
              </p>
              <a className="btn press" href={mailLink(t("Pertanyaan tentang Ventra", "A question about Ventra"))}>
                <Icon name="mail" size={18} />
                {CONTACT.email}
              </a>
            </div>
          </section>

          <p className="lp-disclaimer">{t(DISCLAIMER, DISCLAIMER_EN)}</p>
        </div>
      </div>
    </div>
  );
}

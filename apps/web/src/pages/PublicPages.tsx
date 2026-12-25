/** Onboarding, sample reports, legal pages, 404. */
import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { asFailure, post, type ApiFailure } from "../api/client";
import type { Report, User } from "../api/types";
import { homeFor, useSession } from "../app/session";
import { Brand, Icon, Mark, type IconName } from "../components/Icon";
import { Chip, ErrBox, Loading, Page, useTitle } from "../components/ui";
import { useBusinessForm, useSmartForm, useStartMission } from "../features/missions";
import { AgentTrail } from "../features/progress";
import { ReportView } from "../features/report";
import { CONTACT } from "../lib/site";
import { cx } from "../lib/format";
import { useLang, useT } from "../lib/i18n";

// ---- onboarding (new accounts only) -------------------------------------------------------------------------------
/** 1) welcome  2) pick a goal  3) fill in that goal's form right here and start the first mission. */
export function OnboardingPage() {
  const t = useT();
  useTitle(t("Selamat datang", "Welcome"));
  const { user, setUser } = useSession();
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState<string | null>(user && ["business", "smart"].includes(user.goal ?? "") ? user.goal : null);
  const [goalSaved, setGoalSaved] = useState(user?.goal === "business" || user?.goal === "smart");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiFailure | null>(null);
  // both forms live here, so typed text and chosen screenshots survive "Kembali"
  const forms = { business: useBusinessForm(), smart: useSmartForm() };
  const starter = useStartMission();
  const markOnboarded = async (g: string | null) => {
    const updatedUser = (await post<{ user: User }>("/account/onboarding", { goal: g })).user;
    setUser(updatedUser);
    return updatedUser;
  };

  async function finish(g: string | null) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const updatedUser = await markOnboarded(g);
      nav(homeFor(updatedUser));
    } catch (e) {
      setBusy(false);
      setErr(asFailure(e));
    }
  }
  async function launch() {
    if (busy || !goal || !goalSaved) return;
    setBusy(true);
    await starter.start(
      goal === "business" ? forms.business : forms.smart,
      async () => { await markOnboarded(goal); },
      goal === "smart" ? "/dashboard/ads" : "/dashboard",
    );
    setBusy(false);
  }

  async function chooseGoal(key: string) {
    setGoal(key);
    setGoalSaved(false);
    setBusy(true);
    setErr(null);
    try {
      const saved = await post<{ user: User }>("/account/onboarding/goal", { goal: key === "explore" ? null : key });
      setUser(saved.user);
      setGoalSaved(true);
    } catch (e) {
      setErr(asFailure(e));
    } finally {
      setBusy(false);
    }
  }

  const choice = (key: string, ic: IconName, title: string, desc: string) => (
    <button type="button" className={cx("choice", goal === key && "on")} role="radio" aria-checked={goal === key} disabled={busy} onClick={() => void chooseGoal(key)}>
      <span className="ic">
        <Icon name={ic} size={24} />
      </span>
      <span>
        <strong>{title}</strong>
        <div className="sub">{desc}</div>
      </span>
      <span className="ck">{goal === key && <Icon name="check" size={14} />}</span>
    </button>
  );
  const how = (n: string, text: string) => (
    <li>
      <span className="stepn">{n}</span>
      <span>{text}</span>
    </li>
  );
  const steps: (() => ReactNode)[] = [
    () => (
      <>
        <div className="onb-hero">
          <Mark />
        </div>
        <div className="tagline">From Complexity to Clarity.</div>
        <h1>{t("Selamat datang di Ventra", "Welcome to Ventra")}</h1>
        <p className="sub">
          {t(
            "Ventra mengubah informasi yang rumit menjadi keputusan yang jelas, terukur, dan bisa ditelusuri sumbernya.",
            "Ventra turns complicated information into clear, measurable decisions you can trace back to their sources.",
          )}
        </p>
        <ul className="how compact">
          {how("1", t("Ceritakan kebutuhan Anda", "Tell us what you need"))}
          {how("2", t("Ventra meriset dan menghitung", "Ventra researches and calculates"))}
          {how("3", t("Terima laporan bersumber", "Get a sourced report"))}
        </ul>
      </>
    ),
    () => (
      <>
        <h1>{t("Mulai dari apa?", "Where would you like to start?")}</h1>
        <p className="sub">{t("Pilih fitur yang ingin Anda gunakan. Dashboard dan menu akan disesuaikan dengan pilihan ini.", "Choose the feature you want to use. Your dashboard and navigation will match your choice.")}</p>
        <div className="choices" role="radiogroup" aria-label={t("Tujuan utama", "Main goal")}>
          {choice("business", "brief", t("Mulai bisnis baru", "Start a new business"), t("Riset peluang, pemasok, modal, dan titik impas.", "Research opportunities, suppliers, capital and break-even."))}
          {choice("smart", "shield", t("Cek iklan sebelum membayar", "Check an ad before paying"), t("Unggah screenshot atau tempel tautan. Ventra membantu mengecek risiko.", "Upload a screenshot or paste a link. Ventra helps check the risk."))}
          {choice("explore", "home", t("Lihat-lihat dulu", "Just look around"), t("Langsung ke beranda, isi nanti saja.", "Go straight to the home page, fill this in later."))}
        </div>
      </>
    ),
    () =>
      goal === "business" ? (
        <>
          <div>
            <Chip cls="info">Business Starter</Chip>
          </div>
          <h1>{t("Ceritakan tujuan bisnis Anda", "Tell us your business goal")}</h1>
          <p className="sub">{t("Kami meriset peluang, memeriksa pemasok, dan menghitung modal Anda.", "We research opportunities, check suppliers and work out your capital.")}</p>
          <div className="fields">{forms.business.node}</div>
        </>
      ) : (
        <>
          <div>
            <Chip cls="ok">{t("Beli dengan cerdas", "Smart Purchase")}</Chip>
          </div>
          <h1>{t("Apakah iklan ini aman?", "Is this ad safe?")}</h1>
          <p className="sub">{t("Paling mudah: ambil screenshot iklan. Ventra membantu mengecek penjual dan mencari pilihan yang lebih aman.", "Easiest: take a screenshot of the ad. Ventra helps check the seller and find safer options.")}</p>
          <div className="fields">{forms.smart.node}</div>
        </>
      ),
  ];

  let next: ReactNode;
  if (step === 0) {
    next = (
      <button className="btn press" type="button" onClick={() => setStep(1)}>
        {t("Lanjut", "Next")}
        <Icon name="arrow" size={18} />
      </button>
    );
  } else if (step === 1) {
    next =
      goal === "explore" ? (
        <button className="btn press" type="button" disabled={busy} onClick={() => finish(null)}>
          {t("Ke beranda", "Go to home")}
          <Icon name="arrow" size={18} />
        </button>
      ) : (
        <button className="btn press" type="button" disabled={!goal || !goalSaved || busy} onClick={() => setStep(2)}>
          {t("Lanjut", "Next")}
          <Icon name="arrow" size={18} />
        </button>
      );
  } else {
    next = (
      <button className="btn press" type="button" disabled={busy || starter.busy} onClick={launch}>
        {goal === "business" ? t("Mulai riset", "Start research") : t("Cek apakah aman", "Check if it is safe")}
        <Icon name="arrow" size={18} />
      </button>
    );
  }

  return (
    <div className="page enter">
      <div className="glass onb">
        <div className="onb-top">
          <Brand to="/onboarding" />
          <div className="onb-dots" role="img" aria-label={t(`Langkah ${step + 1} dari ${steps.length}`, `Step ${step + 1} of ${steps.length}`)}>
            {steps.map((_, i) => (
              <i key={i} className={i === step ? "on" : ""} />
            ))}
          </div>
          <button className="onb-skip" type="button" disabled={busy} onClick={() => finish(goal === "explore" ? null : goal)}>
            {t("Lewati", "Skip")}
          </button>
        </div>
        <div className="onb-body">
          <div className="onb-inner">{steps[step]!()}</div>
        </div>
        <div aria-live="polite">
          <ErrBox e={err ?? starter.err} />
        </div>
        {step === 2 && (
          <p className="sub onb-note" data-small="1">
            {t("Memakai 1 kuota misi dari 5 misi gratis per bulan. Hasil adalah bantuan riset, bukan jaminan.", "Uses 1 of your 5 free missions a month. Results are research help, not a guarantee.")}
          </p>
        )}
        <div className="onb-foot">
          {step > 0 ? (
            <button
              className="btn ghost press"
              type="button"
              disabled={busy}
              onClick={() => {
                setStep(step - 1);
                setErr(null);
              }}
            >
              <Icon name="back" size={18} />
              {t("Kembali", "Back")}
            </button>
          ) : (
            <span />
          )}
          {next}
        </div>
      </div>
    </div>
  );
}

// ---- sample reports -------------------------------------------------------------------------------------------------
const NOTE: [string, string] = [
  "Ini contoh untuk menunjukkan format hasil Ventra. Nama toko, angka, tautan, dan sumber bersifat ilustrasi, bukan hasil riset nyata.",
  "This is an example to show the format of Ventra's results. Store names, figures, links and sources are illustrative, not real research.",
];
const SAMPLE_ACTIONS: [string, string][] = [
  ["Kirim ringkasan laporan ke email Anda", "Ventra mengirim ringkasan singkat dan tautan laporan lengkap ke email akun Anda."],
  ["Tanyakan dulu ke penjual sebelum membayar", "Agen menyiapkan draf pertanyaan (harga final, keaslian, cara bayar). Ventra tidak mengirimnya; Anda yang mengirim sendiri."],
  ["Lihat penawaran lebih murah di Gerai Resmi Contoh", "Ventra hanya membuka halamannya; Ventra tidak pernah membeli atas nama Anda."],
];
const SAMPLE_ACTIONS_EN: [string, string][] = [
  ["Email me a summary of the report", "Ventra sends a short summary and a link to the full report to your account's email."],
  ["Ask the seller before you pay", "The agent drafts questions (final price, authenticity, payment method). Ventra does not send them; you send them yourself."],
  ["See the cheaper offer at Gerai Resmi Contoh", "Ventra only opens the page; Ventra never buys on your behalf."],
];

/** /contoh = Beli dengan cerdas (main feature), /contoh/bisnis = Business Starter. Both are illustrative data. */
export function SamplePage() {
  const t = useT();
  const { lang } = useLang();
  useTitle(t("Contoh laporan", "Sample report"));
  const { which } = useParams();
  const biz = which === "bisnis";
  const file = (biz ? "/sample-report" : "/sample-smart") + (lang === "en" ? "-en" : "") + ".json";
  // the loaded data remembers its file: after switching tab or language the old sample is never drawn with the new layout
  const [loaded, setLoaded] = useState<{ file: string; data: Report } | null>(null);
  useEffect(() => {
    let live = true;
    fetch(file, { credentials: "same-origin" })
      .then((x) => (x.ok ? x.json() : Promise.reject(new Error(String(x.status)))))
      .then(
        (d: Report) => live && setLoaded({ file, data: (biz ? d?.sections : d?.report?.simple) ? d : { error: true } }),
        () => live && setLoaded({ file, data: { error: true } }),
      );
    return () => {
      live = false;
    };
  }, [file, biz]);
  const data = loaded?.file === file ? loaded.data : null;
  const tabs = (
    <div className="row">
      <Link className={cx("btn sm press", biz && "ghost")} to="/contoh">
        {t("Beli dengan cerdas", "Smart Purchase")}
      </Link>
      <Link className={cx("btn sm press", !biz && "ghost")} to="/contoh/bisnis">
        Business Starter
      </Link>
    </div>
  );
  if (!data) return <Loading />;
  if (data.error) return <Page><div className="err">{t("Contoh laporan tidak dapat dimuat.", "The sample report could not be loaded.")}</div></Page>;
  const head = (title: string, kind: string) => (
    <div className="stack sm">
      {tabs}
      <div className="row">
        <Chip cls="info">{t("Contoh laporan", "Sample report")}</Chip>
        <span className="sub">
          {kind} · {t("data ilustrasi", "illustrative data")}
        </span>
      </div>
      <h1>{title}</h1>
      <div className="note-ill">
        <Icon name="alert" size={18} />
        <span>{t(...NOTE)}</span>
      </div>
    </div>
  );
  if (biz) {
    return (
      <Page>
        {head(data.title, "Business Starter")}
        <ReportView r={data} sample />
      </Page>
    );
  }
  return (
    <Page>
      {head(data.report.simple.product.name, t("Beli dengan cerdas", "Smart Purchase"))}
      <AgentTrail events={data.events} open />
      <ReportView r={data.report} sample />
      <section className="glass card stack sm actions-card">
        <div className="row sb">
          <h2>{t("Usulan tindakan dari agen", "Actions suggested by the agent")}</h2>
          <Chip cls="info">{t("Butuh persetujuan Anda", "Needs your approval")}</Chip>
        </div>
        <p className="sub">
          {t(
            "Di laporan sungguhan, setiap usulan baru dijalankan setelah Anda menekan Setujui. Di contoh ini tombolnya tidak aktif.",
            "In a real report, each suggestion runs only after you press Approve. In this example the buttons are disabled.",
          )}
        </p>
        {t(SAMPLE_ACTIONS, SAMPLE_ACTIONS_EN).map(([title, d]) => (
          <div key={title} className="action-item">
            <div className="row sb">
              <h3>{title}</h3>
              <Chip cls="warn">{t("Menunggu keputusan Anda", "Waiting for your decision")}</Chip>
            </div>
            <p>{d}</p>
            <div className="row">
              <button className="btn sm" disabled>
                <Icon name="check" size={16} />
                {t("Setujui", "Approve")}
              </button>
              <button className="btn ghost sm" disabled>
                {t("Tolak", "Reject")}
              </button>
            </div>
          </div>
        ))}
      </section>
    </Page>
  );
}

// ---- legal ----------------------------------------------------------------------------------------------------------
type Block = [string, ...(string | string[])[]];
function LegalPage({ title, updated, blocks }: { title: string; updated: string; blocks: Block[] }) {
  const t = useT();
  useTitle(title);
  return (
    <Page>
      <article className="glass card legal stack sm">
        <span className="eyebrow">Ventra</span>
        <h1>{title}</h1>
        <p className="sub">
          {t("Terakhir diperbarui: ", "Last updated: ")}
          {updated}
        </p>
        {blocks.map(([hd, ...ps]) => (
          <section key={hd}>
            <h2>{hd}</h2>
            {ps.map((para, i) =>
              Array.isArray(para) ? (
                <ul key={i}>
                  {para.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              ) : (
                <p key={i}>{para}</p>
              ),
            )}
          </section>
        ))}
      </article>
    </Page>
  );
}

const PRIVACY_EN: Block[] = [
  [
    "Summary",
    "Ventra collects only the data needed to run the service, does not sell your data, and gives you control to delete it at any time. This policy follows Indonesia's Personal Data Protection Law (Law No. 27 of 2022).",
  ],
  [
    "Data we collect",
    [
      "Account: name, email address and password (stored as a scrypt hash, never as plain text).",
      "Missions: the goal description, capital, location, links and screenshots you send.",
      "Technical: IP address, sign-in times and activity logs for security (e.g. preventing abuse of guest accounts).",
    ],
  ],
  [
    "What the data is used for",
    [
      "Running the research and writing your reports.",
      "Sending verification and password reset emails.",
      "Keeping things secure: limiting sign-in attempts, detecting abuse and blocking attacking networks.",
    ],
  ],
  [
    "Third parties",
    "To write reports, mission content (without your email and password) is sent to an AI provider (Google Gemini) and a search engine (Tavily). Emails are sent through the Brevo email service. If you sign in with Google, we receive only your name and verified email.",
  ],
  [
    "Storage & security",
    "Data is stored on Ventra's server. Sign-in sessions use HttpOnly cookies; verification and reset tokens are stored as hashes and expire automatically. Screenshots are deleted automatically after the retention period.",
  ],
  [
    "Your rights",
    [
      "Access and update your name in Settings.",
      "Delete all missions and reports (Settings → Your data).",
      "Delete your account and all its data (Settings → Delete account).",
    ],
  ],
  ["Contact", `Questions about privacy or data deletion requests can be sent to ${CONTACT.email}.`],
];

export function PrivacyPage() {
  const t = useT();
  return (
    <LegalPage
      title={t("Kebijakan Privasi", "Privacy Policy")}
      updated={t("18 Desember 2026", "18 December 2026")}
      blocks={t<Block[]>([
        [
          "Ringkasan",
          "Ventra hanya mengumpulkan data yang diperlukan untuk menjalankan layanan, tidak menjual data Anda, dan memberi Anda kendali untuk menghapusnya kapan saja. Kebijakan ini disusun mengacu pada UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi.",
        ],
        [
          "Data yang kami kumpulkan",
          [
            "Akun: nama, alamat email, dan kata sandi (disimpan dalam bentuk hash scrypt, tidak pernah dalam teks asli).",
            "Misi: deskripsi tujuan, modal, lokasi, tautan, dan screenshot yang Anda kirim.",
            "Teknis: alamat IP, waktu masuk, dan catatan aktivitas untuk keamanan (mis. mencegah penyalahgunaan akun tamu).",
          ],
        ],
        [
          "Untuk apa data dipakai",
          [
            "Menjalankan riset dan menyusun laporan Anda.",
            "Mengirim email verifikasi dan atur ulang kata sandi.",
            "Menjaga keamanan: membatasi percobaan masuk, mendeteksi penyalahgunaan, dan memblokir jaringan yang menyerang.",
          ],
        ],
        [
          "Pihak ketiga",
          "Untuk menyusun laporan, isi misi (tanpa email dan kata sandi Anda) dikirim ke penyedia AI (Google Gemini) dan mesin pencari (Tavily). Email dikirim melalui layanan email Brevo. Jika Anda masuk dengan Google, kami hanya menerima nama dan email terverifikasi Anda.",
        ],
        [
          "Penyimpanan & keamanan",
          "Data disimpan di server Ventra. Sesi login memakai cookie HttpOnly; token verifikasi dan atur ulang disimpan dalam bentuk hash dan kedaluwarsa otomatis. Screenshot dihapus otomatis setelah masa retensi.",
        ],
        [
          "Hak Anda",
          [
            "Mengakses dan memperbarui nama Anda di Pengaturan.",
            "Menghapus semua misi dan laporan (Pengaturan → Data Anda).",
            "Menghapus akun beserta seluruh datanya (Pengaturan → Hapus akun).",
          ],
        ],
        ["Kontak", `Pertanyaan tentang privasi atau permintaan penghapusan data dapat dikirim ke ${CONTACT.email}.`],
      ], PRIVACY_EN)}
    />
  );
}

const TERMS_EN: Block[] = [
  [
    "The service",
    "Ventra helps you research business opportunities and check online shopping offers based on public sources. The results are estimates and decision-support information, not financial, legal or investment advice.",
  ],
  [
    "Accounts",
    [
      "You are responsible for keeping your password secret.",
      "One person may use one guest account per network; guest accounts are limited to 1 mission and cannot export PDFs.",
      "Using Ventra for spam, fraud or getting around usage limits is not allowed.",
    ],
  ],
  [
    "Usage limits & plans",
    "Your monthly mission quota follows your plan (Free 5, Pro 50, Team 200). The quota is counted by the server and resets every month. Online payment is not enabled yet.",
  ],
  [
    "Limitation of liability",
    "Ventra reports what public evidence shows at the time of the check and does not guarantee the safety of any seller or transaction, or business profit. Always verify for yourself and use a protected payment method.",
  ],
  ["Changes", "These terms may be updated. Important changes will be announced in the app or by email."],
];

export function TermsPage() {
  const t = useT();
  return (
    <LegalPage
      title={t("Syarat Penggunaan", "Terms of Use")}
      updated={t("18 Desember 2026", "18 December 2026")}
      blocks={t<Block[]>([
        [
          "Layanan",
          "Ventra membantu Anda meriset peluang usaha dan memeriksa penawaran belanja online berdasarkan sumber publik. Hasilnya adalah estimasi dan informasi pendukung keputusan, bukan nasihat keuangan, hukum, atau investasi.",
        ],
        [
          "Akun",
          [
            "Anda bertanggung jawab menjaga kerahasiaan kata sandi.",
            "Satu orang boleh memakai satu akun tamu per jaringan; akun tamu dibatasi 1 misi dan tidak bisa ekspor PDF.",
            "Dilarang memakai Ventra untuk spam, penipuan, atau mengakali batas pemakaian.",
          ],
        ],
        [
          "Batas pemakaian & paket",
          "Kuota misi per bulan mengikuti paket Anda (Free 5, Pro 50, Tim 200). Kuota dihitung oleh server dan direset setiap bulan. Pembayaran online belum diaktifkan.",
        ],
        [
          "Batasan tanggung jawab",
          "Ventra melaporkan apa yang ditunjukkan bukti publik pada saat pengecekan dan tidak menjamin keamanan penjual atau transaksi tertentu, maupun keuntungan usaha. Selalu verifikasi sendiri dan gunakan metode pembayaran yang terlindungi.",
        ],
        ["Perubahan", "Syarat ini dapat diperbarui. Perubahan penting akan diberitahukan melalui aplikasi atau email."],
      ], TERMS_EN)}
    />
  );
}

export function NotFoundPage() {
  const t = useT();
  useTitle(t("Halaman tidak ditemukan", "Page not found"));
  const { user } = useSession();
  return (
    <Page>
      <div className="glass card stack sm nf">
        <div className="nf-code" aria-hidden="true">
          404
        </div>
        <h1>{t("Halaman tidak ditemukan", "Page not found")}</h1>
        <p className="sub">{t("Alamat ini tidak ada atau sudah dipindahkan. Periksa lagi tautannya, atau kembali ke beranda.", "This address does not exist or has moved. Check the link, or go back to the home page.")}</p>
        <div className="row">
          <Link className="btn press" to={user ? "/dashboard" : "/"}>
            {t("Ke beranda", "Go to home")}
          </Link>
          <Link className="btn ghost press" to="/contoh">
            {t("Lihat contoh laporan", "See a sample report")}
          </Link>
        </div>
      </div>
    </Page>
  );
}

export function AdminOnly() {
  const t = useT();
  return (
    <Page>
      <div className="glass card stack sm">
        <h2>{t("Khusus admin", "Admins only")}</h2>
        <p className="sub">{t("Halaman ini hanya bisa dibuka akun admin.", "Only admin accounts can open this page.")}</p>
        <div>
          <Link className="btn press" to="/dashboard">
            {t("Kembali ke beranda", "Back to home")}
          </Link>
        </div>
      </div>
    </Page>
  );
}

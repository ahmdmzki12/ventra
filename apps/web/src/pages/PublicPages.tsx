/** Onboarding, sample reports, legal pages, 404. */
import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { asFailure, post, type ApiFailure } from "../api/client";
import type { Report, User } from "../api/types";
import { useSession } from "../app/session";
import { Brand, Icon, Mark, type IconName } from "../components/Icon";
import { Chip, ErrBox, Loading, Page, useTitle } from "../components/ui";
import { useBusinessForm, useSmartForm, useStartMission } from "../features/missions";
import { AgentTrail } from "../features/progress";
import { ReportView } from "../features/report";
import { CONTACT } from "../lib/site";
import { cx } from "../lib/format";

// ---- onboarding (new accounts only) -------------------------------------------------------------------------------
/** 1) welcome  2) pick a goal  3) fill in that goal's form right here and start the first mission. */
export function OnboardingPage() {
  useTitle("Selamat datang");
  const { user, setUser } = useSession();
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState<string | null>(user && ["business", "smart"].includes(user.goal ?? "") ? user.goal : null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiFailure | null>(null);
  // both forms live here, so typed text and chosen screenshots survive "Kembali"
  const forms = { business: useBusinessForm(), smart: useSmartForm() };
  const starter = useStartMission();
  const markOnboarded = async (g: string | null) => setUser((await post<{ user: User }>("/account/onboarding", { goal: g })).user);

  async function finish(g: string | null) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      await markOnboarded(g);
      nav("/dashboard");
    } catch (e) {
      setBusy(false);
      setErr(asFailure(e));
    }
  }
  async function launch() {
    if (busy || !goal) return;
    setBusy(true);
    await starter.start(goal === "business" ? forms.business : forms.smart, () => markOnboarded(goal));
    setBusy(false);
  }

  const choice = (key: string, ic: IconName, title: string, desc: string) => (
    <button type="button" className={cx("choice", goal === key && "on")} role="radio" aria-checked={goal === key} onClick={() => setGoal(key)}>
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
  const how = (n: string, t: string) => (
    <li>
      <span className="stepn">{n}</span>
      <span>{t}</span>
    </li>
  );
  const steps: (() => ReactNode)[] = [
    () => (
      <>
        <div className="onb-hero">
          <Mark />
        </div>
        <div className="tagline">From Complexity to Clarity.</div>
        <h1>Selamat datang di Ventra</h1>
        <p className="sub">Ventra mengubah informasi yang rumit menjadi keputusan yang jelas, terukur, dan bisa ditelusuri sumbernya.</p>
        <ul className="how compact">
          {how("1", "Ceritakan kebutuhan Anda")}
          {how("2", "Ventra meriset dan menghitung")}
          {how("3", "Terima laporan bersumber")}
        </ul>
      </>
    ),
    () => (
      <>
        <h1>Apa yang ingin Anda lakukan?</h1>
        <p className="sub">Pilih satu untuk memulai sekarang. Fitur lainnya tetap bisa dipakai kapan saja.</p>
        <div className="choices" role="radiogroup" aria-label="Tujuan utama">
          {choice("business", "brief", "Mulai bisnis baru", "Riset peluang, pemasok, modal, dan titik impas.")}
          {choice("smart", "shield", "Belanja online dengan aman", "Cek penjual dan bandingkan penawaran sebelum membayar.")}
          {choice("explore", "home", "Lihat-lihat dulu", "Langsung ke beranda, isi nanti saja.")}
        </div>
      </>
    ),
    () =>
      goal === "business" ? (
        <>
          <div>
            <Chip cls="info">Business Starter</Chip>
          </div>
          <h1>Ceritakan tujuan bisnis Anda</h1>
          <p className="sub">Kami meriset peluang, memeriksa pemasok, dan menghitung modal Anda.</p>
          <div className="fields">{forms.business.node}</div>
        </>
      ) : (
        <>
          <div>
            <Chip cls="ok">Beli dengan cerdas</Chip>
          </div>
          <h1>Apa yang ingin Anda beli?</h1>
          <p className="sub">Kirim screenshot atau tautan iklan. Kami periksa penjualnya dan cari penawaran yang sama.</p>
          <div className="fields">{forms.smart.node}</div>
        </>
      ),
  ];

  let next: ReactNode;
  if (step === 0) {
    next = (
      <button className="btn press" type="button" onClick={() => setStep(1)}>
        Lanjut
        <Icon name="arrow" size={18} />
      </button>
    );
  } else if (step === 1) {
    next =
      goal === "explore" ? (
        <button className="btn press" type="button" disabled={busy} onClick={() => finish(null)}>
          Ke beranda
          <Icon name="arrow" size={18} />
        </button>
      ) : (
        <button className="btn press" type="button" disabled={!goal || busy} onClick={() => setStep(2)}>
          Lanjut
          <Icon name="arrow" size={18} />
        </button>
      );
  } else {
    next = (
      <button className="btn press" type="button" disabled={busy || starter.busy} onClick={launch}>
        {goal === "business" ? "Mulai riset" : "Periksa sekarang"}
        <Icon name="arrow" size={18} />
      </button>
    );
  }

  return (
    <div className="page enter">
      <div className="glass onb">
        <div className="onb-top">
          <Brand to="/onboarding" />
          <div className="onb-dots" role="img" aria-label={`Langkah ${step + 1} dari ${steps.length}`}>
            {steps.map((_, i) => (
              <i key={i} className={i === step ? "on" : ""} />
            ))}
          </div>
          <button className="onb-skip" type="button" disabled={busy} onClick={() => finish(goal === "explore" ? null : goal)}>
            Lewati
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
            Memakai 1 kuota misi dari 5 misi gratis per bulan. Hasil adalah bantuan riset, bukan jaminan.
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
              Kembali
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
const NOTE = "Ini contoh untuk menunjukkan format hasil Ventra. Nama toko, angka, tautan, dan sumber bersifat ilustrasi, bukan hasil riset nyata.";
const SAMPLE_ACTIONS: [string, string][] = [
  ["Kirim ringkasan laporan ke email Anda", "Ventra mengirim ringkasan singkat dan tautan laporan lengkap ke email akun Anda."],
  ["Tanyakan dulu ke penjual sebelum membayar", "Agen menyiapkan draf pertanyaan (harga final, keaslian, cara bayar). Ventra tidak mengirimnya; Anda yang mengirim sendiri."],
  ["Lihat penawaran lebih murah di Gerai Resmi Contoh", "Ventra hanya membuka halamannya; Ventra tidak pernah membeli atas nama Anda."],
];

/** /contoh = Beli dengan cerdas (main feature), /contoh/bisnis = Business Starter. Both are illustrative data. */
export function SamplePage() {
  useTitle("Contoh laporan");
  const { which } = useParams();
  const biz = which === "bisnis";
  const [data, setData] = useState<Report | null>(null);
  useEffect(() => {
    setData(null);
    fetch(biz ? "/sample-report.json" : "/sample-smart.json", { credentials: "same-origin" })
      .then((x) => x.json())
      .then(setData, () => setData({ error: true }));
  }, [biz]);
  const tabs = (
    <div className="row">
      <Link className={cx("btn sm press", biz && "ghost")} to="/contoh">
        Beli dengan cerdas
      </Link>
      <Link className={cx("btn sm press", !biz && "ghost")} to="/contoh/bisnis">
        Business Starter
      </Link>
    </div>
  );
  if (!data) return <Loading />;
  if (data.error) return <Page><div className="err">Contoh laporan tidak dapat dimuat.</div></Page>;
  const head = (title: string, kind: string) => (
    <div className="stack sm">
      {tabs}
      <div className="row">
        <Chip cls="info">Contoh laporan</Chip>
        <span className="sub">{kind} · data ilustrasi</span>
      </div>
      <h1>{title}</h1>
      <div className="note-ill">
        <Icon name="alert" size={18} />
        <span>{NOTE}</span>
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
      {head(data.report.simple.product.name, "Beli dengan cerdas")}
      <AgentTrail events={data.events} open />
      <ReportView r={data.report} sample />
      <section className="glass card stack sm actions-card">
        <div className="row sb">
          <h2>Usulan tindakan dari agen</h2>
          <Chip cls="info">Butuh persetujuan Anda</Chip>
        </div>
        <p className="sub">Di laporan sungguhan, setiap usulan baru dijalankan setelah Anda menekan Setujui. Di contoh ini tombolnya tidak aktif.</p>
        {SAMPLE_ACTIONS.map(([t, d]) => (
          <div key={t} className="action-item">
            <div className="row sb">
              <h3>{t}</h3>
              <Chip cls="warn">Menunggu keputusan Anda</Chip>
            </div>
            <p>{d}</p>
            <div className="row">
              <button className="btn sm" disabled>
                <Icon name="check" size={16} />
                Setujui
              </button>
              <button className="btn ghost sm" disabled>
                Tolak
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
  useTitle(title);
  return (
    <Page>
      <article className="glass card legal stack sm">
        <span className="eyebrow">Ventra</span>
        <h1>{title}</h1>
        <p className="sub">Terakhir diperbarui: {updated}</p>
        {blocks.map(([hd, ...ps]) => (
          <section key={hd}>
            <h2>{hd}</h2>
            {ps.map((t, i) =>
              Array.isArray(t) ? (
                <ul key={i}>
                  {t.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              ) : (
                <p key={i}>{t}</p>
              ),
            )}
          </section>
        ))}
      </article>
    </Page>
  );
}

export const PrivacyPage = () => (
  <LegalPage
    title="Kebijakan Privasi"
    updated="18 Desember 2026"
    blocks={[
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
      ["Kontak", `Pertanyaan tentang privasi atau permintaan penghapusan data dapat dikirim ke ${CONTACT.email} atau WhatsApp ${CONTACT.phone}.`],
    ]}
  />
);

export const TermsPage = () => (
  <LegalPage
    title="Syarat Penggunaan"
    updated="18 Desember 2026"
    blocks={[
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
    ]}
  />
);

export function NotFoundPage() {
  useTitle("Halaman tidak ditemukan");
  const { user } = useSession();
  return (
    <Page>
      <div className="glass card stack sm nf">
        <div className="nf-code" aria-hidden="true">
          404
        </div>
        <h1>Halaman tidak ditemukan</h1>
        <p className="sub">Alamat ini tidak ada atau sudah dipindahkan. Periksa lagi tautannya, atau kembali ke beranda.</p>
        <div className="row">
          <Link className="btn press" to={user ? "/dashboard" : "/"}>
            Ke beranda
          </Link>
          <Link className="btn ghost press" to="/contoh">
            Lihat contoh laporan
          </Link>
        </div>
      </div>
    </Page>
  );
}

export function AdminOnly() {
  return (
    <Page>
      <div className="glass card stack sm">
        <h2>Khusus admin</h2>
        <p className="sub">Halaman ini hanya bisa dibuka akun admin.</p>
        <div>
          <Link className="btn press" to="/dashboard">
            Kembali ke beranda
          </Link>
        </div>
      </div>
    </Page>
  );
}

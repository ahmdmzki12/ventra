/** Signed-in pages: dashboard, new mission, history, pricing, settings. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api, asFailure, type ApiFailure } from "../api/client";
import type { Mission, Subscription, User } from "../api/types";
import { useSession } from "../app/session";
import { PasswordInput, PwMeter, type PasswordHandle } from "../components/forms";
import { Icon } from "../components/Icon";
import { Chip, ErrBox, GuestSignup, Header, Loading, Page, Tile, useTitle } from "../components/ui";
import { MissionList, missionTitle, useBusinessForm, useSmartForm, useStartMission } from "../features/missions";
import { filterMissionHistory, HISTORY_PAGE_SIZE, pageMissionHistory } from "../features/history";
import { cx, displayName, when } from "../lib/format";
import { disclaimer, PLAN_NAME, STATUS } from "../lib/labels";
import { mailLink } from "../lib/site";
import { setTheme, THEME_LABEL, useTheme, type Theme } from "../lib/theme";
import { toast } from "../lib/toast";
import { useLang, useT, type Lang } from "../lib/i18n";

const planChip = (plan: string) => PLAN_NAME[plan] ?? plan.toUpperCase();

/** Accounts made before names existed (or via a provider without one) are asked once, right on the dashboard. */
function NameCard() {
  const t = useT();
  const { setUser } = useSession();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiFailure | null>(null);
  return (
    <form
      className="glass card sm namecard"
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        setBusy(true);
        try {
          setUser((await api<{ user: User }>("/account/profile", { method: "PATCH", json: { name } })).user);
          toast(t("Nama disimpan.", "Name saved."));
        } catch (x) {
          setErr(asFailure(x));
          setBusy(false);
        }
      }}
    >
      <div className="stack sm grow">
        <label htmlFor="nmq">
          <strong>{t("Bagaimana kami memanggil Anda?", "What should we call you?")}</strong>
          <span className="sub"> {t("Nama ini muncul di sapaan dan laporan Anda.", "This name appears in greetings and your reports.")}</span>
        </label>
        <div className="row nowrap">
          <input type="text" id="nmq" maxLength={80} autoComplete="name" placeholder={t("Mis. Farrel Abdillah", "e.g. Alex Morgan")} value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn sm press" type="submit" disabled={busy}>
            {t("Simpan", "Save")}
          </button>
        </div>
        <div aria-live="polite">
          <ErrBox e={err} />
        </div>
      </div>
    </form>
  );
}

export function DashboardPage() {
  const t = useT();
  const { user } = useSession();
  useTitle(t("Rencana usaha", "Business plan"));
  const [data, setData] = useState<{ sub: Subscription; ms: Mission[] } | null>(null);
  const [err, setErr] = useState<ApiFailure | null>(null);
  useEffect(() => {
    Promise.all([api<Subscription>("/subscription"), api<{ missions: Mission[] }>("/missions")]).then(
      ([sub, ms]) => setData({ sub, ms: ms.missions }),
      (e) => setErr(asFailure(e)),
    );
  }, []);
  if (err) return <Page><ErrBox e={err} /></Page>;
  if (!data || !user) return <Loading />;
  const { sub, ms } = data;
  // the bar shows what is left, matching the big number next to it
  const pct = sub.limit ? Math.max(0, Math.min(100, Math.round((sub.remaining / sub.limit) * 100))) : 0;
  const businessMissions = ms.filter((m) => m.type === "business_starter");
  const recent = businessMissions;
  const businessGuide = (
    <div className="business-dashboard stack">
      <section className="glass card business-start">
        <span className="eyebrow">{t("Business Starter · Untuk pelaku usaha", "Business Starter · For business owners")}</span>
        <h2>{t("Punya ide usaha? Susun rencana awalnya.", "Have a business idea? Build an initial plan.")}</h2>
        <p>{t("Ceritakan produk atau jasa, modal, dan lokasi. Ventra membantu meriset peluang serta pemasok, lalu membuat perkiraan biaya dan titik impas berdasarkan informasi yang ditemukan.", "Describe your product or service, starting capital, and location. Ventra helps research opportunities and suppliers, then estimates costs and break-even from the information it finds.")}</p>
        <Link className="btn press business-start-btn" to="/new/business">
          <Icon name="brief" size={20} />
          {t("Mulai riset usaha", "Start business research")}
          <Icon name="arrow" size={18} />
        </Link>
        <small>{t("Hasil adalah perkiraan, bukan jaminan keuntungan. Periksa kembali sumber dan biaya sebelum mengambil keputusan.", "Results are estimates, not a promise of profit. Check sources and costs before making decisions.")}</small>
      </section>
      <div className="grid2 business-info-grid">
        <section className="glass card stack sm">
          <h2>{t("Apa yang perlu disiapkan?", "What should you prepare?")}</h2>
          <ol className="business-steps">
            <li><b>{t("1. Ide produk atau jasa", "1. Product or service idea")}</b><span>{t("Contoh: makanan rumahan, pakaian, atau jasa di kota Anda.", "For example: home-cooked food, clothing, or a service in your city.")}</span></li>
            <li><b>{t("2. Perkiraan modal awal", "2. Estimated starting capital")}</b><span>{t("Masukkan jumlah yang memang Anda pertimbangkan untuk usaha.", "Enter the amount you are actually considering investing.")}</span></li>
            <li><b>{t("3. Lokasi dan kebutuhan", "3. Location and preferences")}</b><span>{t("Lokasi membantu pencarian pemasok. Preferensi tambahan boleh dikosongkan.", "Location helps with supplier research. Additional preferences are optional.")}</span></li>
          </ol>
        </section>
        <section className="glass card stack sm business-note">
          <h2>{t("Gunakan hasil sebagai bahan pertimbangan", "Use results as a starting point")}</h2>
          <ul>
            <li>{t("Periksa langsung harga, ongkir, dan ketersediaan dari pemasok.", "Confirm supplier prices, shipping, and availability directly.")}</li>
            <li>{t("Perkiraan penjualan dan titik impas bergantung pada asumsi yang dicantumkan.", "Sales and break-even estimates depend on the stated assumptions.")}</li>
            <li>{t("Jangan mengirim uang ke pemasok sebelum memeriksa identitas dan ketentuannya.", "Do not send money to a supplier before checking their identity and terms.")}</li>
          </ul>
        </section>
      </div>
    </div>
  );
  return (
    <Page>
      <Header
        eyebrow={t("Panduan memulai usaha", "Business planning guide")}
        title={t("Halo, ", "Hi, ") + displayName(user)}
        sub={t("Riset peluang dan rencanakan modal usaha dengan lebih terarah.", "Research opportunities and plan your business capital with more clarity.")}
      />
      {!user.name && !user.is_guest ? <NameCard /> : null}
      {businessGuide}
      <div className="grid2">
        <div className="glass card stack sm">
          <div className="row sb">
            <h3>{sub.guest ? t("Kuota tamu", "Guest quota") : t("Riset tersisa bulan ini", "Research left this month")}</h3>
            <Chip cls="info">{planChip(sub.plan)}</Chip>
          </div>
          <div className="big">
            {sub.remaining}
            <span className="sub"> {t(`dari ${sub.limit} riset`, `of ${sub.limit} research missions`)}</span>
          </div>
          <div className="bar" role="progressbar" aria-label={t("Kuota tersisa", "Quota left")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <i style={{ width: pct + "%" }} />
          </div>
          {sub.guest ? (
            <p className="sub" data-small="1">
              {t("Akun tamu: 1 riset, tanpa ekspor PDF. ", "Guest account: 1 research run, no PDF export. ")}
              <GuestSignup text={t("Daftar gratis", "Sign up free")} />
              {t(" untuk 5 riset per bulan dan laporan PDF.", " for 5 research runs a month and PDF reports.")}
            </p>
          ) : null}
        </div>
        <div className="glass card sm">
          <div className="row sb">
            <h3>{t("Riset bisnis terakhir", "Recent business research")}</h3>
            {recent.length > 0 && <Link to="/history/business">{t("Lihat semua", "See all")}</Link>}
          </div>
          <MissionList list={recent.slice(0, 4)} businessOnly />
        </div>
      </div>
    </Page>
  );
}

export function AdDashboardPage() {
  const t = useT();
  const { user } = useSession();
  useTitle(t("Dashboard cek iklan", "Ad check dashboard"));
  const [data, setData] = useState<{ sub: Subscription; ms: Mission[] } | null>(null);
  const [err, setErr] = useState<ApiFailure | null>(null);
  useEffect(() => {
    Promise.all([api<Subscription>("/subscription"), api<{ missions: Mission[] }>("/missions")]).then(
      ([sub, ms]) => setData({ sub, ms: ms.missions.filter((m) => m.type === "smart_purchase") }),
      (e) => setErr(asFailure(e)),
    );
  }, []);
  if (err) return <Page><ErrBox e={err} /></Page>;
  if (!data || !user) return <Loading />;
  const { sub, ms } = data;
  const pct = sub.limit ? Math.max(0, Math.min(100, Math.round((sub.remaining / sub.limit) * 100))) : 0;
  return (
    <Page>
      <Header
        eyebrow={t("Cek iklan sebelum membayar", "Check ads before paying")}
        title={t("Halo, ", "Hi, ") + displayName(user)}
        sub={t("Periksa tanda risiko dan pilihan yang lebih aman sebelum mengirim uang.", "Check for warning signs and safer options before sending money.")}
      />
      {!user.name && !user.is_guest ? <NameCard /> : null}
      <div className="buyer-dashboard stack">
        <section className="glass card buyer-start">
          <span className="eyebrow">{t("Pemeriksaan iklan", "Ad check")}</span>
          <h2>{t("Ada iklan yang membuat Anda ragu?", "Unsure about an ad you saw?")}</h2>
          <p>{t("Kirim screenshot iklan atau tautannya. Ventra membantu memeriksa tanda risiko dan mencari pilihan di marketplace.", "Send a screenshot or link. Ventra helps check warning signs and find marketplace options.")}</p>
          <Link className="btn press buyer-start-btn" to="/new/smart">
            <Icon name="shield" size={20} />
            {t("Periksa iklan sekarang", "Check an ad now")}
            <Icon name="arrow" size={18} />
          </Link>
          <small>{t("Tidak perlu mengisi data toko. Screenshot iklan saja cukup untuk memulai.", "No need to enter store details. An ad screenshot is enough to get started.")}</small>
        </section>
        <div className="grid2 buyer-info-grid">
          <section className="glass card stack sm">
            <h2>{t("Cara memakai Ventra", "How to use Ventra")}</h2>
            <ol className="buyer-steps">
              <li><b>{t("1. Ambil screenshot", "1. Take a screenshot")}</b><span>{t("Tampilkan iklan, harga, nama toko, dan percakapan jika ada.", "Include the ad, price, store name, and conversation if available.")}</span></li>
              <li><b>{t("2. Kirim untuk diperiksa", "2. Send it for a check")}</b><span>{t("Ventra akan mencari informasi dan toko pembanding.", "Ventra will look for information and other stores.")}</span></li>
              <li><b>{t("3. Baca saran sebelum bayar", "3. Read the advice before paying")}</b><span>{t("Jika ada keraguan atau data kurang, jangan terburu-buru mengirim uang.", "If there are concerns or missing details, do not rush to send money.")}</span></li>
            </ol>
          </section>
          <section className="glass card stack sm buyer-warning">
            <h2>{t("Berhenti dan cek lagi jika…", "Pause and check again if…")}</h2>
            <ul>
              <li>{t("Penjual mendesak Anda segera membayar.", "The seller pressures you to pay immediately.")}</li>
              <li>{t("Anda diminta transfer ke rekening pribadi di luar aplikasi marketplace.", "You are asked to transfer outside the marketplace app.")}</li>
              <li>{t("Ada yang meminta PIN, kata sandi, atau kode OTP.", "Anyone asks for your PIN, password, or one-time code.")}</li>
            </ul>
            <p>{t("Jangan pernah berikan PIN, kata sandi, atau kode OTP kepada siapa pun. Untuk pembelian di marketplace, gunakan pembayaran resmi di aplikasinya.", "Never share your PIN, password, or one-time code. For marketplace purchases, use its official in-app checkout.")}</p>
          </section>
        </div>
      </div>
      <div className="grid2">
        <section className="glass card stack sm">
          <div className="row sb">
            <h3>{sub.guest ? t("Kuota tamu", "Guest quota") : t("Pengecekan tersisa bulan ini", "Checks left this month")}</h3>
            <Chip cls="info">{planChip(sub.plan)}</Chip>
          </div>
          <div className="big">{sub.remaining}<span className="sub"> {t(`dari ${sub.limit} pengecekan`, `of ${sub.limit} checks`)}</span></div>
          <div className="bar" role="progressbar" aria-label={t("Kuota tersisa", "Quota left")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: pct + "%" }} /></div>
          {sub.guest && <p className="sub" data-small="1">{t("Akun tamu: 1 pengecekan, tanpa ekspor PDF. ", "Guest account: 1 check, no PDF export. ")}<GuestSignup text={t("Daftar gratis", "Sign up free")} />{t(" untuk 5 pengecekan per bulan dan laporan PDF.", " for 5 checks a month and PDF reports.")}</p>}
        </section>
        <section className="glass card sm">
          <div className="row sb">
            <h3>{t("Riwayat cek iklan", "Ad check history")}</h3>
            {ms.length > 0 && <Link to="/history/ads">{t("Lihat semua", "See all")}</Link>}
          </div>
          <MissionList list={ms.slice(0, 4)} smartOnly />
        </section>
      </div>
    </Page>
  );
}

export function NewSmartPage() {
  const t = useT();
  useTitle(t("Beli dengan cerdas", "Smart Purchase"));
  const form = useSmartForm();
  const { start, busy, err } = useStartMission();
  return (
    <Page>
      <Header
        eyebrow={t("Beli dengan cerdas", "Smart Purchase")}
        title={t("Apakah iklan ini aman?", "Is this ad safe?")}
        sub={t("Paling mudah: ambil screenshot iklan. Ventra akan membantu mengecek penjual dan mencari produk serupa di marketplace.", "Easiest: take a screenshot of the ad. Ventra will help check the seller and find similar products in marketplaces.")}
      />
      <div className="glass card fields">
        {form.node}
        <ErrBox e={err} />
        <div className="form-foot">
          <button className="btn press" disabled={busy} onClick={() => start(form)}>
            {t("Cek apakah aman", "Check if it is safe")}
          </button>
          <span className="sub">{t("Memakai 1 pengecekan. Bisa dibatalkan kapan saja. Screenshot disimpan maksimal 30 hari.", "Uses 1 check. You can cancel any time. Screenshots are kept for up to 30 days.")}</span>
        </div>
      </div>
      <p className="disclaimer">{disclaimer()}</p>
    </Page>
  );
}

export function NewBusinessPage() {
  const t = useT();
  useTitle(t("Mulai bisnis", "Start a business"));
  const form = useBusinessForm();
  const { start, busy, err } = useStartMission();
  return (
    <Page>
      <Header
        eyebrow="Business Starter"
        title={t("Ceritakan tujuan Anda", "Tell us your goal")}
        sub={t("Kami meriset peluang, memeriksa pemasok, dan menghitung modal Anda.", "We research opportunities, check suppliers and work out your capital.")}
      />
      <div className="glass card fields">
        {form.node}
        <ErrBox e={err} />
        <div className="form-foot">
          <button className="btn press" disabled={busy} onClick={() => start(form)}>
            {t("Mulai riset", "Start research")}
          </button>
          <span className="sub">{t("Memakai 1 kuota misi. Hasil berupa estimasi dengan asumsi yang dicantumkan.", "Uses 1 mission from your quota. Results are estimates with the assumptions stated.")}</span>
        </div>
      </div>
    </Page>
  );
}

export function HistoryPage({ feature }: { feature?: "smart_purchase" | "business_starter" }) {
  const t = useT();
  const smartHistory = feature === "smart_purchase";
  useTitle(smartHistory ? t("Riwayat cek iklan", "Ad check history") : feature === "business_starter" ? t("Riwayat bisnis", "Business history") : t("Riwayat", "History"));
  const [ms, setMs] = useState<Mission[] | null>(null);
  const [err, setErr] = useState<ApiFailure | null>(null);
  const [f, setF] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    api<{ missions: Mission[] }>("/missions").then((r) => setMs(r.missions), (e) => setErr(asFailure(e)));
  }, []);
  useEffect(() => setPage(1), [f, query]);
  if (err) return <Page><ErrBox e={err} /></Page>;
  if (!ms) return <Loading />;
  const scoped = feature ? ms.filter((m) => m.type === feature) : ms;
  const filtered = filterMissionHistory(scoped, query, f, (m) => {
    const [statusLabel] = STATUS[m.status] ?? [m.status, ""];
    return [missionTitle(m), m.id, m.type === "smart_purchase" ? t("Beli dengan cerdas", "Smart Purchase") : "Business Starter", statusLabel].join(" ");
  });
  const current = pageMissionHistory(filtered, page);
  const first = filtered.length ? (current.page - 1) * HISTORY_PAGE_SIZE + 1 : 0;
  const last = Math.min(current.page * HISTORY_PAGE_SIZE, filtered.length);
  return (
    <Page>
      <Header title={smartHistory ? t("Riwayat cek iklan", "Ad check history") : feature === "business_starter" ? t("Riwayat bisnis", "Business history") : t("Riwayat misi", "Mission history")} sub={smartHistory ? t("Riwayat pemeriksaan iklan dan tautan belanja Anda.", "Your previous ad and shopping link checks.") : feature === "business_starter" ? t("Riwayat riset Business Starter Anda.", "Your Business Starter research history.") : t("Semua misi Anda, lengkap dengan statusnya.", "All your missions, with their status.")} />
      <div className="row history-controls">
        <input
          className="asearch history-search"
          type="text"
          aria-label={t("Cari riwayat misi", "Search mission history")}
          placeholder={t("Cari nama produk, jenis misi, atau status…", "Search product, mission type, or status…")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select className="sel" id="f" aria-label={t("Filter status", "Filter by status")} value={f} onChange={(e) => setF(e.target.value)}>
          <option value="">{t("Semua status", "All statuses")}</option>
          {Object.entries(STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v[0]}
            </option>
          ))}
        </select>
      </div>
      <div className="glass card sm">
        {filtered.length ? (
          <>
            <div className="overflow">
              <table className="t stackable history-table">
                <caption className="sr">{t("Riwayat misi Ventra", "Ventra mission history")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("Misi", "Mission")}</th>
                    <th scope="col">{t("Jenis", "Type")}</th>
                    <th scope="col">{t("Tanggal", "Date")}</th>
                    <th scope="col">{t("Status", "Status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {current.missions.map((m) => {
                    const [label, cls] = STATUS[m.status] ?? [m.status, ""];
                    return (
                      <tr key={m.id}>
                        <td data-label={t("Misi", "Mission")}>
                          <Link to={"/missions/" + m.id}>{missionTitle(m)}</Link>
                          <span className="sub">{m.id}</span>
                        </td>
                        <td data-label={t("Jenis", "Type")}>{m.type === "smart_purchase" ? t("Beli dengan cerdas", "Smart Purchase") : "Business Starter"}</td>
                        <td data-label={t("Tanggal", "Date")}>{when(m.created_at)}</td>
                        <td data-label={t("Status", "Status")}><Chip cls={cls}>{label}</Chip></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="history-pager">
              <p className="sub" aria-live="polite">
                {t(`Menampilkan ${first}–${last} dari ${filtered.length} misi`, `Showing ${first}–${last} of ${filtered.length} missions`)}
              </p>
              <div className="history-pager-actions" aria-label={t("Navigasi halaman", "Page navigation")}>
                <button
                  type="button"
                  className="iconbtn history-prev"
                  aria-label={t("Halaman sebelumnya", "Previous page")}
                  disabled={current.page <= 1}
                  onClick={() => setPage(current.page - 1)}
                >
                  <Icon name="chevron" size={18} />
                </button>
                <span className="history-page-label">
                  {t(`Halaman ${current.page} dari ${current.pages}`, `Page ${current.page} of ${current.pages}`)}
                </span>
                <button
                  type="button"
                  className="iconbtn"
                  aria-label={t("Halaman berikutnya", "Next page")}
                  disabled={current.page >= current.pages}
                  onClick={() => setPage(current.page + 1)}
                >
                  <Icon name="chevron" size={18} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <MissionList list={[]} filtered={!!query || !!f} />
        )}
      </div>
    </Page>
  );
}

function Feats({ list }: { list: string[] }) {
  const tt = useT();
  return (
    <ul className="feat">
      {list.map((t) => {
        const soon = t.endsWith("*");
        return (
          <li key={t} className={soon ? "is-soon" : undefined}>
            <span className={cx("ck", soon && "soon")}>
              <Icon name={soon ? "clock" : "check"} size={14} />
            </span>
            {soon ? (
              <>
                {t.slice(0, -1)}
                <span className="soon-tag">{tt("segera", "soon")}</span>
              </>
            ) : (
              t
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PricingPage() {
  const t = useT();
  useTitle(t("Harga", "Pricing"));
  const { user } = useSession();
  const cur = user && !user.is_guest ? user.plan : null;
  const cta = (plan: string, label: string, cls = "") =>
    cur === plan ? (
      <button className={"btn block " + cls} disabled>
        {t("Paket Anda saat ini", "Your current plan")}
      </button>
    ) : plan === "free" ? (
      <Link className={"btn block press " + cls} to={user ? "/dashboard" : "/register"}>
        {label}
      </Link>
    ) : (
      <>
        <a
          className={"btn block press " + cls}
          href={mailLink(
            t("Aktivasi paket ", "Plan activation: ") + (plan === "pro" ? "Pro" : t("Tim", "Team")),
            t(
              "Halo Ventra, saya ingin mengaktifkan paket " + (plan === "pro" ? "Pro" : "Tim") + (user?.email ? " untuk akun " + user.email : "") + ".",
              "Hello Ventra, I would like to activate the " + (plan === "pro" ? "Pro" : "Team") + " plan" + (user?.email ? " for the account " + user.email : "") + ".",
            ),
          )}
        >
          {label}
        </a>
        <small className="sub center-t">
          {t("Pembayaran online segera hadir. Untuk sekarang, kirim email dan paket diaktifkan manual.", "Online payment is coming soon. For now, send an email and the plan is activated manually.")}
        </small>
      </>
    );
  return (
    <Page>
      <div className="stack sm center-h">
        <div>
          <span className="eyebrow">{t("Harga", "Pricing")}</span>
        </div>
        <h1>{t("Pilih paket Anda", "Choose your plan")}</h1>
        <p className="sub">{t("Mulai gratis, upgrade kapan saja. Harga dalam Rupiah per bulan, sudah termasuk pajak.", "Start free, upgrade any time. Prices in Indonesian Rupiah per month, tax included.")}</p>
      </div>
      <div className="plans">
        <div className="glass plan">
          <h3>Free</h3>
          <div className="price">
            Rp0<span className="per"> {t("/bulan", "/month")}</span>
          </div>
          <p className="sub">{t("Untuk mencoba Ventra.", "For trying Ventra.")}</p>
          {cta("free", t("Mulai gratis", "Start free"), "ghost")}
          <Feats
            list={t(
              ["5 misi per bulan", "Business Starter & Smart Purchase", "Laporan lengkap dengan sumber", "Hitungan modal, margin & titik impas", "Ekspor PDF ber-watermark"],
              ["5 missions a month", "Business Starter & Smart Purchase", "Full reports with sources", "Capital, margin & break-even figures", "Watermarked PDF export"],
            )}
          />
        </div>
        <div className="glass plan pop">
          <div className="row sb">
            <h3>Pro</h3>
            <Chip cls="info">{t("Paling populer", "Most popular")}</Chip>
          </div>
          <div className="price">
            Rp50.000<span className="per"> {t("/bulan", "/month")}</span>
          </div>
          <p className="sub">{t("Untuk pelaku usaha dan pembeli aktif.", "For business owners and active buyers.")}</p>
          {cta("pro", t("Aktifkan Pro via email", "Activate Pro by email"))}
          <Feats
            list={t(
              [
                "50 misi per bulan (10× Free)",
                "Semua fitur Free",
                "Riset lebih dalam & lebih banyak sumber*",
                "Prioritas antrean saat layanan AI sibuk*",
                "Riwayat laporan tanpa batas",
                "Dukungan lewat email",
              ],
              [
                "50 missions a month (10× Free)",
                "Everything in Free",
                "Deeper research & more sources*",
                "Queue priority when the AI service is busy*",
                "Unlimited report history",
                "Email support",
              ],
            )}
          />
        </div>
        <div className="glass plan team">
          <div className="row sb">
            <h3>{t("Tim", "Team")}</h3>
            <Chip cls="ok">{t("Hemat", "Best value")}</Chip>
          </div>
          <div className="price">
            Rp100.000<span className="per"> {t("/bulan", "/month")}</span>
          </div>
          <p className="sub">{t("Untuk UMKM, komunitas & tim kecil — hingga 5 anggota.", "For small businesses, communities & small teams — up to 5 members.")}</p>
          {cta("team", t("Aktifkan Tim via email", "Activate Team by email"), "ghost")}
          <Feats
            list={t(
              [
                "200 misi per bulan untuk tim (4× Pro)",
                "Hingga 5 anggota, cukup Rp20.000/orang",
                "Semua fitur Pro",
                "Ruang kerja & laporan bersama*",
                "Peran anggota: pemilik, editor, pembaca*",
                "Laporan PDF dengan logo tim*",
                "Ekspor data CSV",
                "Dukungan prioritas (balasan < 24 jam)",
              ],
              [
                "200 missions a month for the team (4× Pro)",
                "Up to 5 members, just Rp20.000/person",
                "Everything in Pro",
                "Shared workspace & reports*",
                "Member roles: owner, editor, viewer*",
                "PDF reports with your team logo*",
                "CSV data export",
                "Priority support (reply < 24 hours)",
              ],
            )}
          />
        </div>
      </div>
      <p className="disclaimer">
        {t(
          'Fitur bertanda "segera" sedang dikembangkan dan akan otomatis aktif untuk paket terkait. Batas misi dihitung oleh server. Pembayaran online belum diaktifkan.',
          'Features marked "soon" are in development and will switch on automatically for the plans that include them. Mission limits are counted by the server. Online payment is not enabled yet.',
        )}
      </p>
    </Page>
  );
}

const THEMES: Theme[] = ["system", "dark", "light"];

export function SettingsPage() {
  const t = useT();
  const { lang, setLang } = useLang();
  useTitle(t("Pengaturan", "Settings"));
  const { user, setUser, logout } = useSession();
  const nav = useNavigate();
  const theme = useTheme();
  const [sub, setSub] = useState<Subscription | null>(null);
  const [name, setName] = useState(user?.name ?? "");
  const [nmBusy, setNmBusy] = useState(false);
  const [nmErr, setNmErr] = useState<ApiFailure | null>(null);
  const [cur, setCur] = useState("");
  const [nw, setNw] = useState("");
  const [pBusy, setPBusy] = useState(false);
  const [pErr, setPErr] = useState<ApiFailure | null>(null);
  const e1 = useRef<PasswordHandle>(null);
  const e2 = useRef<PasswordHandle>(null);
  const [dataErr, setDataErr] = useState<ApiFailure | null>(null);
  const [conf, setConf] = useState("");
  const [delBusy, setDelBusy] = useState(false);
  const [dErr, setDErr] = useState<ApiFailure | null>(null);

  useEffect(() => {
    api<Subscription>("/subscription").then(setSub, () => {});
  }, []);
  if (!user || !sub) return <Loading />;
  const u = user;
  const ti = THEMES.indexOf(theme);

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setNmErr(null);
    setNmBusy(true);
    try {
      setUser((await api<{ user: User }>("/account/profile", { method: "PATCH", json: { name } })).user);
      toast(t("Nama diperbarui.", "Name updated."));
    } catch (x) {
      setNmErr(asFailure(x));
    }
    setNmBusy(false);
  }
  async function changePw(e: FormEvent) {
    e.preventDefault();
    setPErr(null);
    e1.current?.hide();
    e2.current?.hide();
    setPBusy(true);
    try {
      await api("/account/password", { method: "POST", json: { current: cur, new: nw } });
      setCur("");
      setNw("");
      toast(t("Kata sandi diganti. Perangkat lain sudah dikeluarkan.", "Password changed. Other devices have been signed out."), 4000);
    } catch (x) {
      setPErr(asFailure(x));
    }
    setPBusy(false);
  }
  async function deleteAccount() {
    if (!confirm(t("Hapus akun ini selamanya? Semua misi, laporan, dan screenshot ikut terhapus.", "Delete this account forever? All missions, reports and screenshots are deleted too."))) return;
    setDelBusy(true);
    try {
      await api("/account", { method: "DELETE", json: { confirm: conf } });
      setUser(null);
      toast(t("Akun Anda sudah dihapus.", "Your account has been deleted."), 4000);
      nav("/");
    } catch (x) {
      setDErr(asFailure(x));
      setDelBusy(false);
    }
  }
  const delDisabled = delBusy || (!u.is_guest && conf.trim().toLowerCase() !== (u.email ?? "").toLowerCase());
  const delBtn = (
    <div>
      <button className="btn danger press" disabled={delDisabled} onClick={deleteAccount}>
        {t("Hapus akun saya", "Delete my account")}
      </button>
    </div>
  );

  return (
    <Page>
      <Header title={t("Pengaturan", "Settings")} sub={t("Profil, keamanan, tampilan, bahasa, dan data Anda.", "Your profile, security, appearance, language and data.")} />
      <div className="glass card stack sm">
        <div className="row sb">
          <h3>{t("Profil", "Profile")}</h3>
          <Chip cls="info">{planChip(sub.plan)}</Chip>
        </div>
        <p className="sub">
          {u.is_guest ? (
            t("Akun tamu", "Guest account")
          ) : (
            <span>
              Email: <strong>{u.email}</strong>
            </span>
          )}
        </p>
        <form className="fields" onSubmit={saveName}>
          <div className="field">
            <label htmlFor="set-nm">{t("Nama tampilan", "Display name")}</label>
            <div className="row nowrap">
              <input type="text" id="set-nm" maxLength={80} autoComplete="name" placeholder={t("Nama Anda", "Your name")} value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn sm press" type="submit" disabled={nmBusy}>
                {t("Simpan nama", "Save name")}
              </button>
            </div>
          </div>
          <div aria-live="polite">
            <ErrBox e={nmErr} />
          </div>
        </form>
        <p className="sub">
          {sub.guest
            ? t(`Misi terpakai: ${sub.used} dari ${sub.limit}.`, `Missions used: ${sub.used} of ${sub.limit}.`)
            : t(`Misi terpakai bulan ini: ${sub.used} dari ${sub.limit}.`, `Missions used this month: ${sub.used} of ${sub.limit}.`)}{" "}
          <Link to="/pricing">{t("Lihat paket", "See plans")}</Link>
        </p>
        <div>
          <button
            className="btn ghost sm press"
            onClick={async () => {
              await logout();
              nav("/");
            }}
          >
            <Icon name="logout" size={16} />
            {t("Keluar", "Sign out")}
          </button>
        </div>
      </div>

      {!u.is_guest && (
        <div className="glass card stack sm">
          <h3>{t("Keamanan", "Security")}</h3>
          <p className="sub">
            {t("Setelah kata sandi diganti, perangkat lain otomatis dikeluarkan. Lupa kata sandi lama?", "After you change your password, other devices are signed out automatically. Forgot your old password?")}{" "}
            <button
              type="button"
              className="linkbtn"
              onClick={async () => {
                try {
                  await api("/auth/forgot", { method: "POST", json: { email: u.email } });
                  toast(t("Link atur ulang dikirim ke ", "Reset link sent to ") + u.email + ".", 4000);
                } catch (x) {
                  toast(asFailure(x).message, 4000);
                }
              }}
            >
              {t("Kirim link atur ulang", "Send a reset link")}
            </button>
            .
          </p>
          <form className="fields" onSubmit={changePw}>
            <div className="field">
              <label htmlFor="pw-cur">{t("Kata sandi saat ini", "Current password")}</label>
              <div className="inp has-eye">
                <Icon name="lock" size={20} />
                <PasswordInput ref={e1} id="pw-cur" autoComplete="current-password" placeholder={t("Kata sandi saat ini", "Current password")} value={cur} onChange={(e) => setCur(e.target.value)} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="pw-new">{t("Kata sandi baru", "New password")}</label>
              <div className="inp has-eye">
                <Icon name="lock" size={20} />
                <PasswordInput
                  ref={e2}
                  id="pw-new"
                  autoComplete="new-password"
                  minLength={8}
                  required
                  placeholder={t("Minimal 8 karakter", "At least 8 characters")}
                  value={nw}
                  onChange={(e) => setNw(e.target.value)}
                />
              </div>
            </div>
            <PwMeter value={nw} />
            <div>
              <button className="btn sm press" type="submit" disabled={pBusy}>
                {t("Ganti kata sandi", "Change password")}
              </button>
            </div>
            <div aria-live="polite">
              <ErrBox e={pErr} />
            </div>
          </form>
        </div>
      )}

      <div className="glass card stack sm">
        <h3>{t("Tampilan", "Appearance")}</h3>
        <p className="sub">{t('Pilih tema. "Otomatis" mengikuti pengaturan perangkat Anda.', 'Choose a theme. "Automatic" follows your device settings.')}</p>
        <div className={cx("seg three", ti === 1 && "p1", ti === 2 && "p2")} role="radiogroup" aria-label={t("Tema", "Theme")}>
          <i className="thumb" />
          {THEMES.map((th, j) => (
            <button key={th} type="button" role="radio" className={cx(ti === j && "on")} aria-checked={ti === j} onClick={() => setTheme(th)}>
              {THEME_LABEL[th]}
            </button>
          ))}
        </div>
      </div>

      <div className="glass card stack sm">
        <h3>{t("Bahasa", "Language")}</h3>
        <p className="sub">
          {u.is_guest
            ? t("Bahasa tampilan di perangkat ini.", "The display language on this device.")
            : t("Disimpan di akun Anda: dipakai juga untuk email dan laporan misi baru.", "Saved on your account: also used for emails and new mission reports.")}
        </p>
        <div className={cx("seg", lang === "en" && "p1")} role="radiogroup" aria-label={t("Bahasa", "Language")}>
          <i className="thumb" />
          {(["id", "en"] as Lang[]).map((l) => (
            <button key={l} type="button" role="radio" lang={l} className={cx(lang === l && "on")} aria-checked={lang === l} onClick={() => setLang(l)}>
              {l === "id" ? "Bahasa Indonesia" : "English"}
            </button>
          ))}
        </div>
      </div>

      <div className="glass card stack sm">
        <h3>{t("Data Anda", "Your data")}</h3>
        <p className="sub">
          {t(
            "Screenshot yang diunggah disimpan privat di server ini dan dihapus otomatis setelah masa retensi. Anda bisa menghapus semua misi dan laporan sekarang; akun tetap ada.",
            "Uploaded screenshots are stored privately on this server and deleted automatically after the retention period. You can delete all missions and reports now; the account stays.",
          )}
        </p>
        <ErrBox e={dataErr} />
        <div>
          <button
            className="btn ghost press"
            onClick={async () => {
              if (!confirm(t("Hapus semua misi, laporan, dan screenshot Anda? Tindakan ini tidak bisa dibatalkan.", "Delete all your missions, reports and screenshots? This cannot be undone."))) return;
              try {
                await api("/account/data", { method: "DELETE" });
                toast(t("Data dihapus", "Data deleted"));
                nav("/dashboard");
              } catch (e) {
                setDataErr(asFailure(e));
              }
            }}
          >
            {t("Hapus semua data saya", "Delete all my data")}
          </button>
        </div>
      </div>

      <div className="glass card stack sm adanger">
        <h3>{t("Hapus akun", "Delete account")}</h3>
        {u.is_admin ? (
          <p className="sub">{t("Akun admin tidak bisa dihapus dari sini.", "Admin accounts cannot be deleted here.")}</p>
        ) : u.is_guest ? (
          <>
            <p className="sub">{t("Menghapus akun tamu ini beserta misinya.", "Deletes this guest account and its missions.")}</p>
            {delBtn}
            <div aria-live="polite">
              <ErrBox e={dErr} />
            </div>
          </>
        ) : (
          <>
            <p className="sub">
              {t("Akun, misi, laporan, dan screenshot Anda dihapus permanen. Ketik ", "Your account, missions, reports and screenshots are deleted permanently. Type ")}
              <strong>{u.email}</strong>
              {t(" untuk konfirmasi.", " to confirm.")}
            </p>
            <input
              type="text"
              id="del-conf"
              autoComplete="off"
              placeholder={u.email ?? ""}
              aria-label={t("Ketik email Anda untuk konfirmasi", "Type your email to confirm")}
              value={conf}
              onChange={(e) => setConf(e.target.value)}
            />
            {delBtn}
            <div aria-live="polite">
              <ErrBox e={dErr} />
            </div>
          </>
        )}
      </div>
      <p className="sub center">
        <Link to="/privasi">{t("Kebijakan privasi", "Privacy policy")}</Link> · <Link to="/syarat">{t("Syarat penggunaan", "Terms of use")}</Link>
      </p>
    </Page>
  );
}

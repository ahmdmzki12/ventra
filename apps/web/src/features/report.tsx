/** Report rendering: the plain-language Smart Purchase report (layout_version 2), the technical detail, Business Starter. */
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { Report } from "../api/types";
import { useSession } from "../app/session";
import { Icon, type IconName } from "../components/Icon";
import { Chip, GuestSignup } from "../components/ui";
import { cleanExcerpt, isoToLocal, rp, safeUrl, when } from "../lib/format";
import { ATTR, KIND, MATCH, RISK, SEV } from "../lib/labels";
import { bi, numLocale, tr, useT } from "../lib/i18n";
import { toast } from "../lib/toast";

const SRC: Record<string, string> = bi(
  { search_result: "Hasil pencarian web", user_url: "Tautan dari Anda", user_screenshot: "Screenshot dari Anda" } as Record<string, string>,
  { search_result: "Web search result", user_url: "Link from you", user_screenshot: "Screenshot from you" },
);
const TIER: Record<string, string> = bi(
  { A_official: "sumber resmi", B_reputable: "sumber tepercaya", C_user_generated: "dari pengguna", D_unverified: "belum terverifikasi" } as Record<string, string>,
  { A_official: "official source", B_reputable: "reputable source", C_user_generated: "user-generated", D_unverified: "unverified" },
);

const Ext = ({ href, children }: { href: unknown; children: ReactNode }) => {
  const u = safeUrl(href);
  return u ? (
    <a href={u} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ) : (
    <>{children}</>
  );
};

/** Bar chart (revenue vs operating profit per scenario), plain SVG so it also prints. */
function ScenarioChart({ sc }: { sc: Report[] }) {
  const narrow = window.innerWidth < 600;
  const W = narrow ? 360 : 640;
  const H = narrow ? 250 : 230;
  const padL = 8;
  const padB = 34;
  const top = 26;
  const gw = (W - padL * 2) / sc.length;
  const bw = Math.min(narrow ? 40 : 54, gw / 3.2);
  const max = Math.max(1, ...sc.map((x) => Math.max(+x.revenue || 0, +x.operating_profit || 0)));
  const y = (v: number) => top + (H - padB - top) * (1 - Math.max(0, v) / max);
  const short = (v: number) =>
    v >= 1e6
      ? "Rp" + (v / 1e6).toLocaleString(numLocale(), { maximumFractionDigits: 1 }) + tr(" jt", "M")
      : "Rp" + Math.round(v / 1e3) + tr(" rb", "K");
  return (
    <figure className="chartbox">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={tr("Grafik pendapatan dan laba operasi per skenario", "Chart of revenue and operating profit per scenario")}>
        <line x1={padL} x2={W - padL} y1={H - padB} y2={H - padB} className="ch-axis" />
        {sc.map((x, i) => {
          const cx = padL + gw * i + gw / 2;
          const rev = +x.revenue || 0;
          const op = +x.operating_profit || 0;
          const bars: [number, string, number][] = [
            [rev, "ch-rev", -bw - 3],
            [op, op < 0 ? "ch-loss" : "ch-op", 3],
          ];
          return (
            <g key={i}>
              {bars.map(([v, cls, dx]) => {
                const yy = y(Math.abs(v));
                const hh = Math.max(2, H - padB - yy);
                return (
                  <g key={cls}>
                    <rect x={cx + dx} y={yy} width={bw} height={hh} rx={6} className={cls} />
                    <text x={cx + dx + bw / 2} y={yy - 7} className="ch-val" textAnchor="middle">
                      {(v < 0 ? "−" : "") + short(Math.abs(v))}
                    </text>
                  </g>
                );
              })}
              <text x={cx} y={H - 12} className="ch-lbl" textAnchor="middle">
                {x.name}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="row">
        <span className="lg rev">{tr("Pendapatan", "Revenue")}</span>
        <span className="lg op">{tr("Laba operasi", "Operating profit")}</span>
      </figcaption>
    </figure>
  );
}

// ---- Smart Purchase: plain-language report ------------------------------------------------------------------------
const VERDICT_ICON: Record<string, IconName> = { lower_risk: "check", caution: "warn", high_risk: "alert", insufficient_information: "clock" };
const FACT_CLS: Record<string, string> = { verified: "ok", unverified: "warn", user_provided: "warn", not_found: "" };
const RULES_PLAIN: [string, string][] = [
  ["RISIKO TINGGI", "ada laporan masalah serius (mis. barang tidak dikirim) dari minimal 2 sumber berbeda, atau 3 tanda bahaya sedang sekaligus."],
  ["INFORMASI BELUM CUKUP", "penjual tidak bisa dipastikan identitasnya, atau jejaknya di internet kurang dari 2 sumber."],
  ["WASPADA", "ada tanda bahaya, 2 atau lebih tanda kecil sekaligus, pembayaran belum jelas terlindungi, atau harga belum bisa dibandingkan."],
  ["RISIKO LEBIH RENDAH", "semua syarat di atas tidak berlaku: identitas jelas, ada di beberapa sumber, pembayaran terlindungi, harga wajar."],
];
const RULES_PLAIN_EN: [string, string][] = [
  ["HIGH RISK", "serious problem reports (e.g. item never sent) from at least 2 different sources, or 3 medium warning signs at once."],
  ["NOT ENOUGH INFORMATION", "the seller's identity cannot be confirmed, or it has a track record in fewer than 2 sources online."],
  ["CAUTION", "a warning sign, 2 or more minor signs at once, payment protection is unclear, or the price cannot be compared yet."],
  ["LOWER RISK", "none of the rules above apply: clear identity, present in several sources, protected payment, fair price."],
];

function diffText(x: Report) {
  const pct = Math.abs(x.diff_pct).toLocaleString(numLocale(), { maximumFractionDigits: 1 });
  return x.diff_sign === "-" ? tr("Hemat ", "Save ") + rp(x.diff_rp) + " (−" + pct + "%)" : "+" + rp(x.diff_rp) + " (+" + pct + "%)";
}

function StoreLink({ x }: { x: Report }) {
  const t = useT();
  return (
    <div className="row sb">
      <span className="k">{t("Harga tertulis di sumber; cek lagi sebelum membeli", "Price as written in the source; check again before buying")}</span>
      {safeUrl(x.url) ? (
        <a href={safeUrl(x.url)!} target="_blank" rel="noopener noreferrer">
          {t("Lihat di ", "View on ")}
          {x.platform || t("toko", "store")}
          <span className="sr">{t(" (membuka situs lain)", " (opens another site)")}</span>
        </a>
      ) : null}
    </div>
  );
}

function CardHead({ x }: { x: Report }) {
  return (
    <div className="row sb">
      <h4>{x.merchant}</h4>
      <span className="row nowrap">
        {x.platform ? <Chip>{x.platform}</Chip> : null}
        {x.label_text ? <Chip cls="info">{x.label_text}</Chip> : null}
      </span>
    </div>
  );
}

function AltCard({ x, premium }: { x: Report; premium: boolean }) {
  const t = useT();
  const list = (title: string, items: string[] | undefined, cls: string) =>
    items?.length ? (
      <div className={"alt-list " + cls}>
        <div className="k">{title}</div>
        <ul>
          {items.map((it, i) => (
            <li key={i}>{it}</li>
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <article className="alt-card">
      <CardHead x={x} />
      <div className="alt-price">{rp(x.total_cost)}</div>
      <div className={"diff " + (x.diff_sign === "-" ? "save" : "more")}>{diffText(x)}</div>
      {x.match_class === "equivalent" ? <div className="sub">{t("Produk setara, bukan sama persis", "Equivalent product, not an exact match")}</div> : null}
      {list(t("Yang lebih baik", "What's better"), x.advantages, "good")}
      {premium ? list(t("Apa yang Anda dapat dengan selisih harga ini", "What you get for the price difference"), x.you_get, "good") : null}
      {list(t("Kekurangan", "Drawbacks"), x.drawbacks, "bad")}
      {x.reason ? (
        <p className="sub">
          <strong>{t("Kenapa layak dipertimbangkan: ", "Why it's worth considering: ")}</strong>
          {x.reason}
        </p>
      ) : null}
      {(x.notes ?? []).length ? (
        <p className="sub">
          {t("Catatan: ", "Notes: ")}
          {x.notes.join("; ")}
        </p>
      ) : null}
      <StoreLink x={x} />
    </article>
  );
}

function OtherCard({ x }: { x: Report }) {
  const t = useT();
  const facts = [
    x.rating != null
      ? "Rating " +
        t(String(x.rating).replace(".", ","), String(x.rating)) +
        (x.rating_count ? t(" dari ", " from ") + Number(x.rating_count).toLocaleString(numLocale()) + t(" penilaian", " reviews") : "")
      : null,
    x.sold ? Number(x.sold).toLocaleString(numLocale()) + t("+ terjual", "+ sold") : null,
    x.match_class === "equivalent" ? t("Produk setara, bukan sama persis", "Equivalent product, not an exact match") : null,
  ].filter(Boolean) as string[];
  return (
    <article className="alt-card">
      <CardHead x={x} />
      <div className="alt-price">{rp(x.total_cost)}</div>
      {facts.length ? (
        <ul>
          {facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
      {x.risk_status === "caution" ? (
        <p className="sub">
          <Chip cls="warn">{t("Waspada", "Caution")}</Chip> {t("Ada hal yang perlu dicek pada penjual ini.", "There are things to check about this seller.")}
        </p>
      ) : null}
      <StoreLink x={x} />
    </article>
  );
}

function MarketBox({ m, price }: { m: Report | null | undefined; price: unknown }) {
  const t = useT();
  if (!m) return null;
  const ratio = price && Number(m.median) > 0 ? Number(price) / Number(m.median) : null;
  const cmp =
    ratio === null
      ? null
      : ratio >= 2.5
        ? t(
            "Harga yang Anda cek sekitar " + Math.round(ratio) + " kali harga tengah ini. Pastikan harga final ke penjual sebelum membayar.",
            "The price you checked is about " + Math.round(ratio) + " times this median. Confirm the final price with the seller before paying.",
          )
        : ratio <= 0.5
          ? t(
              "Harga yang Anda cek jauh di bawah harga tengah ini. Hati-hati dengan harga yang terlalu murah.",
              "The price you checked is far below this median. Be careful with prices that are too cheap.",
            )
          : t("Harga yang Anda cek masih dalam kisaran wajar untuk produk sejenis.", "The price you checked is within the normal range for similar products.");
  return (
    <div className="market stack xs">
      <h3>{t("Harga umum produk sejenis", "Typical price of similar products")}</h3>
      <p>
        {t(
          `Untuk "${m.query}" (merek apa saja), harga di toko online Indonesia berkisar ${rp(m.low)} sampai ${rp(m.high)}, dengan harga tengah ${rp(m.median)} (dari ${m.count} contoh).`,
          `For "${m.query}" (any brand), prices in Indonesian online stores range from ${rp(m.low)} to ${rp(m.high)}, with a median of ${rp(m.median)} (from ${m.count} examples).`,
        )}
      </p>
      {cmp ? <p className={ratio! >= 2.5 || ratio! <= 0.5 ? "warn-text" : "sub"}>{cmp}</p> : null}
      {(m.examples ?? []).length ? (
        <ul className="mex">
          {m.examples.map((x: Report, i: number) => (
            <li key={i}>
              <Ext href={x.url}>{x.name}</Ext> · <strong>{rp(x.price)}</strong>
              {x.platform ? <span className="k"> · {x.platform}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="k">{t("Ini hanya gambaran harga pasar, bukan rekomendasi toko.", "This is only a picture of market prices, not a store recommendation.")}</p>
    </div>
  );
}

function Bullets({ items, icon, cls, empty }: { items: string[]; icon: IconName; cls: string; empty: string }) {
  return items.length ? (
    <ul className={"blist " + cls}>
      {items.map((t, i) => (
        <li key={i}>
          <span className="bi" aria-hidden="true">
            <Icon name={icon} size={16} />
          </span>
          <span>{t}</span>
        </li>
      ))}
    </ul>
  ) : (
    <p className="sub">{empty}</p>
  );
}

function SmartSimple({ r }: { r: Report }) {
  const t = useT();
  const s = r.simple;
  const c = r.comparison ?? { cheaper: [], premium: [], notes: [], max_premium_pct: 30 };
  const st: string = s.status;
  const P = s.product ?? {};
  const action =
    st === "high_risk"
      ? t("Jangan membayar dulu. Simpan bukti iklan dan gunakan toko lain yang lebih jelas.", "Do not pay yet. Save the ad evidence and use another, clearer store.")
      : st === "caution"
        ? t("Belum cukup bukti aman. Cek ulang penjual dan bayar hanya lewat sistem resmi.", "Not enough evidence to say it is safe. Recheck the seller and pay only through an official system.")
        : st === "lower_risk"
          ? t("Tanda-tandanya tampak lebih aman, tetapi tetap cek harga final dan syarat pengembalian.", "It looks safer on the available evidence, but still check the final price and return terms.")
          : t("Informasi belum cukup untuk memutuskan. Jangan membayar sampai data penting jelas.", "There is not enough information to decide. Do not pay until important details are clear.");
  const noteFor = (...kws: string[]) => (c.notes ?? []).find((n: string) => kws.some((kw) => n.includes(kw))) ?? t("Belum ditemukan.", "None found yet.");
  const group = (title: string, sub: string, rows: Report[], premium: boolean, empty: string) => (
    <div className="alt-group stack sm">
      <h3>{title}</h3>
      <p className="sub">{sub}</p>
      {rows.length ? (
        <div className="alts">
          {rows.map((x, i) => (
            <AltCard key={i} x={x} premium={premium} />
          ))}
        </div>
      ) : (
        <p className="empty-note">{empty}</p>
      )}
    </div>
  );
  return (
    <>
      <section className={"glass card verdict v-" + st} aria-labelledby="vh">
        <div className="verdict-top">
          <span className="vicon" aria-hidden="true">
            <Icon name={VERDICT_ICON[st] ?? "shield"} size={30} />
          </span>
          <div className="stack xs">
            <Chip cls={RISK[st]}>{s.label}</Chip>
            <h2 id="vh">{s.headline}</h2>
          </div>
        </div>
        <p className="lead">{s.meaning}</p>
        <dl className="pmeta">
          <div>
            <dt>{t("Produk", "Product")}</dt>
            <dd>{P.name || "-"}</dd>
          </div>
          <div>
            <dt>{t("Harga", "Price")}</dt>
            <dd>{P.price ? rp(P.price) : t("Belum diketahui", "Not known yet")}</dd>
          </div>
          <div>
            <dt>{t("Penjual", "Seller")}</dt>
            <dd>{P.seller || t("Tidak diketahui", "Unknown")}</dd>
          </div>
          <div>
            <dt>{t("Sumber", "Source")}</dt>
            <dd>{P.source || "-"}</dd>
          </div>
        </dl>
        <div className={"action-box action-" + st} role="note">
          <strong>{t("Yang sebaiknya Anda lakukan", "What you should do")}</strong>
          <p>{action}</p>
        </div>
        {r.summary ? (
          <details className="mini">
            <summary>{t("Ringkasan dari AI", "AI summary")}</summary>
            <p>{r.summary}</p>
          </details>
        ) : null}
        <details className="mini">
          <summary>{t("Bagaimana kategori ini ditentukan?", "How is this category decided?")}</summary>
          <p className="sub">{t("Kategori dihitung oleh aturan tetap, bukan opini AI. Aturannya dibaca dari atas:", "The category is calculated by fixed rules, not AI opinion. The rules are read from the top:")}</p>
          <ol className="rules">
            {t(RULES_PLAIN, RULES_PLAIN_EN).map(([k, v]) => (
              <li key={k}>
                <strong>{k}</strong>: {v}
              </li>
            ))}
          </ol>
          {(s.reasons ?? []).length ? (
            <p className="sub">
              {t("Untuk penjual ini: ", "For this seller: ")}
              {s.reasons.join("; ")}.
            </p>
          ) : null}
        </details>
      </section>

      <section className="glass card stack sm" aria-labelledby="fh">
        <h2 id="fh">{t("Data toko dan produk", "Store and product data")}</h2>
        <p className="sub">{t("Hijau = terbaca langsung dari halaman toko. Kuning = dari screenshot atau isian Anda, belum dicek.", "Green = read directly from the store page. Yellow = from a screenshot or your input, not checked.")}</p>
        {P.from_search ? (
          <div className="note-box">
            <p>
              <strong>
                {(P.platform || t("Situs ini", "This site")) + t(" menutup halaman produknya dari pembacaan otomatis.", " blocks automatic reading of its product pages.")}
              </strong>{" "}
              {t(
                "Agen AI sudah mencari data iklan ini lewat mesin pencari, tetapi rating, jumlah terjual, dan label toko biasanya hanya tampil di halaman aslinya. VENTRA tidak menembus perlindungan situs dan tidak meminta akun Anda.",
                "The AI agent searched for this ad's data through search engines, but the rating, units sold and store label usually only show on the original page. VENTRA does not get around site protections and never asks for your account.",
              )}
            </p>
            <p className="sub">
              {t(
                "Opsional: kalau ingin penilaian toko yang lengkap, mulai pemeriksaan baru dengan screenshot halaman produk (yang memperlihatkan harga, rating, dan jumlah terjual).",
                "Optional: for a complete store assessment, start a new check with a screenshot of the product page (showing the price, rating and units sold).",
              )}
            </p>
            <Link className="btn ghost sm press" to="/new/smart">
              {t("Cek ulang dengan screenshot", "Check again with a screenshot")}
            </Link>
          </div>
        ) : null}
        <table className="t stackable facts">
          <thead>
            <tr>
              <th scope="col">{t("Data", "Data")}</th>
              <th scope="col">{t("Nilai", "Value")}</th>
              <th scope="col">{t("Keterangan", "Note")}</th>
            </tr>
          </thead>
          <tbody>
            {s.facts.map((f: Report, i: number) => (
              <tr key={i} className={f.status === "not_found" ? "nf-row" : undefined}>
                <td data-label={t("Data", "Data")}>{f.label}</td>
                <td data-label={t("Nilai", "Value")}>{f.value}</td>
                <td data-label={t("Keterangan", "Note")}>
                  <Chip cls={FACT_CLS[f.status]}>{(f.status === "verified" ? "✓ " : f.status === "not_found" ? "– " : "! ") + f.status_text}</Chip>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="two">
        <section className="glass card stack sm" aria-labelledby="gh">
          <h2 id="gh">{t("Sinyal positif", "Positive signals")}</h2>
          <Bullets items={s.good} icon="check" cls="good" empty={t("Belum ada sinyal positif yang bisa dipastikan dari sumber.", "No positive signals could be confirmed from the sources yet.")} />
        </section>
        <section className="glass card stack sm" aria-labelledby="wh">
          <h2 id="wh">{t("Yang perlu diwaspadai", "Things to watch out for")}</h2>
          <Bullets items={s.watch} icon="warn" cls="bad" empty={t("Tidak ditemukan hal yang perlu diwaspadai di sumber yang kami periksa.", "Nothing to watch out for was found in the sources we checked.")} />
        </section>
      </div>

      <section className="glass card stack" aria-labelledby="ah">
        <h2 id="ah">{t("Pilihan lain yang bisa dipertimbangkan", "Other options to consider")}</h2>
        {s.searched_for ? (
          <p className="sub">
            {t(`Kami mencari "${s.searched_for}" di toko online Indonesia.`, `We searched for "${s.searched_for}" in Indonesian online stores.`)}
            {s.ignored_results ? " " + s.ignored_results + t(" hasil diabaikan (", " results ignored (") + (s.ignored_reasons ?? []).join("; ") + ")." : ""}
          </p>
        ) : null}
        <MarketBox m={s.market} price={P.price} />
        {(c.others ?? []).length ? (
          <div className="alt-group stack sm">
            <h3>{t("Toko lain yang menjual produk ini", "Other stores selling this product")}</h3>
            <p className="sub">{t("Harga penawaran yang Anda cek belum diketahui, jadi toko lain diurutkan dari harga termurah.", "The price of the offer you checked is not known, so other stores are sorted from the cheapest.")}</p>
            <div className="alts">
              {c.others.map((x: Report, i: number) => (
                <OtherCard key={i} x={x} />
              ))}
            </div>
          </div>
        ) : null}
        {group(
          t("Lebih murah, penjual sebanding", "Cheaper, comparable seller"),
          t("Produk sama, harga total lebih rendah, dan penilaian penjualnya tidak lebih buruk.", "Same product, lower total price, and the seller is rated no worse."),
          c.cheaper ?? [],
          false,
          noteFor("lebih murah", "cheaper"),
        )}
        {group(
          t("Lebih mahal, indikator kualitas lebih kuat", "Pricier, stronger quality signals"),
          t(
            "Selisih harga paling banyak " + c.max_premium_pct + "% dan unggul pada minimal 2 hal yang terverifikasi.",
            "At most " + c.max_premium_pct + "% more expensive and better on at least 2 verified points.",
          ),
          c.premium ?? [],
          true,
          noteFor("lebih mahal", "pricier"),
        )}
        <p className="k">
          {t(
            `Batas selisih harga: ${c.max_premium_pct}%. Harga belum termasuk ongkir bila tidak tertulis.`,
            `Price difference limit: ${c.max_premium_pct}%. Prices exclude shipping when it is not stated.`,
          )}
        </p>
      </section>

      <section className="glass card stack sm" aria-labelledby="th">
        <h2 id="th">{t("Saran sebelum membayar", "Tips before you pay")}</h2>
        <ul className="checklist">
          {s.tips.map((tip: string, i: number) => (
            <li key={i}>
              <span className="bi" aria-hidden="true">
                <Icon name="check" size={16} />
              </span>
              <span>{tip}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

// ---- technical detail (both mission types) -------------------------------------------------------------------------
function Sections({ sections }: { sections: Report[] }) {
  const t = useT();
  const [open, setOpen] = useState<boolean[]>(() => sections.map((s) => s.n <= 3));
  const all = open.every(Boolean);
  return (
    <div className="glass card">
      <div className="row sb">
        <h2>{t("Laporan lengkap", "Full report")}</h2>
        <button type="button" className="btn ghost sm press no-print" onClick={() => setOpen(sections.map(() => !all))}>
          {all ? t("Tutup semua", "Collapse all") : t("Buka semua", "Expand all")}
        </button>
      </div>
      {sections.map((s, i) => (
        <details
          key={s.n}
          className="sec"
          open={open[i]}
          onToggle={(e) => {
            const v = (e.currentTarget as HTMLDetailsElement).open;
            setOpen((o) => (o[i] === v ? o : o.map((x, j) => (j === i ? v : x))));
          }}
        >
          <summary>
            {s.n}. {s.title}
          </summary>
          {s.claims.map((c: Report, j: number) => (
            <div key={j} className="claim">
              <div>{isoToLocal(c.text)}</div>
              <div className="k">
                {KIND[c.kind] ?? c.kind}
                {c.evidence_ids?.length ? t(" · bukti: ", " · evidence: ") + c.evidence_ids.join(", ") : ""}
              </div>
            </div>
          ))}
        </details>
      ))}
    </div>
  );
}

function Technical({ r, techOnly }: { r: Report; techOnly: boolean }) {
  const t = useT();
  const ev: Report[] = r.evidence ?? [];
  return (
    <>
      {!techOnly && (
        <div className="glass card stack sm">
          <h2>{t("Ringkasan", "Summary")}</h2>
          <p>{r.summary}</p>
        </div>
      )}
      {r.type === "smart_purchase" ? (
        <>
          <div className="glass card stack sm">
            <div className="row sb">
              <h2>{t("Penawaran awal", "Original offer")}</h2>
              <Chip cls={RISK[r.risk.status]}>{r.risk.label}</Chip>
            </div>
            <p className="sub">
              {t("Dasar penilaian: ", "Basis of assessment: ")}
              {(r.risk.reasons ?? []).join("; ")}
            </p>
            {(r.risk.indicators ?? []).length ? (
              <ul>
                {r.risk.indicators.map((i: Report, k: number) => (
                  <li key={k}>
                    {i.label} ({t("tingkat", "severity")} {SEV[i.severity] ?? i.severity}, {i.independent_sources} {t("sumber", i.independent_sources === 1 ? "source" : "sources")})
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <h2>{t("Perbandingan penawaran", "Offer comparison")}</h2>
          <div className="offers">
            {r.offers.map((o: Report) => (
              <div key={o.offer_id} className={"glass offer" + (o.is_best ? " best" : "")}>
                <div className="row">
                  {o.is_best && <Chip cls="info">{t("Pilihan terbaik", "Best choice")}</Chip>}
                  {o.is_original && <Chip>{t("Penawaran awal", "Original offer")}</Chip>}
                  {!o.eligible && <Chip cls="bad">{t("Tidak layak", "Not eligible")}</Chip>}
                </div>
                <h3>{o.merchant}</h3>
                <div className="price">{rp(o.total_cost)}</div>
                <div className="sub">{o.is_minimum_estimate ? t("Estimasi minimum (ongkir/biaya belum diketahui)", "Minimum estimate (shipping/fees unknown)") : t("Harga + ongkir", "Price + shipping")}</div>
                <div className="row">
                  <Chip cls={RISK[o.risk_status]}>{o.risk_label}</Chip>
                  {!o.is_original && <Chip>{MATCH[o.match_class] ?? o.match_class}</Chip>}
                </div>
                {o.ineligible_reasons?.length ? <p className="sub">{o.ineligible_reasons.join(", ")}</p> : null}
                {o.differing?.length ? (
                  <p className="sub">
                    {t("Beda: ", "Different: ")}
                    {o.differing.map((a: string) => ATTR[a] ?? a).join(", ")}
                  </p>
                ) : null}
                {o.unknown?.length ? (
                  <p className="sub">
                    {t("Belum diketahui: ", "Unknown: ")}
                    {o.unknown.map((a: string) => ATTR[a] ?? a).join(", ")}
                  </p>
                ) : null}
                {safeUrl(o.url) ? (
                  <a href={safeUrl(o.url)!} target="_blank" rel="noopener noreferrer">
                    {t("Buka sumber", "Open source")}
                  </a>
                ) : null}
              </div>
            ))}
          </div>
          {(r.seller_claims ?? []).length ? (
            <div className="glass card sm">
              <strong>{t("Klaim penjual (tidak diverifikasi)", "Seller's claims (not verified)")}</strong>
              <ul>
                {r.seller_claims.map((c: string, i: number) => (
                  <li key={i}>“{c}”</li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : (
        <BusinessFinance r={r} />
      )}
      <Sections sections={r.sections ?? []} />
      <div className="glass card stack sm">
        <h2>
          {t("Sumber", "Sources")} ({ev.length})
        </h2>
        {ev.length ? (
          ev.map((e) => (
            <div key={e.evidence_id} className="claim">
              <div>
                <strong>{e.evidence_id} </strong>
                {safeUrl(e.source_url) ? (
                  <a href={safeUrl(e.source_url)!} target="_blank" rel="noopener noreferrer">
                    {e.title || e.source_url}
                  </a>
                ) : (
                  e.title || e.source_type
                )}
              </div>
              <div className="k">
                {(SRC[e.source_type] ?? e.source_type) + " · " + (TIER[e.reliability_tier] ?? e.reliability_tier) + t(" · dicek ", " · checked ") + when(e.retrieved_at)}
              </div>
              {e.excerpt ? <div className="sub excerpt">{cleanExcerpt(e.excerpt)}</div> : null}
            </div>
          ))
        ) : (
          <p className="sub">{t("Tidak ada sumber.", "No sources.")}</p>
        )}
      </div>
    </>
  );
}

function BusinessFinance({ r }: { r: Report }) {
  const t = useT();
  const cols = t(
    ["Skenario", "Harga jual", "Terjual", "Pendapatan", "Margin kotor", "Laba operasi", "Titik impas"],
    ["Scenario", "Selling price", "Units sold", "Revenue", "Gross margin", "Operating profit", "Break-even"],
  );
  const sc: Report[] = r.scenarios ?? [];
  return (
    <div className="glass card stack sm">
      <h2>{t("Skenario keuangan (estimasi)", "Financial scenarios (estimate)")}</h2>
      {sc.length ? (
        <div className="overflow">
          <table className="t stackable">
            <thead>
              <tr>
                {cols.map((x) => (
                  <th key={x} scope="col">
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sc.map((s) => (
                <tr key={s.name}>
                  <td data-label={cols[0]}>{s.name}</td>
                  <td data-label={cols[1]}>{rp(s.selling_price)}</td>
                  <td data-label={cols[2]}>{s.units_sold}</td>
                  <td data-label={cols[3]}>{rp(s.revenue)}</td>
                  <td data-label={cols[4]}>{s.gross_margin_pct}%</td>
                  <td data-label={cols[5]}>{rp(s.operating_profit)}</td>
                  <td data-label={cols[6]}>{s.break_even_units != null
                      ? s.break_even_units + t(" unit", " units")
                      : s.break_even_note
                        ? t("Belum dihitung*", "Not calculated*")
                        : t("Tidak tercapai", "Not reached")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="sub">{t("Skenario tidak dapat dihitung.", "The scenarios could not be calculated.")}</p>
      )}
      {sc.length ? <ScenarioChart sc={sc} /> : null}
      {sc.some((x) => x.break_even_note) ? (
        <p className="sub">
          {t(
            "* Titik impas belum dihitung karena biaya tetap per bulan (sewa, gaji, langganan) belum diisi. Tanpa biaya tetap, setiap unit yang terjual langsung untung.",
            "* The break-even point is not calculated because monthly fixed costs (rent, salaries, subscriptions) were not entered. Without fixed costs, every unit sold is profit straight away.",
          )}
        </p>
      ) : null}
      <p className="sub">{t("Laba operasi bukan laba bersih (belum termasuk pajak). Lihat asumsi di bagian 11.", "Operating profit is not net profit (tax is not included). See the assumptions in section 11.")}</p>
    </div>
  );
}

// ---- whole report ----------------------------------------------------------------------------------------------------
/** Opens every collapsible part, then prints (the "Simpan PDF" button). */
export function printReport() {
  document.querySelectorAll<HTMLDetailsElement>("details.tech, details.sec").forEach((d) => {
    d.open = true;
  });
  window.print();
}

function PrintOrSignup({ onPrint }: { onPrint(): void }) {
  const { user } = useSession();
  const t = useT();
  return user?.is_guest ? (
    <span className="sub">
      <Icon name="lock" size={16} /> {t("Ekspor PDF hanya untuk akun terdaftar.", "PDF export is for registered accounts only.")} <GuestSignup text={t("Daftar gratis", "Sign up free")} />
    </span>
  ) : (
    <button className="btn ghost press" onClick={onPrint}>
      <Icon name="print" size={18} />
      {t("Cetak / simpan PDF", "Print / save PDF")}
    </button>
  );
}

function ShareReport() {
  const t = useT();
  async function share() {
    const url = location.href;
    try {
      if (navigator.share) {
        await navigator.share({
          title: t("Laporan pemeriksaan Ventra", "Ventra check report"),
          text: t("Berikut hasil pemeriksaan iklan dari Ventra.", "Here is the ad check report from Ventra."),
          url,
        });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast(t("Tautan laporan disalin.", "Report link copied."));
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        toast(t("Tautan belum bisa dibagikan.", "The link could not be shared."));
      }
    }
  }
  return (
    <button className="btn ghost press" type="button" onClick={share}>
      <Icon name="external" size={18} />
      {t("Bagikan hasil", "Share result")}
    </button>
  );
}

export function ReportView({ r, sample }: { r: Report; sample?: boolean }) {
  const { user } = useSession();
  const t = useT();
  if (r.type === "smart_purchase" && r.simple) {
    return (
      <div className="stack">
        <SmartSimple r={r} />
        <details className="glass card tech">
          <summary>
            <span>{t("Detail teknis", "Technical details")}</span>
            <span className="sub">
              {t(
                ` · semua penawaran, perhitungan, dan ${(r.evidence ?? []).length} sumber`,
                ` · all offers, calculations and ${(r.evidence ?? []).length} sources`,
              )}
            </span>
          </summary>
          <div className="stack">
            <Technical r={r} techOnly />
          </div>
        </details>
        <p className="disclaimer">{r.disclaimer}</p>
        {!sample && (
          <div className="row no-print">
            <Link className="btn press" to="/new/smart">
              <Icon name="refresh" size={18} />
              {t("Periksa tautan lain", "Check another link")}
            </Link>
            <Link className="btn ghost press" to="/dashboard">
              {t("Kembali ke beranda", "Back to home")}
            </Link>
            <ShareReport />
            <PrintOrSignup onPrint={printReport} />
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="stack">
      <Technical r={r} techOnly={false} />
      <p className="disclaimer">{r.disclaimer}</p>
      {sample ? (
        <div className="glass card stack sm center">
          <h2>{t("Siap membuat laporan Anda sendiri?", "Ready to make your own report?")}</h2>
          <p className="sub">{t("Gratis 5 misi per bulan. Ceritakan tujuan Anda dalam beberapa kalimat.", "5 free missions a month. Describe your goal in a few sentences.")}</p>
          <div className="row c">
            <Link className="btn press" to={user ? "/new/business" : "/register"}>
              {t("Coba gratis", "Try it free")}
              <Icon name="arrow" size={18} />
            </Link>
            <Link className="btn ghost press" to="/pricing">
              {t("Lihat harga", "See pricing")}
            </Link>
          </div>
        </div>
      ) : (
        <div className="row no-print">
          <Link className="btn press" to="/dashboard">
            {t("Kembali ke beranda", "Back to home")}
          </Link>
          <ShareReport />
          <PrintOrSignup onPrint={() => window.print()} />
        </div>
      )}
    </div>
  );
}

/**
 * Mission forms (shared by onboarding and the "new mission" pages), the mission list, and starting a mission.
 * Each form hook returns its fields and a collect() that turns them into the API payload (uploading screenshots first).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { api, asFailure, post, type ApiFailure } from "../api/client";
import type { Mission } from "../api/types";
import { MoneyInput } from "../components/forms";
import { Icon } from "../components/Icon";
import { Chip } from "../components/ui";
import { LS, safeUrl, when } from "../lib/format";
import { PENDING_LINK } from "../lib/site";
import { STATUS } from "../lib/labels";
import { toast } from "../lib/toast";

export interface MissionForm {
  node: ReactNode;
  collect(): Promise<{ type: string; input: Record<string, unknown> }>;
}

const fail = (message: string): ApiFailure => ({ code: "INVALID_INPUT", message, details: {}, status: 0 });

export function missionTitle(m: Pick<Mission, "type" | "input">): string {
  const i = m.input ?? {};
  const t: string =
    m.type === "smart_purchase"
      ? i.title || i.manual?.product || (i.url ? "Tautan: " + (safeUrl(i.url) ? new URL(i.url).hostname : "iklan") : "Cek penawaran (screenshot)")
      : i.description || "Misi bisnis";
  return t.length > 70 ? t.slice(0, 70) + "…" : t;
}

export function MissionList({ list, filtered }: { list: Mission[]; filtered?: boolean }) {
  // empty states say what to do next; a status filter with no match must not read as "you have no missions"
  if (!list.length) {
    return filtered ? (
      <p className="sub">Tidak ada misi dengan status ini.</p>
    ) : (
      <p className="sub">
        Belum ada misi. Mulai dengan <Link to="/new/smart">cek penawaran</Link> atau <Link to="/new/business">riset bisnis</Link>.
      </p>
    );
  }
  return (
    <div>
      {list.map((m) => {
        const [l, c] = STATUS[m.status] ?? [m.status, ""];
        return (
          <Link key={m.id} className="mrow tap" to={"/missions/" + m.id}>
            <span>
              <div>{missionTitle(m)}</div>
              <div className="sub">
                {m.type === "smart_purchase" ? "Beli dengan cerdas" : "Business Starter"} · {when(m.created_at)}
              </div>
            </span>
            <Chip cls={c}>{l}</Chip>
          </Link>
        );
      })}
    </div>
  );
}

/** Creates the mission, starts it, then opens its progress page. */
export function useStartMission() {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiFailure | null>(null);
  async function start(form: MissionForm, beforeOpen?: () => Promise<void>) {
    setBusy(true);
    setErr(null);
    try {
      const { type, input } = await form.collect();
      const m = await post<Mission>("/missions", { type, input });
      await post("/missions/" + m.id + "/run");
      if (beforeOpen) await beforeOpen();
      nav("/missions/" + m.id);
    } catch (e) {
      setErr(asFailure(e));
      setBusy(false);
    }
  }
  return { start, busy, err };
}

// ---- link classification (mirror of the server's classifyLink: only for the badge and early validation) ----------
const LINK_MARKET: [string, string][] = [
  ["vt.tokopedia.com", "TikTok Shop"],
  ["shop.tiktok.com", "TikTok Shop"],
  ["shopee.co.id", "Shopee"],
  ["shope.ee", "Shopee"],
  ["shp.ee", "Shopee"],
  ["tokopedia.com", "Tokopedia"],
  ["tokopedia.link", "Tokopedia"],
  ["lazada.co.id", "Lazada"],
  ["lzd.co", "Lazada"],
  ["blibli.com", "Blibli"],
  ["bukalapak.com", "Bukalapak"],
  ["zalora.co.id", "Zalora"],
  ["jd.id", "JD.ID"],
  ["bhinneka.com", "Bhinneka"],
];
const LINK_SOCIAL: [string, string][] = [
  ["facebook.com", "Facebook"],
  ["fb.com", "Facebook"],
  ["fb.me", "Facebook"],
  ["instagram.com", "Instagram"],
  ["wa.me", "WhatsApp"],
  ["whatsapp.com", "WhatsApp"],
  ["vt.tiktok.com", "TikTok"],
  ["tiktok.com", "TikTok"],
  ["twitter.com", "X (Twitter)"],
  ["x.com", "X (Twitter)"],
  ["t.me", "Telegram"],
  ["threads.net", "Threads"],
  ["line.me", "LINE"],
];
type LinkInfo = { kind: "unsupported"; message: string } | { kind: "marketplace" | "social" | "web_store"; platform: string };

export function classifyLink(raw: string): LinkInfo {
  let v = String(raw || "").trim();
  if (v && !/^[a-z][a-z0-9+.-]*:/i.test(v)) v = "https://" + v;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return { kind: "unsupported", message: "Format tautan tidak dikenali." };
  }
  if (!/^https?:$/.test(u.protocol)) return { kind: "unsupported", message: "Tautan harus diawali http:// atau https://." };
  const host = u.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  if (/^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return { kind: "unsupported", message: "Tautan berupa alamat IP tidak didukung." };
  if (host === "localhost" || !host.includes(".") || /\.(local|internal|localhost)$/.test(host)) return { kind: "unsupported", message: "Tautan ini bukan halaman publik." };
  const hit = (list: [string, string][]) => list.find(([d]) => host === d || host.endsWith("." + d))?.[1];
  const m = hit(LINK_MARKET);
  if (m) return { kind: "marketplace", platform: m };
  const so = hit(LINK_SOCIAL);
  if (so) return { kind: "social", platform: so };
  return { kind: "web_store", platform: host };
}

function LinkBadge({ value }: { value: string }) {
  const v = value.trim();
  if (!v) return null;
  const c = classifyLink(v);
  if (c.kind === "unsupported") {
    return (
      <span className="chip bad">
        <Icon name="alert" size={14} /> {c.message}
      </span>
    );
  }
  return (
    <>
      <span className={"chip " + (c.kind === "marketplace" ? "ok" : c.kind === "social" ? "warn" : "info")}>
        <Icon name={c.kind === "marketplace" ? "check" : "external"} size={14} /> Terdeteksi: {c.platform}
      </span>
      {c.kind === "social" && <span className="sub"> Tautan media sosial biasanya butuh login; screenshot lebih andal.</span>}
      {c.kind === "marketplace" && <span className="sub"> Kami akan membaca nama toko, rating, dan jumlah terjual.</span>}
    </>
  );
}

const digits = (v: string) => v.replace(/\D/g, "");

// ---- Smart Purchase form -----------------------------------------------------------------------------------------
export function useSmartForm(): MissionForm {
  const [files, setFiles] = useState<{ file: File; url: string }[]>([]);
  const [over, setOver] = useState(false);
  // a link pasted in the landing page hero (before sign-in) fills the field once
  const [url, setUrl] = useState(() => LS.get(PENDING_LINK) ?? "");
  useEffect(() => {
    try {
      localStorage.removeItem(PENDING_LINK);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const [eq, setEq] = useState(false);
  const fi = useRef<HTMLInputElement>(null);
  const m = {
    pd: useRef<HTMLInputElement>(null),
    pr: useRef<HTMLInputElement>(null),
    sl: useRef<HTMLInputElement>(null),
    srt: useRef<HTMLInputElement>(null),
    rc: useRef<HTMLInputElement>(null),
    sold: useRef<HTMLInputElement>(null),
    lbl: useRef<HTMLInputElement>(null),
  };
  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  function add(list: FileList | null) {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list)) {
      if (next.length >= 5) {
        toast("Maksimal 5 gambar.");
        break;
      }
      if (!/^image\/(png|jpeg|webp)$/.test(f.type)) {
        toast("Hanya PNG, JPEG, atau WebP.");
        continue;
      }
      next.push({ file: f, url: URL.createObjectURL(f) });
    }
    setFiles(next);
  }
  const val = (r: React.RefObject<HTMLInputElement | null>) => r.current?.value.trim() ?? "";

  const node = (
    <>
      <div
        className={"drop" + (over ? " over" : "")}
        tabIndex={0}
        role="button"
        aria-label="Unggah screenshot"
        onClick={() => fi.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fi.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
      >
        <span className="ic">
          <Icon name="upload" size={26} />
        </span>
        <strong>Unggah screenshot iklan</strong>
        <span className="sub">Seret ke sini atau ketuk. Bisa dari Facebook, Instagram, WhatsApp, atau marketplace (maks. 5 gambar).</span>
      </div>
      <input
        ref={fi}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        className="sr"
        id="fi"
        tabIndex={-1}
        aria-label="Pilih screenshot iklan"
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="thumbs">
        {files.map((f) => (
          <img key={f.url} src={f.url} alt={"Pratinjau " + f.file.name} />
        ))}
      </div>
      <div className="field">
        <label htmlFor="url">Atau tempel tautan produk</label>
        <input
          type="text"
          id="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://… (halaman publik)"
          aria-describedby="urlinfo"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <div id="urlinfo" className="urlinfo" aria-live="polite">
          <LinkBadge value={url} />
        </div>
        <p className="sub" data-small="1">
          Bisa dari Tokopedia, Shopee, Lazada, Blibli, dan toko online lain. Tautan yang butuh login (misalnya Facebook Marketplace) biasanya tidak bisa dibaca;
          gunakan screenshot.
        </p>
      </div>
      <details className="more">
        <summary>Isi data manual (opsional)</summary>
        <div className="fields">
          <div className="field">
            <label htmlFor="pd">Produk</label>
            <input ref={m.pd} type="text" id="pd" placeholder="Contoh: iPhone 13 128GB baru" />
          </div>
          <div className="grid2">
            <div className="field">
              <label htmlFor="pr">Harga (Rp)</label>
              <MoneyInput ref={m.pr} type="text" id="pr" placeholder="6.000.000" />
            </div>
            <div className="field">
              <label htmlFor="sl">Nama penjual/toko</label>
              <input ref={m.sl} type="text" id="sl" />
            </div>
          </div>
          <p className="sub" data-small="1">
            Data toko di bawah ini opsional. Angka yang Anda isi dipakai untuk mencari tanda bahaya, tetapi tidak dihitung sebagai bukti bahwa toko bagus.
          </p>
          <div className="grid2">
            <div className="field">
              <label htmlFor="srt">Rating toko</label>
              <input ref={m.srt} type="text" id="srt" inputMode="decimal" placeholder="mis. 4,9" autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="rc">Jumlah ulasan</label>
              <input ref={m.rc} type="text" id="rc" placeholder="mis. 250" autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="sold">Jumlah terjual</label>
              <input ref={m.sold} type="text" id="sold" placeholder="mis. 1RB+" autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="lbl">Label toko</label>
              <input ref={m.lbl} type="text" id="lbl" placeholder="mis. Mall, Official Store, Star+" autoComplete="off" />
            </div>
          </div>
        </div>
      </details>
      <div className="switch-row">
        <label htmlFor="eq">Izinkan produk setara (bukan identik) sebagai alternatif</label>
        <input type="checkbox" id="eq" className="switch" role="switch" checked={eq} onChange={(e) => setEq(e.target.checked)} />
      </div>
    </>
  );

  async function collect() {
    const lv = url.trim();
    if (lv) {
      const c = classifyLink(lv);
      if (c.kind === "unsupported") throw fail(c.message + " Contoh tautan yang benar: https://www.tokopedia.com/nama-toko/nama-produk");
      if (lv.length > 2000) throw fail("Tautan terlalu panjang.");
    }
    if (!files.length && !lv && !val(m.pd)) throw fail("Unggah screenshot, tempel tautan, atau isi nama produk terlebih dahulu.");
    const ids: string[] = [];
    for (const { file } of files) ids.push((await api<{ upload_id: string }>("/uploads", { method: "POST", raw: file, type: file.type })).upload_id);
    const manual: Record<string, string> = {};
    if (val(m.pd)) manual.product = val(m.pd);
    if (digits(val(m.pr))) manual.price = digits(val(m.pr));
    if (val(m.sl)) manual.seller = val(m.sl);
    for (const [k, r] of [
      ["store_rating", m.srt],
      ["review_count", m.rc],
      ["sold", m.sold],
      ["store_label", m.lbl],
    ] as const) {
      if (val(r)) manual[k] = val(r);
    }
    const input: Record<string, unknown> = { upload_ids: ids, allow_equivalent: eq };
    if (lv) input.url = /^https?:\/\//i.test(lv) ? lv : "https://" + lv;
    if (Object.keys(manual).length) input.manual = manual;
    return { type: "smart_purchase", input };
  }

  return { node, collect };
}

// ---- Business Starter form ---------------------------------------------------------------------------------------
export function useBusinessForm(): MissionForm {
  const [d, setD] = useState("");
  const [cap, setCap] = useState("");
  const [loc, setLoc] = useState("");
  const [pref, setPref] = useState("");
  const node = (
    <>
      <div className="field">
        <label htmlFor="d">Apa yang ingin Anda capai?</label>
        <textarea id="d" placeholder="Contoh: Saya ingin jualan aksesoris gadget secara online" value={d} onChange={(e) => setD(e.target.value)} />
      </div>
      <div className="grid2">
        <div className="field">
          <label htmlFor="c">Modal awal (Rp)</label>
          <MoneyInput type="text" id="c" placeholder="5.000.000" value={cap} onChange={(e) => setCap(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="l">Lokasi</label>
          <input type="text" id="l" placeholder="Kota Anda" autoComplete="address-level2" value={loc} onChange={(e) => setLoc(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label htmlFor="p">Preferensi (opsional)</label>
        <input type="text" id="p" value={pref} onChange={(e) => setPref(e.target.value)} />
      </div>
    </>
  );
  return {
    node,
    collect: async () => ({
      type: "business_starter",
      input: { description: d.trim(), capital: digits(cap) || null, location: loc.trim() || null, preferences: pref.trim() || null },
    }),
  };
}

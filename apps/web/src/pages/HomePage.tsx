import { Link } from "react-router";
import { Icon } from "../components/Icon";
import { Page, Tile, useTitle } from "../components/ui";
import { DISCLAIMER } from "../lib/labels";

const Step = ({ n, t, d }: { n: string; t: string; d: string }) => (
  <div className="glass card sm">
    <div className="stepn">{n}</div>
    <h3>{t}</h3>
    <p className="sub">{d}</p>
  </div>
);

/** One problem, one customer: online buyers in Indonesia checking a seller and a price before they pay. */
export function HomePage() {
  useTitle(null);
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
        <div className="row c">
          <Link className="btn press" to="/new/smart">
            Cek penawaran sekarang
            <Icon name="arrow" size={18} />
          </Link>
          <Link className="btn ghost press" to="/contoh">
            Lihat contoh laporan
          </Link>
        </div>
      </section>
      <div className="grid3">
        <Step n="1" t="Kirim iklannya" d="Tautan Tokopedia, Shopee, Lazada, Blibli, toko online lain, atau screenshot dari media sosial." />
        <Step n="2" t="Agen AI bekerja" d="AI memilih sendiri langkahnya: membaca iklan, mencari toko lain, memeriksa penjual. Setiap keputusan dan alasannya terlihat." />
        <Step n="3" t="Anda yang memutuskan" d="Laporan dengan sumber dan perbandingan harga. Usulan tindakan baru dijalankan setelah Anda menekan Setujui." />
      </div>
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
      <p className="disclaimer">{DISCLAIMER}</p>
    </Page>
  );
}

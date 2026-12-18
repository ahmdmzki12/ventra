import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <main className="page stack">
      <div className="glass card stack sm">
        <h1>Halaman tidak ditemukan</h1>
        <Link className="btn" to="/">
          Kembali ke beranda
        </Link>
      </div>
    </main>
  );
}

"use client";
export function BoutonImprimer() {
  return (
    <button className="mt-4 rounded-xl bg-stone-900 px-6 py-3 font-semibold text-white print:hidden" onClick={() => window.print()}>
      Imprimer · طبع
    </button>
  );
}

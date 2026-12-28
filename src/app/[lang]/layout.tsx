import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import "../globals.css";
import { LANGUES, direction, estLangue } from "./dictionnaires";

// Semaine 9 (tests en 3G) : aucune police téléchargée. Android a déjà Roboto et une
// police arabe (Noto) : environ 160 Ko gagnés par page en français comme en arabe.

export const metadata: Metadata = {
  title: "Fidélité",
  description: "Programme de fidélité à points pour cafés et commerces de quartier",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = { themeColor: "#0f766e", width: "device-width", initialScale: 1 };

export function generateStaticParams() {
  return LANGUES.map((lang) => ({ lang }));
}

export default async function Layout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!estLangue(lang)) notFound();
  return (
    <html lang={lang} dir={direction(lang)} className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-stone-50 text-stone-900">{children}</body>
    </html>
  );
}

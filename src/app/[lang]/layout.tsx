import type { Metadata, Viewport } from "next";
import { Noto_Sans, Noto_Sans_Arabic } from "next/font/google";
import { notFound } from "next/navigation";
import "../globals.css";
import { LANGUES, direction, estLangue } from "./dictionnaires";

const latin = Noto_Sans({ subsets: ["latin"], variable: "--font-latin" });
const arabe = Noto_Sans_Arabic({ subsets: ["arabic"], variable: "--font-arabe" });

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
    <html lang={lang} dir={direction(lang)} className={`${latin.variable} ${arabe.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-stone-50 text-stone-900">{children}</body>
    </html>
  );
}

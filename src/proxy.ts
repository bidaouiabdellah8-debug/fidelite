import { NextResponse, type NextRequest } from "next/server";

const LANGUES = ["fr", "ar"];

/** Ajoute la langue dans l'URL : /c/cafe-atlas → /fr/c/cafe-atlas (ou /ar/… si le téléphone est en arabe). */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (LANGUES.some((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`))) return;
  const prefereArabe = /^ar\b/i.test(request.headers.get("accept-language") ?? "");
  request.nextUrl.pathname = `/${prefereArabe ? "ar" : "fr"}${pathname}`;
  return NextResponse.redirect(request.nextUrl);
}

export const config = {
  matcher: ["/((?!api|_next|favicon.ico|manifest.webmanifest|icone|apple-icon|logo-wallet.png).*)"],
};

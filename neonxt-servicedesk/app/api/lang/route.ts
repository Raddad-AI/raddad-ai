import { NextResponse, type NextRequest } from "next/server";
export function GET(req: NextRequest) {
  const to = req.nextUrl.searchParams.get("to") === "en" ? "en" : "ar";
  const back = req.headers.get("referer") ?? "/";
  const res = NextResponse.redirect(back);
  res.cookies.set("sd_lang", to, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  return res;
}

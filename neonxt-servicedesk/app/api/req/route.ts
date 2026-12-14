import { NextResponse, type NextRequest } from "next/server";

/** Toggle "acceptance mode": shows BRD requirement ids next to screen sections. */
export function GET(req: NextRequest) {
  const on = req.cookies.get("sd_req")?.value === "1";
  const back = req.headers.get("referer") || "/";
  const res = NextResponse.redirect(new URL(back, req.url));
  res.cookies.set("sd_req", on ? "0" : "1", { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 30 });
  return res;
}

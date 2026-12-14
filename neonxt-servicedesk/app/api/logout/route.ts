import { NextResponse, type NextRequest } from "next/server";
export function GET(req: NextRequest) {
  const res = NextResponse.redirect(new URL("/login", req.url));
  res.cookies.delete("sd_user");
  return res;
}

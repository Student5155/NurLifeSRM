import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // Public catalog exposes only customer-facing fields.
  // Telegram webhook validates its secret token, and checkout validates Telegram initData.
  if (
    request.nextUrl.pathname === "/api/telegram/webhook" ||
    request.nextUrl.pathname === "/api/public/catalog" ||
    request.nextUrl.pathname === "/api/public/checkout"
  ) {
    return NextResponse.next();
  }

  return updateSession(request);
}

export const config = {
  matcher: [
    // Всё, кроме статики, картинок, шрифтов и служебных файлов Next.js.
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|fonts/|ornaments/|monitoring|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ttf|woff2?)$).*)",
  ],
};

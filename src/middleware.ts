import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // Public catalog is read-only and returns only customer-facing product fields.
  // Telegram webhook independently validates Telegram's secret token.
  if (
    request.nextUrl.pathname === "/api/telegram/webhook" ||
    request.nextUrl.pathname === "/api/public/catalog"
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

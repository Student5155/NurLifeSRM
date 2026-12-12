import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // Telegram sends webhook requests without a CRM login session.
  // The webhook handler independently validates Telegram's secret token.
  if (request.nextUrl.pathname === "/api/telegram/webhook") {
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

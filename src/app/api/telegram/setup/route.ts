import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const setupSecret = process.env.TELEGRAM_SETUP_SECRET;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "");

  if (!token || !secret || !setupSecret || !siteUrl) {
    return NextResponse.json(
      { ok: false, message: "Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and TELEGRAM_SETUP_SECRET in Vercel." },
      { status: 500 },
    );
  }
  if (request.nextUrl.searchParams.get("key") !== setupSecret) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const webhookUrl = `${siteUrl.replace(/\/$/, "")}/api/telegram/webhook`;
  const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      url: webhookUrl,
      secret_token: secret,
      allowed_updates: ["message"],
      drop_pending_updates: false,
    }),
    cache: "no-store",
  });

  const result = await response.json();
  return NextResponse.json(result, { status: response.ok ? 200 : 502 });
}

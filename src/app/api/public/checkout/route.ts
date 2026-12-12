import { NextRequest, NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
};

function validTelegramInitData(initData: string, botToken: string) {
  if (!initData || initData.length > 10_000) return false;

  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash) || !Number.isFinite(authDate)) return false;
  if (Math.abs(Date.now() / 1000 - authDate) > 86_400) return false;

  const dataCheckString = [...params.entries()]
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculatedHash = createHmac("sha256", secretKey).update(dataCheckString).digest();
  const expectedHash = Buffer.from(receivedHash, "hex");
  return expectedHash.length === calculatedHash.length && timingSafeEqual(expectedHash, calculatedHash);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers });
}

export async function POST(request: NextRequest) {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
      return NextResponse.json({ ok: false, error: "Сервис временно недоступен" }, { status: 503, headers });
    }

    const body = await request.json();
    if (!validTelegramInitData(String(body?.initData ?? ""), botToken)) {
      return NextResponse.json({ ok: false, error: "Откройте магазин через Telegram и повторите оформление" }, { status: 401, headers });
    }

    const items = Array.isArray(body?.items) ? body.items : [];
    if (items.length < 1 || items.length > 40) {
      return NextResponse.json({ ok: false, error: "Проверьте корзину" }, { status: 400, headers });
    }

    const db = createAdminClient() as any;
    const { data, error } = await db.rpc("submit_web_store_order", {
      p_request_id: body.requestId,
      p_name: body.name,
      p_phone: body.phone,
      p_address: body.address || null,
      p_comment: body.comment || null,
      p_items: items.map((item: any) => ({
        product_id: item.productId,
        qty: item.qty,
      })),
    });

    if (error) {
      console.error("NurLife checkout database error", error);
      return NextResponse.json({ ok: false, error: error.message || "Не удалось оформить заказ" }, { status: 400, headers });
    }

    return NextResponse.json(data, { headers });
  } catch (error) {
    console.error("NurLife checkout API error", error);
    return NextResponse.json({ ok: false, error: "Не удалось оформить заказ. Попробуйте ещё раз." }, { status: 500, headers });
  }
}

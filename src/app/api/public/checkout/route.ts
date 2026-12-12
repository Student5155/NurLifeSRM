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

    // Notify the manager after the order has been safely saved.
    // Notification failures must never turn a successful checkout into an error.
    if (data?.ok && !data?.duplicate) {
      const managerChatId = process.env.TELEGRAM_MANAGER_CHAT_ID;
      if (managerChatId) {
        try {
          const [{ data: order }, { data: items }] = await Promise.all([
            db.from("orders")
              .select("number,total,delivery_address,comment,client_id")
              .eq("id", data.order_id)
              .single(),
            db.from("order_items")
              .select("qty,products(name)")
              .eq("order_id", data.order_id),
          ]);

          const { data: client } = order?.client_id
            ? await db.from("clients").select("name,phone").eq("id", order.client_id).single()
            : { data: null };

          const lines = (items || []).map((item: any, index: number) =>
            `${index + 1}. ${item.products?.name || "Товар"} — ${item.qty} шт.`
          );
          const orderTotal = Number(order?.total ?? data.total ?? 0);
          const message = [
            "🛍 НОВЫЙ ЗАКАЗ NUR.LIFE",
            `Заказ №${order?.number || data.order_number || data.order_id}`,
            "",
            "ПОКУПАТЕЛЬ",
            `Имя: ${client?.name || body.name}`,
            `Телефон: ${client?.phone || body.phone}`,
            "",
            "ТОВАРЫ",
            ...lines,
            "",
            orderTotal > 0 ? `Итого: ${orderTotal.toLocaleString("ru-RU")} ₽` : "Итого: уточняется менеджером",
            order?.delivery_address ? `Адрес: ${order.delivery_address}` : "",
            body.comment?.trim() ? `Комментарий: ${body.comment.trim()}` : "",
          ].filter(Boolean).join("\n");

          const telegramResponse = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ chat_id: managerChatId, text: message }),
            cache: "no-store",
          });
          const telegramResult = await telegramResponse.json();
          if (!telegramResponse.ok || !telegramResult.ok) {
            console.error("NurLife manager Telegram notification failed", telegramResult);
          } else {
            console.info("NurLife manager Telegram notification sent", data.order_id);
          }
        } catch (notificationError) {
          console.error("NurLife manager notification error", notificationError);
        }
      } else {
        console.error("TELEGRAM_MANAGER_CHAT_ID is not configured");
      }

      try {
        const { data: owner } = await db.from("profiles")
          .select("id")
          .eq("role", "owner")
          .eq("is_active", true)
          .limit(1)
          .maybeSingle();
        if (owner?.id) {
          const { error: notificationError } = await db.from("notifications").insert({
            user_id: owner.id,
            type: "order",
            title: `Новый заказ ${data.order_number || ""}`.trim(),
            body: `Покупатель: ${body.name}. Телефон: ${body.phone}.`,
            link: "/orders",
          });
          if (notificationError) console.error("NurLife CRM notification insert failed", notificationError);
        }
      } catch (notificationError) {
        console.error("NurLife CRM notification error", notificationError);
      }
    }

    return NextResponse.json(data, { headers });
  } catch (error) {
    console.error("NurLife checkout API error", error);
    return NextResponse.json({ ok: false, error: "Не удалось оформить заказ. Попробуйте ещё раз." }, { status: 500, headers });
  }
}

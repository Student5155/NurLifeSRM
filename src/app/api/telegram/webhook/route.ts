import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type TelegramMessage = {
  message_id: number;
  text?: string;
  chat: { id: number; type: string };
  from?: { id: number; first_name?: string; last_name?: string };
  contact?: { phone_number: string; user_id?: number; first_name?: string; last_name?: string };
};
type TelegramUpdate = { update_id: number; message?: TelegramMessage };

const api = () => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  return `https://api.telegram.org/bot${token}`;
};

async function sendMessage(chatId: number, text: string, keyboard?: object) {
  const response = await fetch(`${api()}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      ...(keyboard ? { reply_markup: keyboard } : {}),
    }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Telegram sendMessage failed: ${response.status}`);
}

const removeKeyboard = { remove_keyboard: true };
const contactKeyboard = {
  keyboard: [[{ text: "📱 Отправить мой номер", request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
};

function normalizePhone(value: string) {
  const trimmed = value.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return null;
  return trimmed.startsWith("+") ? `+${digits}` : `+${digits}`;
}

export async function POST(request: NextRequest) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || request.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return NextResponse.json({ ok: true });
  }

  const message = update.message;
  if (!message?.chat?.id || message.chat.type !== "private" || !message.from) {
    return NextResponse.json({ ok: true });
  }

  const chatId = message.chat.id;
  const telegramUserId = message.from.id;
  const text = message.text?.trim() ?? "";
  const db = createAdminClient() as any;

  try {
    if (text === "/start") {
      await db.from("telegram_bot_sessions").upsert({
        chat_id: chatId,
        telegram_user_id: telegramUserId,
        state: "name",
        full_name: null,
        phone: null,
        updated_at: new Date().toISOString(),
      });
      await sendMessage(chatId, "Здравствуйте! Это NurLife. Помогу передать вашу заявку менеджеру.\n\nКак вас зовут?");
      return NextResponse.json({ ok: true });
    }

    if (text === "/cancel") {
      await db.from("telegram_bot_sessions").delete().eq("chat_id", chatId);
      await sendMessage(chatId, "Заявка отменена. Чтобы начать заново, отправьте /start.", removeKeyboard);
      return NextResponse.json({ ok: true });
    }

    const { data: session, error } = await db
      .from("telegram_bot_sessions")
      .select("state, full_name, phone")
      .eq("chat_id", chatId)
      .maybeSingle();
    if (error) throw error;

    if (!session) {
      await sendMessage(chatId, "Чтобы оставить заявку, отправьте /start.");
      return NextResponse.json({ ok: true });
    }

    if (session.state === "name") {
      if (text.length < 2 || text.length > 120) {
        await sendMessage(chatId, "Напишите, пожалуйста, ваше имя.");
        return NextResponse.json({ ok: true });
      }
      await db.from("telegram_bot_sessions").update({
        full_name: text,
        state: "phone",
        updated_at: new Date().toISOString(),
      }).eq("chat_id", chatId);
      await sendMessage(chatId, "Спасибо! Теперь отправьте номер телефона кнопкой ниже или напишите его сообщением.", contactKeyboard);
      return NextResponse.json({ ok: true });
    }

    if (session.state === "phone") {
      const contact = message.contact;
      if (contact && contact.user_id !== undefined && contact.user_id !== telegramUserId) {
        await sendMessage(chatId, "Пожалуйста, отправьте именно свой номер кнопкой или напишите его вручную.", contactKeyboard);
        return NextResponse.json({ ok: true });
      }
      const phone = normalizePhone(contact?.phone_number ?? text);
      if (!phone) {
        await sendMessage(chatId, "Не удалось распознать номер. Отправьте номер телефона, например +79991234567.", contactKeyboard);
        return NextResponse.json({ ok: true });
      }
      await db.from("telegram_bot_sessions").update({
        phone,
        state: "request",
        updated_at: new Date().toISOString(),
      }).eq("chat_id", chatId);
      await sendMessage(chatId, "Отлично. Напишите, какие товары или услуги вас интересуют и что нужно подобрать.", removeKeyboard);
      return NextResponse.json({ ok: true });
    }

    if (session.state === "request") {
      if (text.length < 3 || text.length > 3000) {
        await sendMessage(chatId, "Опишите, пожалуйста, ваш запрос (от 3 до 3000 символов).");
        return NextResponse.json({ ok: true });
      }

      const note = `Заявка из Telegram: ${text}\nTelegram chat ID: ${chatId}`;
      const { data: existing, error: findError } = await db
        .from("clients")
        .select("id, notes")
        .eq("phone", session.phone)
        .limit(1)
        .maybeSingle();
      if (findError) throw findError;

      let clientId: string;
      if (existing) {
        const combinedNotes = [existing.notes, note].filter(Boolean).join("\n\n");
        const { error: updateError } = await db.from("clients").update({ notes: combinedNotes }).eq("id", existing.id);
        if (updateError) throw updateError;
        clientId = existing.id;
      } else {
        const { data: created, error: createError } = await db.from("clients").insert({
          type: "retail",
          name: session.full_name,
          phone: session.phone,
          notes: note,
          is_active: true,
        }).select("id").single();
        if (createError) throw createError;
        clientId = created.id;
      }

      await db.from("telegram_bot_sessions").delete().eq("chat_id", chatId);
      await sendMessage(chatId, "Спасибо! Ваша заявка передана в NurLife. Менеджер свяжется с вами по указанному номеру.", removeKeyboard);
      return NextResponse.json({ ok: true, client_id: clientId });
    }

    await sendMessage(chatId, "Чтобы начать оформление заявки, отправьте /start.");
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("NurLife Telegram webhook error", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

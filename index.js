import { GoogleGenAI } from "@google/genai";
import http from "http";

const SYSTEM_PROMPT = `You are a friendly, helpful assistant inside Telegram.
Always reply in the SAME language and dialect as the user (Tunisian Arabic, Modern Standard Arabic, French, or English).
Keep answers short, clear, and useful. No long intros.`;

const { TELEGRAM_TOKEN, GEMINI_API_KEY, RENDER_EXTERNAL_URL, PORT = 3000 } = process.env;

if (!TELEGRAM_TOKEN || !GEMINI_API_KEY) {
  console.error("Missing TELEGRAM_TOKEN or GEMINI_API_KEY environment variables.");
  process.exit(1);
}

const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
const TG = `https://api.telegram.org/bot${TELEGRAM_TOKEN}`;

const tg = (method, body) =>
  fetch(`${TG}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const history = new Map(); // chatId -> recent messages

async function handle(update) {
  const msg = update.message;
  if (!msg || !msg.text) return;
  const chat_id = msg.chat.id;

  if (msg.text === "/start") {
    history.delete(chat_id);
    await tg("sendMessage", { chat_id, text: "👋 Salam! Ask me anything." });
    return;
  }

  try {
    tg("sendChatAction", { chat_id, action: "typing" }).catch(() => {});

    const past = history.get(chat_id) || [];
    const contents = [...past, { role: "user", parts: [{ text: msg.text }] }];

    const res = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents,
      config: { systemInstruction: SYSTEM_PROMPT },
    });

    const reply = (res.text || "...").slice(0, 4000);
    contents.push({ role: "model", parts: [{ text: reply }] });
    history.set(chat_id, contents.slice(-10));

    await tg("sendMessage", { chat_id, text: reply });
  } catch (e) {
    console.error(e);
    await tg("sendMessage", {
      chat_id,
      text: "⚠️ Erreur / خطأ، عاود بعد شوية.",
    });
  }
}

http
  .createServer((req, res) => {
    if (req.method === "POST" && req.url === "/webhook") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", async () => {
        res.end("ok");
        try {
          await handle(JSON.parse(body));
        } catch (e) {
          console.error(e);
        }
      });
    } else {
      res.end("Bot is running");
    }
  })
  .listen(PORT, async () => {
    console.log("Server listening on port", PORT);
    if (RENDER_EXTERNAL_URL) {
      try {
        const r = await tg("setWebhook", { url: `${RENDER_EXTERNAL_URL}/webhook` });
        console.log("Webhook:", await r.text());
      } catch (e) {
        console.error("Webhook error:", e);
      }
    } else {
      console.log("RENDER_EXTERNAL_URL not set; webhook not configured.");
    }
  });

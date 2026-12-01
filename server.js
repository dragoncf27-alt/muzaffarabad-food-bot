// WhatsApp bot server (Meta WhatsApp Cloud API) + a simple web page.
// No npm packages needed — Node 18+ only.

const http = require("http");
const crypto = require("crypto");
const { createBot, loadData } = require("./bot");

const {
  PORT = 3000,
  VERIFY_TOKEN,            // any secret word you choose; also typed into Meta's webhook settings
  WHATSAPP_TOKEN,          // access token from Meta (WhatsApp > API Setup)
  WHATSAPP_PHONE_NUMBER_ID,// "Phone number ID" from the same page
  APP_SECRET,              // Meta app secret, used to check requests really come from Meta
  GRAPH_VERSION = "v21.0",
} = process.env;

const data = loadData(process.env.DATA_DIR || undefined);
const reply = createBot(data);
console.log(`Loaded ${data.restaurants.length} restaurants (data from ${data.updatedAt || "n/a"})`);

async function sendWhatsApp(to, body) {
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "text",
      text: { body, preview_url: false },
    }),
  });
  if (!res.ok) console.error("WhatsApp send failed:", res.status, await res.text());
}

function validSignature(raw, header) {
  if (!APP_SECRET) return true; // skipped if not configured (set it in production!)
  if (!header) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", APP_SECRET).update(raw).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function webPage() {
  const rows = data.restaurants.map((r, i) => {
    const menu = data.menus[r.id]?.items || [];
    const menuHtml = menu.length
      ? `<details><summary>Menu (${menu.length} items)</summary><ul>${menu.map((m) => `<li>${esc(m.name)}${m.price ? ` — Rs ${esc(m.price)}` : ""}</li>`).join("")}</ul></details>`
      : `<span class="muted">Menu not added yet</span>`;
    const tel = r.phoneIntl || r.phone;
    return `<li><h3>${i + 1}. ${esc(r.name)}</h3>
      <p>⭐ ${r.rating?.toFixed(1) ?? "-"} · ${r.reviews} reviews · ${esc(r.type)} ${esc(r.price)}</p>
      <p>📞 ${tel ? `<a href="tel:${esc(tel.replace(/\s/g, ""))}">${esc(r.phone || tel)}</a>` : "Not listed"}
         · <a href="${esc(r.mapsUrl)}" target="_blank" rel="noopener">Map</a></p>
      <p class="muted">${esc(r.address)}</p>${menuHtml}</li>`;
  }).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Muzaffarabad Restaurants</title><style>
body{font-family:system-ui,sans-serif;max-width:720px;margin:0 auto;padding:16px;background:#fafaf7;color:#222}
ul{list-style:none;padding:0}li{background:#fff;border:1px solid #e5e5e0;border-radius:10px;padding:12px 16px;margin:10px 0}
h3{margin:0 0 4px}p{margin:4px 0}.muted{color:#777;font-size:.9em}a{color:#0a7d4b}
details ul{list-style:disc;padding-left:20px}details li{border:0;padding:0;margin:2px 0;background:none}
</style></head><body><h1>🍴 Top-rated restaurants in Muzaffarabad</h1>
<p class="muted">Ratings from Google Maps · updated ${esc(data.updatedAt?.slice(0, 10) || "n/a")}</p>${rows ? `<ul>${rows}</ul>` : `<p>Restaurant list is being set up — please check back soon.</p>`}</body></html>`;
}

async function handler(req, res) {
  const url = new URL(req.url, "http://localhost");

  // Meta calls this once to verify the webhook.
  if (req.method === "GET" && url.pathname === "/webhook") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && VERIFY_TOKEN &&
      url.searchParams.get("hub.verify_token") === VERIFY_TOKEN;
    res.writeHead(ok ? 200 : 403).end(ok ? url.searchParams.get("hub.challenge") : "Forbidden");
    return;
  }

  if (req.method === "POST" && url.pathname === "/webhook") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    if (!validSignature(raw, req.headers["x-hub-signature-256"])) {
      res.writeHead(401).end();
      return;
    }
    // Send replies before answering Meta: on serverless hosts the function
    // is frozen as soon as the response ends.
    try {
      const body = JSON.parse(raw.toString("utf8"));
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          for (const msg of change.value?.messages || []) {
            const text = msg.type === "text" ? msg.text.body
              : msg.type === "interactive" ? (msg.interactive.button_reply?.title || msg.interactive.list_reply?.title)
              : "help";
            await sendWhatsApp(msg.from, reply(msg.from, text));
          }
        }
      }
    } catch (e) {
      console.error("Webhook error:", e);
    }
    res.writeHead(200).end();
    return;
  }

  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(webPage());
    return;
  }
  if (req.method === "GET" && url.pathname === "/health") {
    res.writeHead(200).end("ok");
    return;
  }
  res.writeHead(404).end("Not found");
}

// Vercel imports this file and calls handler() per request;
// `node server.js` runs it as a normal always-on server.
module.exports = handler;
if (require.main === module) {
  http.createServer(handler).listen(PORT, () => console.log(`Listening on port ${PORT}`));
}

// Turns an incoming WhatsApp text into a reply. No network calls here,
// so this can be tested on its own (see test/bot.test.js).

const fs = require("fs");
const path = require("path");

const PAGE_SIZE = 10;
const MAX_LEN = 4000; // WhatsApp text limit is 4096

function loadData(dir) {
  // Default: static require() so hosting bundlers (Vercel) include the files.
  const read = dir
    ? (f, fallback) => {
        try { return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); }
        catch { return fallback; }
      }
    : (f, fallback) => {
        try {
          return f === "restaurants.json" ? require("./data/restaurants.json") : require("./data/menus.json");
        } catch { return fallback; }
      };
  const { restaurants = [], updatedAt = null } = read("restaurants.json", {});
  const menus = read("menus.json", {});
  return { restaurants, menus, updatedAt };
}

function stars(rating) {
  if (rating == null) return "No rating";
  return `⭐ ${rating.toFixed(1)}`;
}

function listLine(r, rank) {
  const phone = r.phone ? ` · 📞 ${r.phone}` : "";
  return `*${rank}.* ${r.name} — ${stars(r.rating)} (${r.reviews})${phone}`;
}

function todayHours(r) {
  if (!r.hours?.length) return "";
  // Google lists Monday first; JS getDay() is Sunday = 0. Use Pakistan time.
  const day = new Date().toLocaleString("en-US", { timeZone: "Asia/Karachi", weekday: "long" });
  return r.hours.find((h) => h.startsWith(day)) || "";
}

function formatMenu(menu) {
  if (!menu?.items?.length) {
    return menu?.menuUrl
      ? `🍽️ *Menu:* ${menu.menuUrl}`
      : "🍽️ *Menu:* Not added yet — call the restaurant to ask.";
  }
  const groups = {};
  for (const it of menu.items) {
    const cat = it.category || "Menu";
    (groups[cat] ||= []).push(it);
  }
  const lines = ["🍽️ *Menu*"];
  for (const [cat, items] of Object.entries(groups)) {
    lines.push(`\n_${cat}_`);
    for (const it of items) lines.push(`• ${it.name}${it.price ? ` — Rs ${it.price}` : ""}`);
  }
  if (menu.updated) lines.push(`\n(Menu prices as of ${menu.updated})`);
  return lines.join("\n");
}

function details(r, rank, menus) {
  const hours = todayHours(r);
  const services = [r.dineIn && "Dine-in", r.takeout && "Takeaway", r.delivery && "Delivery"].filter(Boolean);
  // null = optional line that's missing (dropped); "" = intentional blank line.
  const parts = [
    `*${rank}. ${r.name}*`,
    `${stars(r.rating)} from ${r.reviews} Google reviews`,
    [r.type, r.price].filter(Boolean).join(" · ") || null,
    "",
    r.phone ? `📞 *Contact:* ${r.phone}` : "📞 *Contact:* Not listed on Google",
    r.address ? `📍 ${r.address}` : null,
    hours ? `🕒 Today: ${hours.split(": ").slice(1).join(": ")}` : null,
    services.length ? services.join(" · ") : null,
    r.mapsUrl ? `🗺️ ${r.mapsUrl}` : null,
    "",
    formatMenu(menus[r.id]),
    "",
    "Reply *list* to go back.",
  ];
  return truncate(parts.filter((l) => l !== null).join("\n"));
}

function truncate(s) {
  return s.length <= MAX_LEN ? s : s.slice(0, MAX_LEN - 40) + "\n…\n(Menu cut short)";
}

function page(restaurants, p) {
  const start = p * PAGE_SIZE;
  const slice = restaurants.slice(start, start + PAGE_SIZE);
  if (!slice.length) return "That's all the restaurants. Reply *list* to start again.";
  const lines = slice.map((r, i) => listLine(r, start + i + 1));
  const more = start + PAGE_SIZE < restaurants.length ? `\nReply *page ${p + 2}* for the next 10.` : "";
  return `🍴 *Top-rated restaurants in Muzaffarabad* (${start + 1}–${start + slice.length} of ${restaurants.length})\n\n${lines.join("\n")}\n\nReply with a *number* to see contact, location and menu.${more}`;
}

const HELP = [
  "Assalam-o-Alaikum! 👋 I help you pick where to eat in *Muzaffarabad*.",
  "",
  "• *list* — top-rated restaurants",
  "• a *number* (e.g. 3) — contact number, location & menu",
  "• *page 2* — next 10",
  "• *delivery* — places that deliver",
  "• or type a dish or name, e.g. *biryani*, *bbq*, *cafe*",
].join("\n");

function createBot(data) {
  const state = new Map(); // sender -> current page

  return function reply(from, text) {
    const { restaurants, menus } = data;
    const t = (text || "").trim().toLowerCase();

    if (!restaurants.length) return "Restaurant data hasn't been loaded yet. Please try again later.";

    if (["hi", "hello", "salam", "aoa", "assalam o alaikum", "help", "start", "menu"].includes(t)) {
      return HELP + "\n\n" + (state.set(from, 0), page(restaurants, 0));
    }
    if (t === "list" || t === "top") {
      state.set(from, 0);
      return page(restaurants, 0);
    }
    const pageCmd = t.match(/^page\s*(\d+)$/);
    if (pageCmd) {
      const p = Math.max(0, Number(pageCmd[1]) - 1);
      state.set(from, p);
      return page(restaurants, p);
    }
    if (t === "more" || t === "next") {
      // Best effort: serverless hosts may forget the last page between messages.
      const p = (state.get(from) ?? 0) + 1;
      state.set(from, p);
      return page(restaurants, p);
    }
    if (/^\d+$/.test(t)) {
      const n = Number(t);
      const r = restaurants[n - 1];
      return r ? details(r, n, menus) : `Please send a number between 1 and ${restaurants.length}.`;
    }
    if (t === "delivery") {
      const hits = restaurants.map((r, i) => [r, i + 1]).filter(([r]) => r.delivery);
      return hits.length
        ? `🛵 *Restaurants that deliver*\n\n${hits.slice(0, 20).map(([r, n]) => listLine(r, n)).join("\n")}\n\nReply with a *number* for details.`
        : "No restaurants are marked as delivering on Google. Try calling one from the *list*.";
    }

    // Free-text search across name, type and menu items.
    const hits = restaurants
      .map((r, i) => [r, i + 1])
      .filter(([r]) => {
        const hay = [r.name, r.type, ...(menus[r.id]?.items || []).map((x) => x.name)].join(" ").toLowerCase();
        return t.split(/\s+/).every((w) => hay.includes(w));
      });
    if (hits.length) {
      return `🔎 Results for "${text.trim()}"\n\n${hits.slice(0, 15).map(([r, n]) => listLine(r, n)).join("\n")}\n\nReply with a *number* for contact, location & menu.`;
    }
    return `Sorry, nothing matched "${text.trim()}".\n\n${HELP}`;
  };
}

module.exports = { createBot, loadData };

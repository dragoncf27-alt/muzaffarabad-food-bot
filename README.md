# Muzaffarabad Food Bot 🍴

A WhatsApp bot that lists the top-rated restaurants in Muzaffarabad (AJK) from Google Maps, with their **rating, contact number, location, opening hours and menu**, so people can decide where to eat. The bot replies in English.

It also serves a simple web page (`/`) with the same list and tap-to-call phone numbers.

## How a chat looks

```
User:  hi
Bot:   Assalam-o-Alaikum! 👋 ...
       1. Some BBQ Place — ⭐ 4.6 (900) · 📞 0300 1234567
       2. ...
       Reply with a number to see contact, location and menu.
User:  1
Bot:   1. Some BBQ Place
       ⭐ 4.6 from 900 Google reviews
       📞 Contact: 0300 1234567
       📍 address · 🕒 today's hours · 🗺️ map link
       🍽️ Menu: Chicken Tikka — Rs 650 ...
```

Commands: `list`, `page 2`, a number, `delivery`, or any dish or name (`biryani`, `bbq`, `cafe`).

## Files

| File | What it does |
|---|---|
| `scripts/fetch-restaurants.js` | Pulls restaurants from Google Places API → `data/restaurants.json` |
| `data/menus.json` | Menus you add by hand (Google does **not** provide menus) |
| `bot.js` | Chat logic |
| `server.js` | WhatsApp webhook + web page |
| `render.yaml` | One-click deploy to Render (free) |

## Setup

### 1. Install Node.js
Download the LTS version from https://nodejs.org and install it.

### 2. Get a Google Maps API key
1. Go to https://console.cloud.google.com → create a project.
2. Enable **Places API (New)**.
3. Billing must be enabled, but Google's free monthly credit covers this easily (one fetch is ~20–40 requests).
4. **APIs & Services → Credentials → Create API key.** Restrict it to Places API.

### 3. Fetch the restaurants
```powershell
$env:GOOGLE_MAPS_API_KEY="your-key"; node scripts/fetch-restaurants.js
```
This keeps places with **rating ≥ 4.0 and ≥ 20 reviews** (change with `MIN_RATING` / `MIN_REVIEWS`), ranked so a 4.6 with 900 reviews beats a 5.0 with 3 reviews.

### 4. Add menus
Google Maps doesn't share menu data through its API, so menus are added in `data/menus.json`. The fetch script creates a blank entry for every restaurant; fill in `items` (see `data/menus.example.json`). You can also put a link to a menu photo in `menuUrl`. Ask the restaurants for their menus, or copy from their Facebook/Foodpanda pages.

### 5. Set up WhatsApp (Meta WhatsApp Cloud API, free tier)
1. https://developers.facebook.com → **Create App** → type **Business** → add **WhatsApp**.
2. On **WhatsApp → API Setup** copy the **Phone number ID** and a **token**. (The temporary token expires in 24h; for production create a **System User** permanent token in Business Settings.)
3. For a real number, add your own business phone number there (it can't already be used on the normal WhatsApp app).
4. **App Settings → Basic** → copy the **App Secret**.

### 6. Deploy (Render, free)
1. Put this folder in a GitHub repo.
2. https://render.com → **New → Blueprint** → choose the repo (it reads `render.yaml`).
3. Fill in the environment variables: `GOOGLE_MAPS_API_KEY`, `VERIFY_TOKEN` (any secret word you choose), `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `APP_SECRET`.
4. After it deploys you get a URL like `https://muzaffarabad-food-bot.onrender.com`.

### 7. Connect WhatsApp to the server
In the Meta app: **WhatsApp → Configuration → Webhook → Edit**
- Callback URL: `https://YOUR-APP.onrender.com/webhook`
- Verify token: the same `VERIFY_TOKEN`
- Then **subscribe** to the `messages` field.

Send "hi" to your WhatsApp number. Done ✅

> Render's free plan sleeps after 15 min idle, so the first message after a quiet spell can take ~30–50 s. The $7/month plan avoids that.

## Keeping ratings fresh
Every deploy re-fetches ratings from Google. To refresh, click **Manual Deploy** in Render (or set a Render cron job to redeploy weekly).

## Run tests
```powershell
node --test test/
```

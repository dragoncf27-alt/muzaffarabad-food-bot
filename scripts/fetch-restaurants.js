// Pulls well-rated restaurants in Muzaffarabad from Google Places API (New)
// and writes them to data/restaurants.json. Also adds an empty menu entry to
// data/menus.json for every new restaurant so you can fill menus in by hand.
//
// Usage:  GOOGLE_MAPS_API_KEY=xxxx node scripts/fetch-restaurants.js
// (PowerShell: $env:GOOGLE_MAPS_API_KEY="xxxx"; node scripts/fetch-restaurants.js)

const fs = require("fs");
const path = require("path");

const API_KEY = process.env.GOOGLE_MAPS_API_KEY;
const MIN_RATING = Number(process.env.MIN_RATING || 4.0);
const MIN_REVIEWS = Number(process.env.MIN_REVIEWS || 20);

// Centre of Muzaffarabad and a ~12 km radius around it.
const CENTER = { latitude: 34.3700, longitude: 73.4711 };
const RADIUS_M = 12000;

const QUERIES = [
  "restaurants in Muzaffarabad Azad Kashmir",
  "best food in Muzaffarabad",
  "BBQ restaurant Muzaffarabad",
  "cafe Muzaffarabad",
  "fast food Muzaffarabad",
  "desi food hotel Muzaffarabad",
];

const FIELDS = [
  "places.id",
  "places.displayName",
  "places.rating",
  "places.userRatingCount",
  "places.formattedAddress",
  "places.googleMapsUri",
  "places.nationalPhoneNumber",
  "places.internationalPhoneNumber",
  "places.websiteUri",
  "places.priceLevel",
  "places.primaryTypeDisplayName",
  "places.regularOpeningHours.weekdayDescriptions",
  "places.servesBreakfast",
  "places.servesLunch",
  "places.servesDinner",
  "places.servesVegetarianFood",
  "places.delivery",
  "places.takeout",
  "places.dineIn",
  "places.businessStatus",
  "nextPageToken",
].join(",");

async function searchText(textQuery, pageToken) {
  const body = {
    textQuery,
    includedType: "restaurant",
    strictTypeFiltering: false,
    pageSize: 20,
    locationBias: { circle: { center: CENTER, radius: RADIUS_M } },
  };
  if (pageToken) body.pageToken = pageToken;

  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": API_KEY,
      "X-Goog-FieldMask": FIELDS,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Places API ${res.status}: ${await res.text()}`);
  return res.json();
}

// Rough check that a place really is in/around Muzaffarabad.
function inMuzaffarabad(p) {
  const a = (p.formattedAddress || "").toLowerCase();
  return a.includes("muzaffarabad") || a.includes("muzafarabad");
}

const PRICE = {
  PRICE_LEVEL_INEXPENSIVE: "Rs",
  PRICE_LEVEL_MODERATE: "Rs Rs",
  PRICE_LEVEL_EXPENSIVE: "Rs Rs Rs",
  PRICE_LEVEL_VERY_EXPENSIVE: "Rs Rs Rs Rs",
};

function simplify(p) {
  return {
    id: p.id,
    name: p.displayName?.text || "Unknown",
    rating: p.rating ?? null,
    reviews: p.userRatingCount ?? 0,
    type: p.primaryTypeDisplayName?.text || "Restaurant",
    address: p.formattedAddress || "",
    phone: p.nationalPhoneNumber || "",
    phoneIntl: p.internationalPhoneNumber || "",
    website: p.websiteUri || "",
    mapsUrl: p.googleMapsUri || "",
    price: PRICE[p.priceLevel] || "",
    hours: p.regularOpeningHours?.weekdayDescriptions || [],
    serves: {
      breakfast: !!p.servesBreakfast,
      lunch: !!p.servesLunch,
      dinner: !!p.servesDinner,
      vegetarian: !!p.servesVegetarianFood,
    },
    delivery: !!p.delivery,
    takeout: !!p.takeout,
    dineIn: !!p.dineIn,
  };
}

async function main() {
  if (!API_KEY) {
    console.error("Set GOOGLE_MAPS_API_KEY first. See README.md.");
    process.exit(1);
  }

  const byId = new Map();
  for (const q of QUERIES) {
    let token;
    let page = 0;
    do {
      const data = await searchText(q, token);
      for (const p of data.places || []) {
        if (p.businessStatus && p.businessStatus !== "OPERATIONAL") continue;
        if (!inMuzaffarabad(p)) continue;
        byId.set(p.id, p);
      }
      token = data.nextPageToken;
      page++;
    } while (token && page < 3); // Google returns at most 60 results per query
    console.log(`"${q}" -> ${byId.size} unique places so far`);
  }

  const restaurants = [...byId.values()]
    .map(simplify)
    .filter((r) => r.rating >= MIN_RATING && r.reviews >= MIN_REVIEWS)
    // Rank by rating, but weight by how many people reviewed it.
    .sort((a, b) => score(b) - score(a));

  const dataDir = path.join(__dirname, "..", "data");
  fs.mkdirSync(dataDir, { recursive: true });

  fs.writeFileSync(
    path.join(dataDir, "restaurants.json"),
    JSON.stringify({ updatedAt: new Date().toISOString(), restaurants }, null, 2)
  );

  // Keep existing menus, add blank entries for new places.
  const menusPath = path.join(dataDir, "menus.json");
  const menus = fs.existsSync(menusPath) ? JSON.parse(fs.readFileSync(menusPath, "utf8")) : {};
  let added = 0;
  for (const r of restaurants) {
    if (!menus[r.id]) {
      menus[r.id] = { name: r.name, items: [] };
      added++;
    }
  }
  fs.writeFileSync(menusPath, JSON.stringify(menus, null, 2));

  console.log(`\nSaved ${restaurants.length} restaurants (rating >= ${MIN_RATING}, >= ${MIN_REVIEWS} reviews).`);
  console.log(`Added ${added} blank menu entries to data/menus.json — fill in the "items".`);
}

// Bayesian-style score: a 4.8 with 6 reviews should not beat a 4.6 with 900.
function score(r) {
  const C = 4.0, m = 50;
  return (r.reviews / (r.reviews + m)) * r.rating + (m / (r.reviews + m)) * C;
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

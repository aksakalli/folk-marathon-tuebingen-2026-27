import { mkdir, writeFile } from "node:fs/promises";

const source = "https://tuebingen.folkmarathon.org";
const endpoint = new URL("/wp-json/tribe/events/v1/events", source);
endpoint.searchParams.set("per_page", "50");
endpoint.searchParams.set("start_date", "2026-12-27");
endpoint.searchParams.set("end_date", "2027-01-03");

function eventType(categories) {
  const slugs = new Set(categories.map(category => category.slug));
  if (slugs.has("workshop")) return "workshop";
  if (slugs.has("jam") || slugs.has("late-night-after-party")) return "jam";
  if (slugs.has("for-dancing") || slugs.has("for-listening") || slugs.has("balfolk")) return "performance";
  return "other";
}

const events = new Map();
let expectedTotal;
let page = 1;
let totalPages = 1;
do {
  endpoint.searchParams.set("page", String(page));
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Event API returned HTTP ${response.status} on page ${page}`);
  const data = await response.json();
  if (!Array.isArray(data.events) || !Number.isInteger(data.total_pages) || !Number.isInteger(data.total)) {
    throw new Error(`Invalid event API response on page ${page}`);
  }
  expectedTotal ??= data.total;
  if (data.total !== expectedTotal) throw new Error("Programme changed during download. Please run the refresh again.");
  totalPages = data.total_pages;
  for (const event of data.events) {
    if (!event.id || !event.title || !event.start_date || !event.end_date ||
        !event.utc_start_date || !event.utc_end_date || !Array.isArray(event.categories)) {
      throw new Error(`Incomplete event: ${event.id}`);
    }
    if (event.timezone !== "Europe/Berlin") throw new Error(`Unexpected timezone for event ${event.id}`);
    const venue = event.venue && !Array.isArray(event.venue) ? event.venue : {};
    events.set(event.id, {
      id: event.id,
      title: event.title,
      type: event.categories.some(category => category.slug === "gathering") ? "other" : eventType(event.categories),
      types: [...new Set([
        eventType(event.categories),
        ...(event.categories.some(category => category.slug === "gathering") ? ["other"] : []),
      ])],
      start: event.start_date.replace(" ", "T"),
      end: event.end_date.replace(" ", "T"),
      startUtc: event.utc_start_date.replace(" ", "T") + "Z",
      endUtc: event.utc_end_date.replace(" ", "T") + "Z",
      allDay: Boolean(event.all_day),
      venue: venue.venue || "Venue to be announced",
      address: [venue.address, venue.zip, venue.city].filter(Boolean).join(", "),
      venueUrl: venue.url || "",
      description: event.description || "",
      cost: event.cost || "",
      categories: event.categories.filter(category => category.parent === 31).map(category => category.name),
      url: event.url,
    });
  }
  page++;
} while (page <= totalPages);

if (!events.size || events.size !== expectedTotal) {
  throw new Error(`Incomplete snapshot: expected ${expectedTotal} events, received ${events.size}`);
}

const snapshot = {
  source: `${source}/programme/`,
  updatedAt: new Date().toISOString(),
  timezone: "Europe/Berlin",
  events: [...events.values()].sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id),
};
const directory = new URL("../data/", import.meta.url);
await mkdir(directory, { recursive: true });
await writeFile(new URL("events.json", directory), JSON.stringify(snapshot, null, 2) + "\n");
console.log(`Saved ${events.size} events across ${totalPages} API pages.`);

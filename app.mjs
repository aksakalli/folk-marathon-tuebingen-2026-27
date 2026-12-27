import { TYPES, dayOf, scheduleDay, initialDay, filterEvents, minutesOnDay, layoutEvents, calendarFile } from "./schedule.mjs";

const $ = selector => document.querySelector(selector);
const storageKey = "fm-tuebingen-2026-saved";
const dateFormatter = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const state = { day: "all", type: "all", venue: "all", query: "", savedOnly: false, view: "timeline" };
let events = [];
let days = [];
let saved = new Set();
let activeEvent;
let explicitDay = false;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function plainText(html) {
  const template = document.createElement("template");
  template.innerHTML = html.replace(/<\/(?:p|div|h[1-6]|li)>|<br\s*\/?>/gi, "\n");
  template.content.querySelectorAll("script,style,iframe,object").forEach(node => node.remove());
  return template.content.textContent.replace(/\n{3,}/g, "\n\n").trim();
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return "";
  }
}

function formatDay(day) {
  return dateFormatter.format(new Date(`${day}T12:00:00Z`));
}

function timeRange(event, showStartDate = true) {
  if (event.allDay) return "All day";
  const startDate = showStartDate && scheduleDay(event) !== dayOf(event) ? ` (${shortDate.format(new Date(`${dayOf(event)}T12:00:00Z`))})` : "";
  const endDate = dayOf(event) === event.end.slice(0, 10) ? "" : ` (${shortDate.format(new Date(`${event.end.slice(0, 10)}T12:00:00Z`))})`;
  return `${event.start.slice(11, 16)}${startDate} – ${event.end.slice(11, 16)}${endDate}`;
}

function typeLabel(event) {
  return event.categories.includes("Gathering") ? "Workshop · Gathering" : TYPES[event.type];
}

function notifyStorage(message) {
  $("#storage-notice").textContent = message;
  $("#storage-notice").hidden = false;
}

function readSaved() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (!Array.isArray(value) || !value.every(Number.isInteger)) throw new TypeError("Invalid saved programme");
    saved = new Set(value);
  } catch (error) {
    if (!(error instanceof DOMException || error instanceof SyntaxError || error instanceof TypeError)) throw error;
    notifyStorage("Your saved programme could not be read. You can still save events for this visit.");
  }
}

function saveEvent(event) {
  if (saved.has(event.id)) saved.delete(event.id);
  else saved.add(event.id);
  try {
    localStorage.setItem(storageKey, JSON.stringify([...saved]));
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    notifyStorage("Browser storage is unavailable. Your selections will only last for this visit.");
  }
  render();
  if (activeEvent) updateDialogSave();
}

function saveButton(event) {
  const button = element("button", "save-button", saved.has(event.id) ? "♥" : "♡");
  button.setAttribute("aria-label", `${saved.has(event.id) ? "Remove" : "Save"} ${event.title}${saved.has(event.id) ? " from" : " to"} my programme`);
  button.setAttribute("aria-pressed", String(saved.has(event.id)));
  button.dataset.save = String(event.id);
  button.addEventListener("click", () => {
    saveEvent(event);
    $(`[data-save="${event.id}"]`)?.focus({ preventScroll: true });
  });
  return button;
}

function card(event) {
  const article = element("article", `event-card ${event.type}`);
  const top = element("div", "card-top");
  top.append(element("span", "type-label", typeLabel(event)), saveButton(event));
  const title = element("button", "event-title", event.title);
  title.addEventListener("click", () => openEvent(event));
  const time = element("p", "card-time", timeRange(event));
  if (event.end.slice(0, 10) !== dayOf(event)) time.append(element("span", "overnight", "overnight"));
  const host = event.description.match(/^With:\s*(.+)$/m)?.[1];
  const bottom = element("div", "card-bottom");
  bottom.append(element("span", "location", event.venue));
  article.append(top, title, time);
  if (host) article.append(element("p", "card-host", `With ${host}`));
  article.append(bottom);
  return article;
}

function groupBy(list, key) {
  const groups = new Map();
  for (const item of list) {
    const value = key(item);
    if (!groups.has(value)) groups.set(value, []);
    groups.get(value).push(item);
  }
  return groups;
}

function timeline(list) {
  const fragment = document.createDocumentFragment();
  for (const [start, items] of groupBy(list, event => event.start.slice(0, 16))) {
    const time = start.slice(11, 16);
    const label = scheduleDay(items[0]) !== dayOf(items[0]) ? `${time} (${shortDate.format(new Date(`${dayOf(items[0])}T12:00:00Z`))})` : time;
    const slot = element("section", "timeline-slot");
    slot.setAttribute("aria-label", `Events starting at ${label}`);
    const cards = element("div", "slot-cards");
    cards.append(...items.map(card));
    slot.append(element("div", "slot-time", label), cards);
    fragment.append(slot);
  }
  return fragment;
}

function venueView(list) {
  const fragment = document.createDocumentFragment();
  for (const [name, items] of [...groupBy(list, event => event.venue)].sort(([a], [b]) => a.localeCompare(b))) {
    const group = element("section", "venue-group");
    const header = element("header");
    const heading = element("div");
    heading.append(element("h3", "", name), element("p", "", `${items.length} ${items.length === 1 ? "event" : "events"}${items[0].address ? ` · ${items[0].address}` : ""}`));
    header.append(heading);
    if (items[0].address) {
      const directions = element("a", "", "Directions ↗");
      directions.href = mapUrl(items[0]);
      directions.target = "_blank";
      directions.rel = "noopener";
      header.append(directions);
    }
    const cards = element("div", "venue-cards");
    cards.append(...items.map(card));
    group.append(header, cards);
    fragment.append(group);
  }
  return fragment;
}

function timetable(list, day) {
  const fragment = document.createDocumentFragment();
  fragment.append(element("p", "timetable-hint", "Scroll across for more rooms, and down for later events. Tap an event for details."));
  const scroll = element("div", "timetable-scroll");
  scroll.tabIndex = 0;
  scroll.setAttribute("role", "region");
  scroll.setAttribute("aria-label", `Venue timetable for ${formatDay(day)}. Scroll to explore.`);
  const table = element("div", "timetable");
  const venues = [...groupBy(list, event => event.venue)].sort(([a], [b]) => a.localeCompare(b));
  const from = Math.floor(Math.min(...list.map(event => minutesOnDay(event.start, day))) / 60) * 60;
  const to = Math.ceil(Math.max(...list.map(event => minutesOnDay(event.end, day))) / 60) * 60;
  const height = Math.max(120, (to - from) * 2);
  table.style.gridTemplateColumns = `60px repeat(${venues.length}, minmax(180px, 1fr))`;
  table.style.minWidth = `${60 + venues.length * 180}px`;
  table.append(element("div", "table-corner", "CET"));
  for (const [name] of venues) table.append(element("div", "table-venue", name));
  const times = element("div", "table-times");
  times.style.height = `${height}px`;
  for (let time = from; time < to; time += 60) {
    const label = element("div", "hour-label", `${String(Math.floor(time / 60) % 24).padStart(2, "0")}:00${time >= 1440 ? " +1" : ""}`);
    label.style.top = `${(time - from) * 2}px`;
    times.append(label);
  }
  table.append(times);
  for (const [, items] of venues) {
    const column = element("div", "table-column");
    column.style.height = `${height}px`;
    for (const { event, start, end, lane, lanes } of layoutEvents(items, day)) {
      const button = element("button", `table-event ${event.type}`);
      if (end - start < 30) button.classList.add("compact");
      button.style.top = `${(start - from) * 2}px`;
      button.style.height = `${Math.max(1, (end - start) * 2 - 3)}px`;
      button.style.left = `calc(${lane / lanes * 100}% + 3px)`;
      button.style.width = `calc(${100 / lanes}% - 6px)`;
      button.setAttribute("aria-label", `${event.title}, ${typeLabel(event)}, ${timeRange(event)}, ${event.venue}${saved.has(event.id) ? ", saved" : ""}`);
      button.append(element("span", "table-type", typeLabel(event) + (saved.has(event.id) ? " ♥" : "")), element("strong", "", event.title), element("span", "", timeRange(event)));
      button.addEventListener("click", () => openEvent(event));
      column.append(button);
    }
    table.append(column);
  }
  scroll.append(table);
  fragment.append(scroll);
  return fragment;
}

function mapUrl(event) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${event.venue.split(":")[0]}, ${event.address}`)}`;
}

function updateDialogSave() {
  $("#dialog-save").textContent = saved.has(activeEvent.id) ? "♥ Saved · Remove" : "♡ Save to my programme";
  $("#dialog-save").setAttribute("aria-pressed", String(saved.has(activeEvent.id)));
}

function openEvent(event) {
  activeEvent = event;
  const type = $("#dialog-type");
  type.textContent = typeLabel(event);
  type.style.setProperty("--event-color", `var(--${event.type})`);
  type.style.setProperty("--event-tint", "#edf0e5");
  $("#dialog-title").textContent = event.title;
  $("#dialog-time").textContent = `${formatDay(dayOf(event))} · ${timeRange(event, false)} · CET`;
  $("#dialog-venue").textContent = [event.venue, event.address].filter(Boolean).join(" · ");
  $("#dialog-description").textContent = event.description || "No description has been published yet. See the official event page for details.";
  $("#dialog-cost").textContent = event.cost ? `Entry / suggested donation: ${event.cost}` : "Check the official event page for entry and donation details.";
  $("#dialog-source").href = event.url;
  $("#dialog-source").hidden = !event.url;
  $("#dialog-map").href = mapUrl(event);
  $("#dialog-map").hidden = !event.address;
  updateDialogSave();
  $("#event-dialog").showModal();
}

function syncUrl() {
  const url = new URL(location.href);
  if (explicitDay) url.searchParams.set("day", state.day);
  else url.searchParams.delete("day");
  for (const key of ["type", "venue", "view", "query"]) {
    if (state[key] && state[key] !== "all") url.searchParams.set(key, state[key]);
    else url.searchParams.delete(key);
  }
  if (state.savedOnly) url.searchParams.set("saved", "1");
  else url.searchParams.delete("saved");
  history.replaceState(null, "", url);
}

function render() {
  const list = filterEvents(events, state, saved);
  $("#day-heading").textContent = state.day === "all" ? "The whole festival" : formatDay(state.day);
  $("#result-count").textContent = `${list.length} ${list.length === 1 ? "event" : "events"}${state.savedOnly ? " in your programme" : ""}${state.day === "all" ? ` · ${days.length} days` : ""}`;
  $("#saved-count").textContent = saved.size;
  $("#saved-toggle").setAttribute("aria-pressed", String(state.savedOnly));
  document.querySelectorAll("[data-day]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.day === state.day)));
  document.querySelectorAll("[data-type]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.type === state.type)));
  document.querySelectorAll("[data-view]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.view === state.view)));
  const root = $("#events");
  root.replaceChildren();
  if (!list.length) {
    const empty = element("div", "empty-state");
    empty.append(element("h3", "", state.savedOnly && !saved.size ? "No saved events yet." : "No matching events."),
      element("p", "", state.savedOnly && !saved.size ? "Tap the heart on any event to build your own programme." : "Try another day, venue, or event type."));
    const reset = element("button", "secondary-button", "Show all events");
    reset.addEventListener("click", () => {
      Object.assign(state, { day: "all", type: "all", venue: "all", query: "", savedOnly: false });
      explicitDay = true;
      $("#search").value = "";
      $("#venue").value = "all";
      render();
    });
    empty.append(reset);
    root.append(empty);
  } else {
    for (const [day, items] of groupBy(list, scheduleDay)) {
      if (state.day === "all") root.append(element("h3", "day-group-heading", formatDay(day)));
      root.append(state.view === "timetable" ? timetable(items, day) : state.view === "venues" ? venueView(items) : timeline(items));
    }
  }
  syncUrl();
}

function buildControls() {
  const strip = $("#days");
  const all = element("button", "day-button all-days-button");
  all.dataset.day = "all";
  all.append(element("span", "weekday", "THE FULL WEEK"), element("span", "date", "All days"), element("span", "day-count", `${events.length} events`));
  strip.replaceChildren(all);
  for (const day of days) {
    const date = new Date(`${day}T12:00:00Z`);
    const button = element("button", "day-button");
    button.dataset.day = day;
    const count = events.filter(event => scheduleDay(event) === day).length;
    const countLabel = `${count} ${count === 1 ? "event" : "events"}`;
    button.setAttribute("aria-label", `${formatDay(day)}, ${countLabel}`);
    button.append(element("span", "weekday", new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(date)),
      element("span", "date", shortDate.format(date)),
      element("span", "day-count", countLabel));
    strip.append(button);
  }
  for (const name of [...new Set(events.map(event => event.venue))].sort((a, b) => a.localeCompare(b))) {
    const option = element("option", "", name);
    option.value = name;
    $("#venue").append(option);
  }
}

function restoreState() {
  const params = new URLSearchParams(location.search);
  const requestedDay = params.get("day");
  explicitDay = requestedDay === "all" || days.includes(requestedDay);
  state.day = initialDay(days, requestedDay);
  if (Object.hasOwn(TYPES, params.get("type"))) state.type = params.get("type");
  if (events.some(event => event.venue === params.get("venue"))) state.venue = params.get("venue");
  if (["timeline", "venues", "timetable"].includes(params.get("view"))) state.view = params.get("view");
  state.query = params.get("query") || "";
  state.savedOnly = params.get("saved") === "1";
  $("#search").value = state.query;
  $("#venue").value = state.venue;
}

async function init() {
  try {
    const response = await fetch("./data/events.json");
    if (!response.ok) throw new Error(`Programme download failed (HTTP ${response.status}).`);
    const data = await response.json();
    if (data.timezone !== "Europe/Berlin" || !Array.isArray(data.events) || !data.events.length) throw new Error("The programme snapshot is empty or invalid.");
    events = data.events.map(event => {
      if (!Number.isInteger(event.id) || typeof event.title !== "string" || !Object.hasOwn(TYPES, event.type) ||
          ![event.start, event.end, event.startUtc, event.endUtc].every(value => typeof value === "string" && Number.isFinite(Date.parse(value))) ||
          Date.parse(event.endUtc) <= Date.parse(event.startUtc) || !Array.isArray(event.categories) ||
          !Array.isArray(event.types) || !event.types.every(type => Object.hasOwn(TYPES, type)) ||
          ![event.venue, event.address, event.description, event.cost].every(value => typeof value === "string")) {
        throw new Error("The programme contains an invalid event.");
      }
      return { ...event, title: plainText(event.title), venue: plainText(event.venue), description: plainText(event.description), cost: plainText(event.cost), categories: event.categories.map(plainText), url: safeUrl(event.url) };
    });
    days = [...new Set(events.map(scheduleDay))].sort();
    readSaved();
    saved = new Set([...saved].filter(id => events.some(event => event.id === id)));
    buildControls();
    restoreState();
    $("#updated").textContent = `Snapshot updated ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(new Date(data.updatedAt))} CET.`;
    render();
    const selectedDay = $(`[data-day="${state.day}"]`);
    const strip = $("#days");
    if (selectedDay) strip.scrollLeft = selectedDay.offsetLeft - strip.offsetLeft - (strip.clientWidth - selectedDay.offsetWidth) / 2;
  } catch (error) {
    console.error("Could not load festival programme:", error);
    const message = element("div", "empty-state");
    message.setAttribute("role", "alert");
    message.append(element("h3", "", "The programme couldn’t load."), element("p", "", "Please check your connection and try again. The official programme is still available."));
    const retry = element("button", "secondary-button", "Try again");
    retry.addEventListener("click", () => location.reload());
    const source = element("a", "", "Official programme ↗");
    source.href = "https://tuebingen.folkmarathon.org/events/";
    message.append(retry, element("p"), source);
    $("#events").replaceChildren(message);
    $("#day-heading").textContent = "Programme unavailable";
    $("#result-count").textContent = "Could not load the event snapshot";
  } finally {
    $("#events").setAttribute("aria-busy", "false");
  }
}

$("#days").addEventListener("click", event => {
  const button = event.target.closest("[data-day]");
  if (!button) return;
  state.day = button.dataset.day;
  explicitDay = true;
  render();
});
$("#types").addEventListener("click", event => {
  const button = event.target.closest("[data-type]");
  if (!button) return;
  state.type = button.dataset.type;
  render();
});
$(".view-toggle").addEventListener("click", event => {
  const button = event.target.closest("[data-view]");
  if (!button) return;
  state.view = button.dataset.view;
  render();
});
$("#venue").addEventListener("change", event => { state.venue = event.target.value; render(); });
$("#search").addEventListener("input", event => { state.query = event.target.value; render(); });
$("#saved-toggle").addEventListener("click", () => { state.savedOnly = !state.savedOnly; render(); });
$("#about-open").addEventListener("click", () => $("#about-dialog").showModal());
$("#about-close").addEventListener("click", () => $("#about-dialog").close());
$("#about-dialog").addEventListener("keydown", event => {
  if (event.key === "Escape") {
    event.preventDefault();
    event.currentTarget.close();
  }
});
$("#dialog-close").addEventListener("click", () => $("#event-dialog").close());
$("#event-dialog").addEventListener("keydown", event => {
  if (event.key === "Escape") {
    event.preventDefault();
    event.currentTarget.close();
  }
});
$("#event-dialog").addEventListener("click", event => { if (event.target === event.currentTarget) {
  const bounds = event.currentTarget.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close();
} });
$("#event-dialog").addEventListener("close", () => { activeEvent = undefined; });
$("#dialog-save").addEventListener("click", () => saveEvent(activeEvent));
$("#dialog-calendar").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([calendarFile(activeEvent)], { type: "text/calendar;charset=utf-8" }));
  const link = element("a");
  link.href = url;
  link.download = `folk-marathon-${activeEvent.id}.ics`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
init();

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dayOf, scheduleDay, initialDay, filterEvents, layoutEvents, minutesOnDay, calendarFile, TYPES } from "../schedule.mjs";

const event = (id, start, end, extra = {}) => ({
  id, title: `Event ${id}`, type: "workshop", start: `2026-12-31T${start}:00`,
  end: `2026-12-31T${end}:00`, venue: "Sudhaus: Red Room", description: "With: Marie",
  categories: ["Vocal"], address: "Tübingen", url: "https://tuebingen.folkmarathon.org/",
  startUtc: "2026-12-31T09:00:00Z", endUtc: "2026-12-31T10:00:00Z", ...extra,
});

test("initial day follows the 07:00 Tübingen boundary unless explicitly requested", () => {
  const days = ["2026-12-27", "2026-12-28", "2027-01-01"];
  const nearMidnight = new Date("2026-12-27T23:30:00Z");
  assert.equal(initialDay(days, null, nearMidnight), "2026-12-27");
  assert.equal(initialDay(days, "2026-12-28", nearMidnight), "2026-12-28");
  assert.equal(initialDay(days, "all", nearMidnight), "all");
  assert.equal(initialDay(days, "invalid", nearMidnight), "2026-12-27");
  assert.equal(initialDay(days, null, new Date("2026-12-28T05:59:00Z")), "2026-12-27");
  assert.equal(initialDay(days, null, new Date("2026-12-28T06:00:00Z")), "2026-12-28");
  assert.equal(initialDay(days, null, new Date("2027-01-01T04:00:00Z")), "all");
  assert.equal(initialDay(days, null, new Date("2027-01-03T12:00:00Z")), "all");
});

test("only performances before 07:00 move to the previous festival day", () => {
  const performance = (id, time, extra = {}) => event(id, "23:00", "23:30", {
    type: "performance", start: `2027-01-01T${time}:00`, end: "2027-01-01T08:00:00", ...extra,
  });
  const midnight = performance(1, "00:00");
  const early = performance(2, "06:59");
  const cutoff = performance(3, "07:00");
  const jam = performance(4, "01:00", { type: "jam" });
  const allDay = performance(5, "00:00", { allDay: true });
  const evening = event(6, "23:00", "23:30", { type: "performance" });
  assert.equal(dayOf(early), "2027-01-01");
  assert.deepEqual([midnight, early, cutoff, jam, allDay].map(scheduleDay),
    ["2026-12-31", "2026-12-31", "2027-01-01", "2027-01-01", "2027-01-01"]);
  const list = [early, cutoff, jam, midnight, evening, allDay];
  assert.deepEqual(filterEvents(list, { day: "2026-12-31" }).map(item => item.id), [6, 1, 2]);
  assert.deepEqual(filterEvents(list, { day: "2027-01-01" }).map(item => item.id), [5, 4, 3]);
  assert.deepEqual(filterEvents(list, { day: "all" }).map(item => item.id), [6, 1, 2, 5, 4, 3]);
  assert.equal(layoutEvents([early], "2026-12-31")[0].start, 1859);
});

test("filters combine day, type, venue, decoded search, and saved programme", () => {
  const list = [
    event(1, "10:00", "11:00", { title: "Música con Señas" }),
    event(2, "09:00", "10:00", { type: "jam" }),
    event(3, "11:00", "12:00", { venue: "Epplehaus" }),
  ];
  assert.deepEqual(filterEvents(list, { day: "2026-12-31", type: "workshop", venue: "Sudhaus: Red Room", query: " SEÑAS ", savedOnly: true }, new Set([1])).map(item => item.id), [1]);
  assert.deepEqual(filterEvents(list, { query: "marie" }).map(item => item.id), [2, 1, 3]);
  assert.equal(filterEvents(list, { day: "2027-01-01" }).length, 0);
  assert.equal(filterEvents(list, { savedOnly: true }).length, 0);
});

test("overnight timetable uses next-day minutes across the year boundary", () => {
  assert.equal(minutesOnDay("2027-01-01T03:00:00", "2026-12-31"), 1620);
  const night = event(1, "23:00", "23:30", { end: "2027-01-01T03:00:00" });
  assert.equal(layoutEvents([night], "2026-12-31")[0].end, 1620);
});

test("interest groups appear in both official workshop and other filters without duplicates", () => {
  const gathering = event(1, "11:30", "12:45", { type: "other", types: ["workshop", "other"], categories: ["Gathering", "Workshop"] });
  assert.equal(filterEvents([gathering], { type: "workshop" }).length, 1);
  assert.equal(filterEvents([gathering], { type: "other" }).length, 1);
  assert.equal(filterEvents([gathering], { type: "all" }).length, 1);
});

test("overlapping events occupy separate lanes; touching intervals do not", () => {
  const list = [event(1, "10:00", "12:00"), event(2, "10:30", "11:00"), event(3, "11:00", "12:30"), event(4, "12:30", "13:00")];
  const result = layoutEvents(list, "2026-12-31");
  assert.deepEqual(result.map(item => [item.event.id, item.lane, item.lanes]), [[1, 0, 2], [2, 1, 2], [3, 1, 2], [4, 0, 1]]);
  assert.deepEqual(layoutEvents([], "2026-12-31"), []);
});

test("calendar export preserves UTC times, escapes fields, and folds UTF-8 lines", () => {
  const text = calendarFile(event(1, "10:00", "11:00", { title: "Music, dance; together\\again", description: "Line 1\n" + "ü".repeat(90) }));
  assert.match(text, /DTSTART:20261231T090000Z\r\n/);
  assert.match(text, /SUMMARY:Music\\, dance\\; together\\\\again/);
  assert.match(text, /DESCRIPTION:Line 1\\n/);
  assert.ok(text.split("\r\n").every(line => Buffer.byteLength(line) <= 75));
  assert.ok(text.endsWith("END:VCALENDAR\r\n"));
});

test("published snapshot contains unique valid events and retains official sources", async () => {
  const data = JSON.parse(await readFile(new URL("../data/events.json", import.meta.url), "utf8"));
  assert.ok(data.events.length > 0);
  assert.equal(new Set(data.events.map(item => item.id)).size, data.events.length);
  for (const item of data.events) {
    assert.ok(Object.hasOwn(TYPES, item.type));
    assert.ok(Date.parse(item.endUtc) > Date.parse(item.startUtc), item.title);
    assert.match(item.url, /^https:\/\/tuebingen\.folkmarathon\.org\/event\//);
    assert.equal(Date.parse(item.startUtc), Date.parse(`${item.start}+01:00`));
  }
});

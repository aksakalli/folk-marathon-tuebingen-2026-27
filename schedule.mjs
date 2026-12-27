export const TYPES = {
  workshop: "Workshop",
  performance: "Performance",
  jam: "Jam",
  other: "Other",
};

export function dayOf(event) {
  return event.start.slice(0, 10);
}

function previousDay(day) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function scheduleDay(event) {
  const day = dayOf(event);
  const performance = event.type === "performance" || event.types?.includes("performance");
  return !event.allDay && performance && Number(event.start.slice(11, 13)) < 7 ? previousDay(day) : day;
}

export function initialDay(days, requestedDay, now = new Date()) {
  if (requestedDay === "all" || days.includes(requestedDay)) return requestedDay;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const value = type => parts.find(part => part.type === type).value;
  const today = `${value("year")}-${value("month")}-${value("day")}`;
  const festivalDay = Number(value("hour")) < 7 ? previousDay(today) : today;
  return days.includes(festivalDay) ? festivalDay : "all";
}

export function filterEvents(events, { day = "all", type = "all", venue = "all", query = "", savedOnly = false }, saved = new Set()) {
  const needle = query.trim().toLocaleLowerCase();
  return events.filter(event =>
    (day === "all" || scheduleDay(event) === day) &&
    (type === "all" || event.type === type || event.types?.includes(type)) &&
    (venue === "all" || event.venue === venue) &&
    (!savedOnly || saved.has(event.id)) &&
    (!needle || [event.title, event.venue, event.description, ...event.categories].join(" ").toLocaleLowerCase().includes(needle))
  ).sort((a, b) => scheduleDay(a).localeCompare(scheduleDay(b)) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}

export function minutesOnDay(timestamp, day) {
  const date = Date.parse(`${timestamp.slice(0, 10)}T00:00:00Z`);
  const base = Date.parse(`${day}T00:00:00Z`);
  return (date - base) / 60_000 + Number(timestamp.slice(11, 13)) * 60 + Number(timestamp.slice(14, 16));
}

// Connected overlapping intervals share lane widths, without hiding simultaneous events.
export function layoutEvents(events, day) {
  const sorted = events.map(event => ({
    event,
    start: minutesOnDay(event.start, day),
    end: minutesOnDay(event.end, day),
  })).sort((a, b) => a.start - b.start || b.end - a.end);
  const result = [];
  let group = [];
  let laneEnds = [];
  let groupEnd = -Infinity;
  const flush = () => {
    result.push(...group.map(item => ({ ...item, lanes: laneEnds.length })));
    group = [];
    laneEnds = [];
  };
  for (const item of sorted) {
    if (item.start >= groupEnd) flush();
    let lane = laneEnds.findIndex(end => end <= item.start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = item.end;
    group.push({ ...item, lane });
    groupEnd = Math.max(groupEnd, item.end);
  }
  flush();
  return result;
}

export function calendarFile(event) {
  const escape = value => value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
  const date = value => value.replace(/[-:]/g, "").replace(".000", "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Folk Marathon Companion//EN",
    "BEGIN:VEVENT", `UID:fm-${event.id}@tuebingen.folkmarathon.org`,
    `DTSTAMP:${date(new Date().toISOString().replace(/\.\d{3}Z$/, "Z"))}`,
    `DTSTART:${date(event.startUtc)}`, `DTEND:${date(event.endUtc)}`,
    `SUMMARY:${escape(event.title)}`, `LOCATION:${escape([event.venue, event.address].filter(Boolean).join(", "))}`,
    `DESCRIPTION:${escape(event.description)}`, `URL:${event.url}`, "END:VEVENT", "END:VCALENDAR",
  ];
  // iCalendar folds at 75 UTF-8 octets, not 75 JavaScript characters.
  return lines.map(line => {
    let folded = "";
    let bytes = 0;
    for (const char of line) {
      const size = new TextEncoder().encode(char).length;
      if (bytes + size > 75) {
        folded += "\r\n ";
        bytes = 1;
      }
      folded += char;
      bytes += size;
    }
    return folded;
  }).join("\r\n") + "\r\n";
}

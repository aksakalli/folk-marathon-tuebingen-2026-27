# Folk Marathon Tübingen programme

A mobile-friendly, unofficial companion to the [official programme](https://tuebingen.folkmarathon.org/programme/). Plain HTML, CSS, and JavaScript: no framework, database, build step, or runtime API dependency.

## Features

- Timeline, venue groups, and a time-scaled, horizontally scrollable venue timetable.
- Day, category, venue, and text filters; shareable filter URLs.
- A personal programme saved locally in the visitor's browser.
- Event details, directions, official source links, and `.ics` calendar downloads.
- Keyboard navigation, responsive phone layout, and print styling.

All times are **Europe/Berlin (CET)**, regardless of the visitor's timezone. Performances starting from midnight until 06:59 are grouped with the previous festival day; their actual start date is shown. Other events remain on the calendar day they start. Overnight events show their end date and extend beyond midnight in the timetable. Before 07:00 the initial view opens the previous festival day; otherwise it opens today's festival day. If that day has no events, it shows all days. A day specified in the URL takes precedence. This edition includes a related external event on 27 December, before the festival's 28 December–2 January dates.

## Local preview

Serve this directory with a static HTTP server (ES modules and JSON fetching require HTTP, not `file://`):

```sh
python3 -m http.server 8000
```

Open <http://localhost:8000>. The site works under a GitHub Pages repository subpath too.

## Updating the programme

Node.js 22 or newer:

```sh
node scripts/update-data.mjs
node --test
```

The refresh script reads **every page** of the official WordPress Events Calendar REST API for 27 December 2026–3 January 2027. It checks the total count, deduplicates IDs, and only writes `data/events.json` after a successful complete download. An API failure leaves the existing snapshot untouched.

`data/events.json` is the editable source for the static site. Each event stores its ID, title, primary `type` and filter memberships `types` (`workshop`, `performance`, `jam`, `other`), local and UTC start/end, venue, address, description, cost, categories, and official URL. The importer preserves source HTML text; the browser displays descriptions as plain text, never as live HTML. Event types follow source category slugs: workshops first, jams/late-night parties next, dancing/listening/balfolk performances next, otherwise other. Gatherings belong to both workshops and other, matching the official filtered pages, but appear only once in the full programme. Entry restrictions and provisional end times remain in descriptions.

Refreshing replaces manual JSON edits. If maintaining your own snapshot, remove the refresh step and schedule from the workflow. The date range and timezone checks are intentionally specific to this winter festival edition.

## GitHub Pages

### Recommended: GitHub Actions

1. Put these files in a GitHub repository on its `main` branch.
2. In **Settings → Pages → Build and deployment**, choose **GitHub Actions**.
3. Push to `main`, or run **Refresh programme and deploy Pages** manually from Actions.

The included workflow refreshes the source data, runs the tests, and deploys only the static assets. It also refreshes daily at 05:17 UTC. A failed refresh fails deployment rather than publishing a misleading empty programme; the last successful deployment stays available. Scheduled refreshes update the deployed snapshot, not the committed JSON. GitHub scheduled workflows run only on the default branch and may be delayed. Disable the schedule after the festival.

If `configure-pages` reports “Get Pages site failed” or “Not Found”, enable Pages using **Settings → Pages → Build and deployment → GitHub Actions**, then rerun the workflow.

### Alternative: `gh-pages` branch

Publish `index.html`, `styles.css`, `app.mjs`, `schedule.mjs`, `logo.png`, and `data/events.json` at the root of a `gh-pages` branch. Choose **Deploy from a branch → gh-pages → / (root)** in Pages settings. Refresh data locally and push changes when needed; disable the Actions workflow to avoid two competing deployments.

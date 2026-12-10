# The numbers

How much CircuitPlan is used, drawn as one page to show sponsors. It comes from the daily counts described in
[privacy](privacy.md#how-much-it-is-used) and is fetched and drawn on your own computer. The site never serves
it.

## Once

1. In the Cloudflare dashboard, open **My Profile**, then **API Tokens**, then **Create Token**, then
   **Create Custom Token**.
   - Name: `circuitplan numbers`
   - An account policy for your account, with **D1: Read** and **Account Analytics: Read**.
   - A zone policy for your site's domain, with **Analytics: Read**.
   - Nothing else: the token can then only read. Create it and copy the token. Cloudflare shows it only once.
2. Find your account ID, in the dashboard's address (`dash.cloudflare.com/<account id>/...`), and the zone ID, on
   the domain's Overview page, in the right column under API.
3. Put them in `.env.local` (which git never sees):

   ```
   CLOUDFLARE_ACCOUNT_ID=...
   CLOUDFLARE_D1_TOKEN=...
   CLOUDFLARE_ZONE_ID=...
   ```

   Without the zone ID it still draws everything but the site's visitors.

## Each time

```
npm run numbers
```

It keeps the counts in `launch/numbers/latest.json` and draws `launch/numbers/report.html`; today is drawn too,
marked as so far. Cloudflare's analytics forgets the site's visitors after about a week, so every day it gives is
kept in `launch/numbers/visitors.json`: run it at least once a week (Windows Task Scheduler can run it each
evening) and no day is lost. Open the page in a browser and use Print, Save as PDF to send it. All of it stays out
of git. `npm run numbers -- --sample` draws the same page from made-up numbers, and says so, and
`npm run numbers -- --from launch/numbers/latest.json` draws it again without fetching.

## Numbers from other places

Some numbers live elsewhere, and some of those places keep only the last few days, so save them early:

- **GitHub**: the repository's Insights, Traffic: views, visitors and clones a day (each chart has a CSV button),
  and the sites visitors came from. It keeps 14 days.
- **Anthropic Console**: Usage and Cost: what the reading cost each day.

Put the ones to show in `launch/numbers/before.json`. The page shows them apart, under its title: a tile for each
of `tiles`, a line chart for each name in `days`, and bars for each of `tables`:

```json
{
  "title": "On GitHub",
  "note": "From GitHub's traffic page.",
  "tiles": [["Clones in 14 days", 396]],
  "days": [{ "day": "2026-12-07", "Views on GitHub": 763, "Clones": 163 }],
  "tables": [{ "title": "Where GitHub visitors came from", "label": "Site", "unit": "Visitors", "rows": [["reddit.com", 107, "139 views"]] }]
}
```

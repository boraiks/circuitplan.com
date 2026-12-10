# The numbers

How much CircuitPlan is used, drawn as one page to show sponsors. It comes from the daily counts described in
[privacy](privacy.md#how-much-it-is-used) and is fetched and drawn on your own computer. The site never serves
it.

## Once

1. In the Cloudflare dashboard, open **My Profile**, then **API Tokens**, then **Create Token**, then
   **Create Custom Token**.
   - Name: `circuitplan numbers`
   - Permissions: **Account**, **D1**, **Read**. Nothing else: the token can then only read.
   - Account Resources: **Include**, your account.
   - Create it and copy the token. Cloudflare shows it only once.
2. Find your account ID. It is in the dashboard's address (`dash.cloudflare.com/<account id>/...`) and in the right
   column of **Workers & Pages**.
3. Put both in `.env.local` (which git never sees):

   ```
   CLOUDFLARE_ACCOUNT_ID=...
   CLOUDFLARE_D1_TOKEN=...
   ```

## Each time

```
npm run numbers
```

It keeps a copy of the counts in `launch/numbers/<day>.json` and draws `launch/numbers/report.html`. Open the page
in a browser and use Print, Save as PDF to send it. Both stay out of git. `npm run numbers -- --sample` draws the
same page from made-up numbers, and says so. `npm run numbers -- --from launch/numbers/<day>.json` draws it again
from a copy kept before.

## Numbers from before the counts began

The counts begin the day this version is deployed. Older numbers live in other places, and some of those keep
only the last few days, so save them early:

- **GitHub**: the repository's Insights, Traffic: views and unique visitors per day, for the last 14 days only.
- **Cloudflare**: the circuitplan.com domain's Analytics: unique visitors and requests per day.
- **Anthropic Console**: Usage and Cost: what the reading cost each day.

Put the ones to show in `launch/numbers/before.json`, one line chart for each name. The page shows them apart,
under "Before the counts began":

```json
{
  "note": "From Cloudflare analytics and GitHub traffic.",
  "days": [
    { "day": "2026-12-06", "Visitors (Cloudflare)": 1200, "Views on GitHub": 480 },
    { "day": "2026-12-07", "Visitors (Cloudflare)": 2900, "Views on GitHub": 1160 }
  ]
}
```

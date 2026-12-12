# Looking after community posts

Reports from three networks hide a post until we have looked at it. Posts are rows of the `links` table in the D1 database. In its console:

```sql
-- the most reported first
SELECT name, title, reports FROM links WHERE reports > 0 ORDER BY reports DESC;
-- take a post off for good: it can't be posted again, its short link still opens
UPDATE links SET listed = -1 WHERE name = 'k7Qm2xP';
-- keep a post on whatever the reports
UPDATE links SET listed = 2 WHERE name = 'k7Qm2xP';
-- show a hidden post again
UPDATE links SET reports = 0 WHERE name = 'k7Qm2xP';
```

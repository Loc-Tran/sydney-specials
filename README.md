# Sydney Specials

Finds restaurant, pub and café specials across Greater Sydney automatically, with no manual data entry, and costs **$0** to run.

## How it works

```
GitHub Actions (daily, free)
  1. OpenStreetMap / Overpass → ~2,400 Sydney restaurants, cafés, pubs & bars with websites
  2. Crawl each venue's website (respects robots.txt) and follow "Specials",
     "Happy Hour", "What's On" and "Deals" links
  3. Pull out specials (price, days, times, category) with pattern rules
  4. AI clean-up pass (GitHub Models, free) drops menu items and noise and writes tidy titles
  5. Commit data → build the React site → deploy to GitHub Pages
```

- Venues that had specials are re-checked every 2 days; others every 6 days.
- A special that isn't re-confirmed within 21 days disappears.
- Chains (one website shared by 4+ venues) and Facebook/Instagram-only venues are skipped.

## Hosting it for free (one-time, about 5 minutes)

1. Create a **public** repo on GitHub (public repos get free Pages and unlimited Actions minutes).
2. Push this folder:
   ```sh
   git remote add origin https://github.com/<you>/sydney-specials.git
   git push -u origin main
   ```
3. Repo **Settings → Pages → Source: GitHub Actions**.
4. **Actions** tab → "Crawl specials & deploy" → **Run workflow**.

The site goes live at `https://<you>.github.io/sydney-specials/` and refreshes every day without you touching it.

## Run locally

```sh
npm install
npm run crawl          # refresh data (MAX_VENUES=50 npm run crawl for a quick test)
npm run dev            # http://localhost:5173
```

Optional: turn on the AI clean-up locally with any OpenAI-compatible endpoint:
`LLM_API_KEY=… LLM_BASE_URL=… LLM_MODEL=… npm run crawl`
(e.g. a GitHub token with `models:read`, or a free Google Gemini key with
`LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai` and `LLM_MODEL=gemini-2.5-flash`).

## Layout

| Path | What |
| --- | --- |
| `crawler/` | Venue discovery (`overpass.ts`), polite fetching (`fetch.ts`, `robots.ts`), extraction (`extract.ts`), AI pass (`llm.ts`), orchestration (`run.ts`) |
| `src/` | React + Leaflet frontend |
| `public/data/specials.json` | Data the site reads (generated) |
| `data/` | Crawler state and cached venue list (generated) |

## Known limits

- Specials that only appear in Instagram posts, images or PDFs aren't picked up.
- Without the AI pass (e.g. local runs with no key) some noise gets through. Every card links to its source.
- GitHub pauses scheduled workflows in repos with no activity for 60 days. The bot's daily data commits normally count as activity; if it ever pauses, click "Enable workflow" in the Actions tab.

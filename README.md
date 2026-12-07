# Atlas

Worldwide business and place discovery using Leaflet, Overture Maps, and free GeoNames city coordinates.

## Run locally

Use Node.js 24 or newer. Run `npm install`, then `npm start`, and open http://127.0.0.1:3000. Run `npm test` for automated checks. A static HTTP server cannot serve the data API.

Every page visit offers **Use my current location**, **Enter a city instead**, and **Skip and explore New York**, even when a location was chosen previously. The site has no account sign-in flow, so a new visit/reload is the session boundary. The browser geolocation request runs after the visitor chooses current location, uses fresh coordinates (`maximumAge: 0`), and centers the map at neighborhood zoom with the saved interest filter. Browsers control whether their native permission popup appears again after an earlier grant or denial; Atlas always shows its own three-choice dialog. Permission denial, timeout, and unavailable geolocation open manual city entry. Skip or Escape on the initial dialog chooses New York. A late geolocation or city-search result cannot override manual entry, Skip, or a canceled edit. No map data loads before location and interest choices are complete.

Use **Change location** beside the filters to choose a new device location or city during a visit. Cancel or Escape during an edit keeps the current location. City labels and shortcuts can remain in browser storage, but never bypass the next visit's location chooser. Device coordinates stay in session memory; old device-location snapshots are removed. Choosing manual entry or Skip during an edit clears the personal marker and its accuracy circle. Ordinary panning, company-detail navigation, and **Explore the world** leave the current location and distance origin intact. Storage failures show a persistent notice and leave exploration available during the current visit.

On the first visit in a browser, an interest chooser appears **before** the location dialog. Choose one or more categories, or explicitly choose **Show all categories**. Interests and the current category filter are saved locally under `atlas-interest-preferences`; returning visits restore these interests while still asking for a location. Allow, manual entry, and Skip all preserve the active interest filter. **Your interests** combines the selected categories without duplicating records that belong to more than one category. Use **Choose categories** beside the filters to edit interests, or switch to a single category or all categories in the dropdown. Canceling an edit preserves the filter. Reset restores all categories. Invalid interest preferences re-open the chooser, and blocked browser storage still allows filtering during the visit. Preferences are specific to this browser and site origin; account login and cross-device preference syncing are not implemented.

The main search is a single **Search companies or places** field. Type a company name such as `Google`; an exact company-name match appears as one suggestion instead of many branch rows. If no exact match exists, up to eight distinct matching names appear. Company suggestions show names only; selecting one opens its right-side location list with **Closest location** selected by default. Distance, category, city/address, website, and name-sort filters apply before pagination, with 50 records per page. Selecting a location opens its details and moves the map there; **Back to company locations** preserves the list and filters. Typing a new query closes the previous company panel. Source brand IDs and reviewed official aliases link imported branches to a stable company ID; other records retain unverified name grouping. Selecting a company preserves saved interests and the saved starting location.

City and town suggestions appear under **Places**, with region and country labels. Selecting a place pans to it, clears the previous company and category filters, includes locations without websites, and loads all available categories in the visible area. City navigation starts at zoom 14; the place label remains in the search field without filtering companies by that text. The selected place becomes the starting location for this visit; saved interests remain available through **Your interests**. Submitting an unambiguous city/place query navigates directly; a name shared by a company and place offers labeled choices. For landmarks and addresses absent from the local city index, press Enter or the search arrow to request a Photon/OpenStreetMap lookup. These requests run only on submission, are cached for a day, and are spaced at least one second apart. The public Photon service has no availability guarantee and can throttle heavy usage; see its [usage terms](https://github.com/komoot/photon#demo-server). City lookup remains local when external lookup fails. Results cover loaded locations in the map view, not a verified complete inventory of every company within city boundaries; pan to discover additional areas.

Use **Change location**, manual city entry, or the city shortcuts to choose a place. The main search stays empty when a starting location is chosen through the location dialog; selecting a place in the main search shows its label. Place lookup in the location dialog supports aliases, region/country qualifiers, and the bundled GeoNames cities500 dataset. It does not cover every tiny settlement, street address, or landmark. Category dropdowns and the remembered interest chooser remain available separately. Panning at zoom 14 or higher loads nearby businesses; **Explore the world** zooms out for navigation.

Nearby locations merge into numbered clusters, with small clusters merging into larger ones as you zoom out. Clicking a circle opens a right-side list of its loaded members without automatically zooming or spreading them. The list supports search across every member and pages of 50 entries; open a location's details and use **Back to group list** to return. The list follows active category and text filters. A circle can represent nearby buildings or shared coordinates; it does not establish that all its records occupy the same building. Zoom manually to split groups, or use **Zoom to locations** in the panel. At maximum zoom, that action can spread overlapping pins. Explored locations stay in memory for the current visit and are deduplicated by ID; zooming out preserves them instead of querying the entire world. Cluster counts represent loaded locations matching the active filters, not a complete count of all companies in an unexplored area. The sidebar lists matches in the current viewport; the map header reports all loaded matches.

A granted device-location request draws a glowing **Spider-Man** emblem by default and a separate accuracy circle using browser-reported accuracy in meters. These layers are independent of business markers, category filters, and clusters. Use **Customize** beside **Your map logo**, or click the personal marker, to open a searchable library of **110 Marvel/DC hero emblems**. These are locally drawn emblems, including shared team symbols, rather than an exhaustive catalog of every published character. Filter by universe, change the glow color, or upload a PNG/JPG/WebP/SVG up to 150 KB. The selected logo, custom image, and glow color persist under `atlas-marker-preferences`; coordinates never persist with these preferences. Uploaded images stay in browser storage and are not sent to the server. **Reset to Spider-Man** restores the default. Reduced-motion preferences disable the expanding glow animation. A typed city or New York fallback never claims a precise personal position and therefore has no personal marker. Plain company searches and the sidebar calculate straight-line distances from the freshly shared device location, otherwise the chosen city, otherwise the map center or New York. Selecting company branches or panning does not move the distance origin.

## Global data

`GET /api/world?bbox=south,west,north,east` reads the visible area from Overture's worldwide Places PMTiles archive through HTTP range requests. It decodes the relevant zoom-14 vector tiles, clips points to the viewport, and deduplicates tile-border overlaps by Overture ID. Every returned location is drawn using Leaflet.markercluster; the sidebar shows the first 200 matches in view and supports filtering. Marker updates use bulk insertion and preserve the current group when the filtered records have not changed. Queries spanning more than 64 detail tiles require zooming in. Map browsing streams visible tiles; company search uses the separately downloaded full release described below.

Category filters follow Overture taxonomy paths rather than company-name keywords. `data/taxonomy.csv` is the official 2026-09-23.0 taxonomy snapshot, downloaded from https://docs.overturemaps.org/taxonomy/2026-09-23.0/taxonomy.csv. `node scripts/build-categories.mjs` rebuilds the browser classification bundle, `dist/categories.js`. Newly normalized records retain the primary category and hierarchy. Cached records and old bookmarks can be classified through the bundled taxonomy using their existing industry label. Unrecognized records appear under **Other places**, and records can belong to multiple broad filters (for example, restaurants also belong to food and drink). A location classified only as a generic business office cannot be identified as a tech company without additional source information.

The release is discovered through Overture's public STAC catalog when the server initializes; the discovery cache lasts one day across restarts. If discovery is unavailable, the verified 2026-09-23.1 release is used. `GET /api/world/info` reports the current release. Tiles are read through at most four parallel workers per request, reused in memory, and stored in ignored `data/world/` files. Local cache storage grows as new areas are explored. There is no paid cloud account or API key for this data source. Internet access is required for uncached areas and map backgrounds. The public PMTiles archives are intended for data inspection; production serving requires a separate hosting plan or a locally managed copy.

The dataset contains businesses **and other places**, such as institutions and amenities. It is not a complete worldwide company registry. Records can be missing, duplicated, stale, or closed. Vector-tile coordinates are approximate; source release, last-fetched date, and recorded operating status are shown in the detail panel. Imported company locations also appear in map-area results. Brand/branch association is supported when source evidence exists; full corporate hierarchies are not connected. Public job listings use the separate sources described below.

## Job openings

Company panels include a **Job openings** section. Location details show company-wide jobs with an optional **Matched to this address** filter. Search openings by keyword, source location text, and workplace type; results paginate in groups of 10. Job descriptions render as text and application links open the employer's website. Company location filters and job filters are independent.

The first release supports published jobs from [Greenhouse](https://docs.greenhouse.io/job-board.html), [Lever](https://github.com/lever/postings-api), and [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api). These public listing endpoints need no employer API credentials. Only Ashby records marked `isListed: true` are imported. Lever follows every page and supports its global and EU hosts. A malformed response or incomplete snapshot preserves earlier jobs.

Selecting a company with a recorded website checks for job sources once. Discovery follows careers links actually present on that site, including hosted-board embeds and API URLs, with at most eight pages and two link levels. It checks robots exclusions, upgrades recorded HTTP websites to HTTPS, validates public DNS addresses, and pins those addresses to outbound connections. **Find openings** retries discovery. **Add careers page** accepts a company careers page or a Greenhouse/Lever/Ashby board URL when automatic discovery cannot identify a supported source. Sources added directly retain that fact in their provenance. Job-source connections apply to the selected Atlas identity; name grouping does not verify corporate or franchise ownership.

Discovery is bounded and does not execute third-party JavaScript. Custom careers frontends, unsupported hiring systems, missing websites, and private jobs require additional connectors or a directly supplied supported board. `unsupported`, `unconnected`, `pending`, `error`, `stale`, and successfully checked empty results have different statuses. An empty result does not establish that an employer is not hiring.

Jobs, source mappings, source location evidence, and sync history persist in ignored `data/jobs.sqlite` files. The Atlas server refreshes connected sources every six hours while running, through two background workers. No company API or job feed is downloaded per branch. There is no scheduled refresh while both the server and standalone watcher are stopped. API reads use the stored snapshot; selecting a company can enqueue initial discovery. Failures keep saved openings visible. A job missing from a complete source snapshot is flagged immediately and closes only after another complete successful snapshot at least 24 hours later confirms it is still absent. Reappearing jobs reopen.

Precise branch association requires a street number/address, city, country, a unique Atlas match, and source brand or reviewed identity evidence. City-only and unverified-name matches stay company-wide. Matching currently runs only when the complete Atlas company-location result fits within 100 records; larger employers retain company-wide listings. This avoids assigning a job to a branch based on a truncated candidate list. No approximate job pins are added to the map.

Commands:

```powershell
npm run jobs:import -- discover "Company name" --company-id COMPANY_ID
npm run jobs:import -- discover "Company name" --company-id COMPANY_ID --careers-url https://example.com/careers
npm run jobs:import -- connect "Company name" https://jobs.lever.co/BOARD --company-id COMPANY_ID
npm run jobs:import -- file data/job-sources.json
npm run jobs:import -- check https://jobs.ashbyhq.com/BOARD
npm run jobs:refresh
npm run jobs:watch
npm run jobs:import -- status
```

`data/job-sources.json` contains a reviewed MongoDB board mapping for the existing local company identity. A live check imported **432 MongoDB postings** on December 7, 2026 UTC; that count changes with source updates. MongoDB's custom careers frontend required its board URL to be supplied directly. The registry supports multiple boards per employer and bulk config imports process each employer once after registering its boards. Stored source posting IDs are namespaced by provider/board; identical canonical posting URLs combine in the display while retaining provenance. Different requisitions are never combined merely because their titles match.

Read APIs: `GET /api/jobs?companyId=...&q=...&location=...&workplace=...&locationId=...&page=0&limit=10` and `GET /api/jobs/status`. `location` searches source text; `locationId` requires an established exact-address link. Same-origin `POST /api/jobs/discover` and `POST /api/jobs/refresh` accept `{companyId, company, website?, careersUrl?}` and return queue status immediately. Background jobs continue after closing a panel. Duplicate employer refresh requests coalesce, and manual requests have a 30-second cooldown.

Run `npm test` for ingestion, persistence, expiration, matching, network-boundary, API, and stale-panel checks. With the MongoDB mapping imported and Chrome installed, `node scripts/verify-jobs-browser.mjs` checks real company selection, jobs pagination, keyword filters, application links, location filters, and back navigation using a temporary server/profile. It saves an ignored screenshot at `data/imports/jobs-browser.png`. Set `ATLAS_PORT` to run an additional server on a different local port.

### Scanning all employers and local restaurants

`jobs:refresh` refreshes **already connected sources**. Use the persistent bulk-discovery queue to find sources across the database:

```powershell
# Index company identities and available websites, without fetching websites.
npm run jobs:bulk -- seed

# Process the next 20 eligible employers; repeat to resume the queue.
npm run jobs:bulk -- run --limit 20

# Process every pending eligible employer, with two workers and per-host pacing.
npm run jobs:bulk -- run --all

# Start with restaurants in a chosen area.
npm run jobs:bulk -- run --category restaurant --country US --city "New York" --limit 100

# Review coverage and export per-employer results, website evidence, and errors.
npm run jobs:bulk -- status
npm run jobs:bulk -- report --output data/imports/job-coverage.jsonl

# Retry failed websites in a bounded batch after addressing the failure.
npm run jobs:bulk -- run --retry-errors --limit 20
```

The queue enumerates local SQLite company identities once per employer, grouping its branches together. Seeding also streams any imported global Parquet source files, recording a checkpoint after each completed file. Use `seed --local-only` to enumerate only the supplemental SQLite index. Rerun `seed`, or use `run --reseed`, when additional location data is imported. New records become eligible; completed checks retain their status. Global import checkpoints are based on release and source-file version. This reads the downloaded source files; it does not download the worldwide release.

Queue state is persisted in ignored `data/job-discovery.sqlite` files. Successful, unsupported, missing-website, and review-required employers are skipped on the next run. Errors become eligible with `--retry-errors`; unsupported sources can be rechecked with `--retry-unsupported` after adding connectors. Ctrl+C stops new claims and finishes the active checks. A forcibly terminated worker's claims become available after its lease expires, normally within ten minutes. `--workers` accepts 1–4 workers, `--max-pages` accepts 1–8 pages per employer, and `--interval-ms` sets per-host pacing with a minimum of one second. A full run can take a long time and does not promise complete job coverage.

Only usable employer websites are eligible for automatic discovery. Directory/social URLs are excluded. Multiple website domains for a name, or a website domain shared by unrelated Atlas identities, require review; a shared domain never proves corporate/franchise ownership. Such records can be connected using reviewed mappings in `data/job-sources.json` or the existing `connect` command. City/category/country filters use available source metadata and cannot include missing geographic fields.

When discovery finds Harri, Culinary Agents, Workstream, Workday, iCIMS, Oracle Recruiting, Workable, or SmartRecruiters links, it saves those links as **additional connector needed**. The job panel offers the discovered careers link, and the bulk report records the platform and URL. These links are not imported as job listings. Independent restaurant careers pages, unsupported platforms, and offline hiring need additional connectors, an appropriate data feed, or employer-submitted openings. Every database entry is not necessarily an employer, and a failed or unsupported check never becomes a claim that a business is not hiring.

A local seed on December 7, 2026 UTC enumerated **67,521 company/place groups**: 39,345 eligible websites, 10,701 review candidates, 17,474 without a usable employer website, and one connected employer with 432 jobs. Counts change as map exploration/imports add records. A two-restaurant live smoke check found a Culinary Agents hiring link for Altair Restaurant NYC; the other website exceeded the response-size cap. Neither result was reported as a successful empty job board.

## Company search

`GET /api/company-suggestions?q=...` searches the global Parquet company catalogs plus the persistent supplemental SQLite database at `data/company-index.sqlite`. This endpoint matches company names only and prefers a single exact name when available. Names use accent-insensitive token matching. Addresses and category labels never generate suggestions. Grouping occurs before limiting results. Selecting a suggestion passes its stable `companyId` to the location endpoint. Branch lists sort all matching locations by distance before pagination. The supplemental index imports cached Overture tiles once, checkpoints file versions, and learns newly loaded map records. Published imports remain searchable across server restarts and do not require visiting their cities. Browser bookmarks and current-visit records remain a fallback.

Company lookup searches the **full locally imported Overture Places release**, supplemental official/AllThePlaces imports, explored areas, and saved locations. During a new import, completed files become searchable immediately and responses identify partial coverage. This covers all usable named points in the imported source release; it does not establish that every real-world company and every office has a source record. No paid search API is required. Corporate size, funding, technologies, and complete ownership hierarchies need additional data. Jobs use a separate employer-source registry. The main field searches company names; geographic filters belong in the company panel. The legacy `/api/search` endpoint remains available to API clients.

`GET /api/companies?q=...&lat=...&lng=...&page=0&limit=50&sort=nearest` returns paginated locations for a company name or domain. Optional `companyId`, `exact=1`, `radiusKm`, `industry`, `location`, and `website=1` filters apply before sorting and pagination. The panel falls back to saved/current-visit records when the index has no matches or a request fails. `GET /api/data-status` reports actual stored counts, source counts, and completed imports.

## Importing company locations

Run `npm run data:refresh` to import cached Overture tiles, Google's [official worldwide office directory](https://about.google/company-info/locations/), and the AllThePlaces spiders configured in `data/company-sources.json` (initially IKEA). This first implementation imported **121 Google offices** and **1,857 IKEA locations**, alongside **312,189 cached Overture places**. IKEA includes restaurants and other services inside stores; these are distinct locations rather than 1,857 furniture stores. Counts change with refreshed source data. No API keys are needed for these imports.

Google's adapter reads building coordinates directly from its official directory. It does not call Google Maps or approximate street addresses with city-center points. Source brand Wikidata IDs establish identities for AllThePlaces/Overture brands. Official office names and city aliases are linked only when coordinates agree within 250 meters. Generic records without brand evidence retain unverified name grouping; shared website domains alone never establish ownership. Cross-source merging requires the same company ID, compatible category, near-identical point, and matching address or reviewed name. All source evidence is retained and stronger official coordinates take priority. Ambiguous cases remain separate. Missing offices are not automatically marked closed.

Reusable import commands:

```powershell
npm run data:import -- atp ikea
npm run data:import -- google
npm run data:import -- refresh --offline
npm run data:import -- atp-folder C:\path\to\extracted\output
npm run data:import -- file C:\path\to\normalized-locations.json
npm run data:import -- status
```

Choose spider names from the [AllThePlaces repository](https://github.com/alltheplaces/alltheplaces/tree/master/locations/spiders); add desired names to `data/company-sources.json` to include them in refreshes. The importer uses the documented [published-output API](https://github.com/alltheplaces/alltheplaces/blob/master/API.md), reusing existing collection work instead of crawling every company's site. AllThePlaces data is CC0. Download failures and changed official-page structure preserve existing records. Source snapshots and unresolved records are stored in ignored `data/imports/`; database transactions protect completed batches.

For additional store-locator coverage, download the archive identified by [the latest run metadata](https://data.alltheplaces.xyz/runs/latest.json), extract its `output` folder, and use `atp-folder`. It imports one GeoJSON file at a time in batches of 5,000, checkpoints completed files, and skips unchanged files on rerun. The whole AllThePlaces archive is approximately 2.6 GB compressed and needs substantially more storage after extraction and indexing. That full archive has not been imported separately; Overture already incorporates records from AllThePlaces and several other providers.

## Full worldwide company search

The global importer discovers every Parquet part of the current Overture Places release from the public S3 bucket. The 2026-09-23.1 snapshot contains **16 source files, approximately 11 GB compressed**; the completed local import contains **81,455,423 searchable named places**. It downloads and validates each file, derives compressed search columns and a company-name catalog, then publishes completed files atomically through `data/global/state.json`. This is independent of map browsing and has no company allowlist or country restriction. Files with missing names or unusable point coordinates are excluded; named businesses and non-business places both remain subject to the app's category filters.

```powershell
npm run data:discover
npm run data:global
npm run data:index-global
```

Re-run `data:global` after interruptions to reuse completed files and resume partial downloads. It checks available disk space, preserves completed data on errors, verifies Parquet header/footer/size, and records actual imported location counts. The pointer index reads completed source files, stores sorted company IDs and source-row pointers, and resumes without rebuilding indexed parts. Run it after the import to cover all newly completed files. Data lives in ignored `data/global/`; allow approximately 30 GB for sources, search files, and indexes, plus temporary working space. The initial import is substantial on an 8 GB laptop.

Company-name catalogs prefer an exact company name, then matching prefixes, with substring matching as a fallback. Selected-company queries use the point index when available; only requested source records are decoded for the default nearest-first list. More complex filters and supplemental-source duplicate checks read the selected company's source-row pointers, after applying any distance limit, rather than processing nested fields across the full release. Supplemental local records take precedence when IDs/source evidence overlap. Source-provided brand IDs associate branches. Exact-name records without brand evidence are also included, preserve their original source identity, and display **company affiliation unverified** in the list and details. Differently identified brands remain separate. Name matching does not prove shared ownership. Overture's [coverage and source documentation](https://docs.overturemaps.org/guides/places/) describes missing, stale, and misclassified records and the distinction between companies and other places. The app cannot guarantee a complete corporate-office inventory solely from this dataset.

`/api/data-status` exposes the actual global `status`, `records`, `completedFiles`, and `totalFiles`. Company responses use `scope: global-release` after completion or `global-import-in-progress` while files are importing. The right-side panel displays this coverage. Autocomplete and branch searches use separate query queues, abandoned requests are canceled, and map records are indexed in small batches to keep other requests responsive. Optional corporate enrichment and unrestricted company-site crawling remain separate work. Bounded careers discovery and supported public job APIs are available through the jobs importer.

For companies absent from those sources, add a reviewed source adapter alongside `googleOffices` in `import-adapters.mjs`, targeting an official office/store directory or structured feed. Normalized JSON imports require `id`, `company`, numeric `lat`/`lng`, and should include address, source URL, source/release dates, and license. Supply `brandWikidata` when supported by source evidence, or a reviewed `verifiedCompanyId` from an adapter. Records without usable coordinates stay unresolved rather than creating misleading map pins. Refreshes are manual; scheduling and company-specific adapters require further configuration.

## Navigation and map services

`GET /api/cities?q=...` searches the bundled `data/cities/cities500.txt` locally, including aliases, regions from `admin1CodesASCII.txt`, and country names. This dataset covers populated places with more than 500 residents plus administrative seats down to level four. It expands on the original cities15000 index but still does not list every settlement. Falls Church (GeoNames ID 4758390) and West Falls Church (7258780) are separate records. No geocoding API key or paid service is required. Source: https://download.geonames.org/export/dump/ and its `readme.txt`. To refresh the index, download and extract `cities500.zip` there and download `admin1CodesASCII.txt` into `data/cities/`, then restart the Node server. Attribution: GeoNames, CC BY 4.0, https://www.geonames.org/ and https://creativecommons.org/licenses/by/4.0/.

Leaflet and clustering assets are served locally from `dist/vendor`. Map backgrounds use the supplied CARTO browser key and preserve CARTO/OpenStreetMap attribution. The key is visible in browser requests; allowed-origin restrictions can be configured through CARTO's dashboard. CARTO usage remains subject to its free-tier limits and terms. Fonts load from Google Fonts.

Overture source documentation and licensing: https://docs.overturemaps.org/guides/places/ and https://docs.overturemaps.org/attribution/. Source-provided licenses should be reviewed and preserved when redistributing data. Saved locations remain in browser local storage.

The original OSM area importer remains available through `/api/locations` and `/api/catalog` with its existing `data/areas/` cache, but the current UI uses the global Overture source instead.

## Verification

The completed 81,455,423-place release and all 16 pointer-index files were verified locally. `npm test` passes 70 checks. `node scripts/verify-global.mjs` checks Microsoft, Starbucks, Walmart, exact Google autocomplete, distinct nearest-first pages, and combined distance/category/address/website filters. `node scripts/verify-imports.mjs` verifies Google ordering from New York, London, Tokyo, Bengaluru, and Sydney, all 226 Google results across pagination with 121 official offices preserved, 2,687 combined IKEA records, and an imported Google office in the map-area API. Counts describe source records and include unverified name matches and non-office locations.

Automated checks cover nearest-first results across full pagination, company-panel filters and detail/back navigation, stale/closed-panel protection, retry behavior, device accuracy layers and snapshot restoration, denied/canceled requests without false user markers, as well as hybrid name/domain matching, branch selection, combined category/city navigation, search modes, stale response handling, preserving saved preferences during company navigation, cache indexing and radius filtering, as well as bounds and tile limits, identity and field normalization, safe website schemes, city aliases and diacritics, cache-record merging, startup without map initialization, combined category/text/website filtering, saved-place filtering, and retaining/deduplicating explored places at low zoom. Tests exercise the vendored cluster plugin's actual hierarchy, cluster expansion, and maximum-zoom spiderfying, plus first-visit interest selection, remembered filters, canceled edits, malformed or blocked storage, circle-list clicks and keyboard access, HTML escaping, detail/back navigation, full-list search, and pagination. Live global queries were verified in Bengaluru, Nairobi, and São Paulo. Browser visual QA is unavailable in the current environment.

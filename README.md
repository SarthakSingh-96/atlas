# Atlas

A buildless company and career discovery prototype. Serve `dist` with any static HTTP server, for example `python -m http.server 3000 --directory dist`.

Features: interactive worldwide map, company office cards, company/city/role search, industry and region filters, sample job details, persistent saved companies, and responsive layout.

The dataset is illustrative. Office pins represent approximate city centers; jobs and headcounts are not live verified information. External company links are navigation links, not an application submission flow. Leaflet, map tiles, and fonts require an internet connection. No Apollo integration or backend is connected.

Next data model: Company → Office → Opportunity, with separate source URL, verification timestamp, work arrangement, and geographic precision fields. Production work needs licensed company/job data, ingestion and deduplication, and accurate office matching before adding other domains.

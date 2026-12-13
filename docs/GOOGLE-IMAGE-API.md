# Google image search API availability

Primary source checked on 13 December 2026: <https://developers.google.com/custom-search/v1/overview>

Google's official overview states that the Custom Search JSON API supports both web and image results from a Programmable Search Engine and requires an API key plus a Programmable Search Engine ID (`cx`). Image results use the Custom Search JSON API and its image-search option.

The same official page states that the API is closed to new customers. Existing customers may use it only until 1 January 2027, when the service is scheduled to discontinue. For existing customers, the listed quota is 100 queries per day free, with paid requests beyond that. Google lists Vertex AI Search for searches over up to 50 domains as one alternative, but that does not provide general Google Images web search.

Implementation decision: retain a server-side Google CSE adapter for accounts that already have access, store `GOOGLE_CSE_API_KEY` and `GOOGLE_CSE_ID` only in backend environment variables, and report `requires_config`/`configured_unverified` until a real image query succeeds. Do not scrape Google Images HTML as a substitute for an unavailable API.

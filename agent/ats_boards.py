"""Employer job boards read through their applicant tracking system's public API (agent/ats.py).

Each entry is one employer: `board` is the identifier in the ATS's public URL
(job-boards.greenhouse.io/<board>, jobs.lever.co/<board>, jobs.ashbyhq.com/<board>) and `company`
is the employer name we show. Lever and Ashby responses carry no company name, and using one
spelling everywhere lets the site's cross-source duplicate grouping (src/shared/duplicates.ts)
match these listings with copies of the same opening on other boards.

To add an employer: find its careers page, copy the board identifier from the ATS URL, add a line
here, and run `python -m agent.main --test --source <ATS>` (or the unit tests). A board that stops
answering (the employer left that ATS) shows up in the scrape report's error for that source and
marks the run "partial"; remove the line when that happens. Keep the list to software employers
that hire remote engineers: every board costs one request per refresh.

The initial list was checked on 2026-12-14. For subsequent additions, verify that the public
API returns remote engineering jobs that also pass merge_jobs' freshness check (docs/SCRAPER.md).
"""

ATS_BOARDS = {
    "Greenhouse": [
        {"board": "gitlab", "company": "GitLab"},
        {"board": "cloudflare", "company": "Cloudflare"},
        {"board": "datadog", "company": "Datadog"},
        {"board": "dropbox", "company": "Dropbox"},
        {"board": "reddit", "company": "Reddit"},
        {"board": "discord", "company": "Discord"},
        {"board": "airbnb", "company": "Airbnb"},
        {"board": "stripe", "company": "Stripe"},
        {"board": "coinbase", "company": "Coinbase"},
        {"board": "twilio", "company": "Twilio"},
        {"board": "grafanalabs", "company": "Grafana Labs"},
        {"board": "canonical", "company": "Canonical"},
        {"board": "okta", "company": "Okta"},
        {"board": "pinterest", "company": "Pinterest"},
        {"board": "instacart", "company": "Instacart"},
        {"board": "databricks", "company": "Databricks"},
        {"board": "samsara", "company": "Samsara"},
        {"board": "anthropic", "company": "Anthropic"},
        {"board": "vercel", "company": "Vercel"},
        {"board": "netlify", "company": "Netlify"},
        {"board": "mozilla", "company": "Mozilla"},
        {"board": "wikimedia", "company": "Wikimedia Foundation"},
        {"board": "affirm", "company": "Affirm"},
        {"board": "launchdarkly", "company": "LaunchDarkly"},
        {"board": "circleci", "company": "CircleCI"},
        {"board": "fastly", "company": "Fastly"},
        {"board": "fivetran", "company": "Fivetran"},
        {"board": "chainguard", "company": "Chainguard"},
        {"board": "tailscale", "company": "Tailscale"},
        {"board": "smartsheet", "company": "Smartsheet"},
        {"board": "gympass", "company": "Wellhub"},
        {"board": "mavenclinic", "company": "Maven Clinic"},
        {"board": "censys", "company": "Censys"},
        {"board": "extrahopnetworks", "company": "ExtraHop"},
    ],
    "Lever": [
        {"board": "binance", "company": "Binance"},
        {"board": "veeva", "company": "Veeva Systems"},
        {"board": "jumpcloud", "company": "JumpCloud"},
        {"board": "sysdig", "company": "Sysdig"},
        {"board": "outreach", "company": "Outreach"},
        {"board": "pointclickcare", "company": "PointClickCare"},
        {"board": "metabase", "company": "Metabase"},
    ],
    "Ashby": [
        {"board": "Ashby", "company": "Ashby"},
        {"board": "linear", "company": "Linear"},
        {"board": "supabase", "company": "Supabase"},
        {"board": "posthog", "company": "PostHog"},
        {"board": "ramp", "company": "Ramp"},
        {"board": "openai", "company": "OpenAI"},
        {"board": "zapier", "company": "Zapier"},
        {"board": "1password", "company": "1Password"},
        {"board": "elevenlabs", "company": "ElevenLabs"},
        {"board": "perplexity", "company": "Perplexity"},
        {"board": "cohere", "company": "Cohere"},
        {"board": "clickhouse", "company": "ClickHouse"},
        {"board": "railway", "company": "Railway"},
        {"board": "resend", "company": "Resend"},
        {"board": "prefect", "company": "Prefect"},
        {"board": "n8n", "company": "n8n"},
        {"board": "langchain", "company": "LangChain"},
        {"board": "hex", "company": "Hex"},
        {"board": "vanta", "company": "Vanta"},
    ],
}

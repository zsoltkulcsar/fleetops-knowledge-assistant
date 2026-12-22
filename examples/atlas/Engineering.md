## Local development

Run make dev from the repository root. The Atlas API listens on port 4310.

## Database backups

Database backups run every six hours. Encrypted snapshots are retained for 14 days.

## Rate limits

Each API token allows 120 requests per minute. Excess requests return HTTP 429.

## Search index

The search index uses PostgreSQL full-text search to keep operations simple.

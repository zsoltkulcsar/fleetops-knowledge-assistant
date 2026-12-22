## Production releases

Production releases happen on Tuesdays at 10:00 UTC after approval from the on-call engineer.

## Rollback procedure

Run make rollback with the last known good image tag. Verify the health endpoint before reopening traffic.

## Feature flags

Remove feature flags within two weeks of full rollout. The owning team tracks cleanup.

## Staging environment

The staging environment refreshes nightly using anonymized sample data.

# Integration worker

This process claims durable integration jobs and invokes the configured external connector. It has no public HTTP port; operators observe it through the worker heartbeat and job state stored by the API.

Run it from the repository root with:

```sh
npm run start --workspace=@getafe/integration-worker
```

The worker and API currently share the CMS database for the queue and integration records. Keep job claiming transactional and idempotent. Do not expose vault values in logs or worker status.

# API runtime

`@getafe/api` is the HTTP runtime workspace. Run it from the repository root with:

```sh
npm run start --workspace=@getafe/api
```

The implementation still lives in `server/` and is currently a modular monolith. Keep the public HTTP contract stable while extracting domain services behind explicit request and data ownership contracts. Do not duplicate authentication, authorization, migrations, or database writes in a second API process until its ownership is explicit.

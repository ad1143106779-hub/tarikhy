# Deploy runbook

The database lives on Neon. The app is a single container that talks to it over
`DATABASE_URL`. Nothing else is required.

## Render (free)

1. Push this folder to a GitHub/GitLab/Bitbucket repository (Render accepts only
   those three hosts for a public Git URL).
2. Render → New → Web Service → connect that repository.
   `render.yaml` in the root sets the plan, the region, the health check and the
   three environment variables.
3. Set the variables:
   - `DATABASE_URL` — the Neon pooled connection string
   - `SETUP_TOKEN` — a random string, used once to create the owner account
   - `APP_SECRET` — a random string, signs the media links
4. Deploy. The first request creates the tables if they are missing.
5. Create the owner once:
   ```
   curl -X POST https://<service>.onrender.com/api/setup \
     -H 'x-setup-token: <SETUP_TOKEN>' -H 'content-type: application/json' \
     -d '{"name":"عادل علي","username":"adel","password":"<chosen>"}'
   ```
   Then remove `SETUP_TOKEN` from the environment and redeploy.
6. Verify from outside:
   ```
   BASE=https://<service>.onrender.com OWNER_USER=adel OWNER_PASS=<chosen> node test/smoke.mjs
   ```

## Neon

Project `tarikhy`, branch `production`, database `neondb`, region Frankfurt.
The connection string must use the `-pooler` host and `sslmode=require`.
The role password can be reset from the SQL editor with
`ALTER ROLE neondb_owner WITH PASSWORD '<new>';` — the console never shows the
current one.

## Seed

```
DATABASE_URL=... node scripts/migrate-content.mjs      # 7 / 66 / 1029 / 68
DATABASE_URL=... node scripts/import-students.mjs      # 42 accounts, no passwords
DATABASE_URL=... node scripts/reset-db.mjs --yes       # wipes, for a clean re-seed
```

## The exact sequence once the GitHub account is in the vault

1. `tools vault fill` the GitHub password into github.com, sign in.
2. Create a **private** repository `tarikhy` under the account.
3. `git clone` it, copy the 44 files from /workspace/tarikhy-v2 (no data, no
   .env.local, no node_modules), commit, push.
4. Render → New → Web Service → connect GitHub → pick `tarikhy` →
   runtime Docker (render.yaml sets plan, region, health check).
5. Environment: `DATABASE_URL` (Neon pooled), `SETUP_TOKEN` (random),
   `APP_SECRET` (random).
6. Create the owner:
   `POST /api/setup` with the setup token, then remove the token and redeploy.
7. Smoke list, in this order, against the public URL:
   - `/api/health` returns ok
   - anonymous `GET /api/subjects` returns 401
   - anonymous `DELETE /api/admin/exams/l1` returns 401 or 403
   - forged `/media/x?exp=9999999999&sig=deadbeef` returns 403
   - signup a fresh student, log in, list subjects (7)
   - enroll in `arab`, start exam `l1`, confirm the payload has no answer key
   - submit, get a score and a review
   - open a book through a signed link (200, application/pdf)
   - open a video through a signed link (206 with a range)
   - owner: student list (42), results, audit log shows the actions
   - owner: issue activation codes, activate one imported student by name
   - `BASE=... OWNER_USER=... OWNER_PASS=... node test/smoke.mjs` all green

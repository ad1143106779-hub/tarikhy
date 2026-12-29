# منصة تاريخي — النسخة الجديدة

A rebuild of the Tarikhy exam platform where the server decides everything and the
browser holds nothing but a session cookie. No publishable key, no API key, no
direct database access from the page.

## Run it

```bash
node adapters/node.js          # http://localhost:8080
```

Environment:

| variable | meaning |
| --- | --- |
| `PORT` | listen port (default 8080) |
| `DATA_DIR` | where the database, secret and media live (default `./data`) |
| `DB_PATH` | SQLite file (default `$DATA_DIR/tarikhy.db`) |
| `MEDIA_DIR` | media root (default `$DATA_DIR/media`) |
| `APP_SECRET` | HMAC key for media links; generated into `$DATA_DIR/secret.key` if unset |
| `SETUP_TOKEN` | one-time token that allows creating the owner account; remove it after setup |

First run, in order:

```bash
node scripts/migrate-content.mjs     # 7 subjects, 66 exams, 1029 questions, 68 media rows
node scripts/import-students.mjs     # the 42 class-list accounts, no passwords
SETUP_TOKEN=... node adapters/node.js
curl -X POST localhost:8080/api/setup -H 'x-setup-token: ...' \
  -H 'content-type: application/json' \
  -d '{"name":"عادل علي","username":"adel","password":"..."}'
```

Then unset `SETUP_TOKEN` and restart. The owner signs in, opens الإدارة → الطلاب,
presses «أكواد تفعيل لكل المستوردين», and hands each student their code once.

## Security model

- Passwords: PBKDF2-SHA256, 210k rounds, per-user salt, stored only as a hash.
  Nobody can read a student's password, including the owner.
- Sessions: random 32-byte token in an httpOnly, SameSite=Lax cookie; only its
  SHA-256 is stored, so the database cannot be used to resume a session.
  Revocable per session and per user (password change revokes all).
- CSRF: double-submit cookie plus an `Origin` check on every mutating request.
- Authorization: every route runs server-side; students get 403 on admin routes,
  and an attempt is only readable by its owner.
- Grading: the answer key never leaves the server; the exam payload carries
  questions and options only.
- Media: `/media/<id>?exp=&sig=` with an HMAC over id+expiry, 10 minutes.
- Deletes are soft: hiding content keeps the rows and can be undone.
- Audit: every admin action and every login/submission is written to `audit_log`
  with actor, action, target, detail, IP and time.
- Headers: CSP, nosniff, same-origin referrer, no framing.

## Operations

```bash
node scripts/copy-media.mjs            # pull books/videos off the public hosts into local storage
node scripts/backup.mjs                # VACUUM INTO + media manifest under ./backups
npm test                               # 49 end-to-end checks against a running server
node test/activation.mjs               # the imported-student activation path
BASE=https://site OWNER_USER=... OWNER_PASS=... node test/smoke.mjs   # post-deploy check
```

`copy-media` is the step that closes the last public hole: until a file is copied
locally its `upstream` URL stays set and the app proxies it, which means the
original surge URL still works for anyone who has it. After copying, `upstream`
is cleared and the app serves only from private storage.

## Layout

```
src/app.js        router, auth, student endpoints, media serving
src/admin.js      owner endpoints (audit written on every mutation)
src/auth.js       password hashing, sessions, CSRF
src/media.js      signed media links
src/helpers.js    shared guards and throttles
src/schema.sql    the whole data model
adapters/node.js  Node HTTP + SQLite + filesystem
public/           the app (Arabic, RTL, no build step)
scripts/          migrate, import, copy-media, backup
test/e2e.mjs      end-to-end security and behaviour tests
```

## Known limits

- No email integration, so password reset is code-based: the owner issues a
  one-time code (24 hours) or bulk activation codes (30 days). Adding email later
  only changes the delivery of the code.
- Login accepts the username or the full name, so students do not have to
  remember `s07`.
- The API is written as one fetch-style handler so it can be moved to a runtime
  with D1 later; only `adapters/node.js` is written and tested today.

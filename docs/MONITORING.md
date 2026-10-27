# Monitoring and alerts

Who is watching DDVS, what they watch, and how a person gets woken up. Read this once when you set the server up, and again when an alert arrives.

## The three layers

| Layer | Catches | Where it runs | Tells you by |
|---|---|---|---|
| **1. External uptime monitor** | The whole site is down, the server is off, the certificate expired, the domain lapsed | A free service outside your server | Email, SMS or app push, from that service |
| **2. The watchdog** (built in) | A dependency stopped working, backups stopped, emails stuck, disk nearly full | Inside the backend, every 5 minutes | Email to `ALERT_EMAIL`, plus an optional webhook |
| **3. Daily audit check** (built in) | The audit trail was altered or cut short | Inside the backend, 02:00 UTC | Email "ACTION REQUIRED: DDVS audit trail check failed" |

You need layer 1 because layers 2 and 3 live inside the application: when it is completely down they cannot speak. You need layer 2 because layer 1 only sees "answers / does not answer", not "answers, but the bucket is broken".

## 1. Set up the external uptime monitor (10 minutes, do it on day one)

Use any service with a free tier (UptimeRobot, Better Stack, Freshping and similar; check their current limits). Create these checks, every 5 minutes at most:

| Check | URL | Expect | Why |
|---|---|---|---|
| Site is up | `https://YOUR-DOMAIN/` | HTTP 200 | The website loads |
| **Backend is healthy** | `https://YOUR-DOMAIN/health/ready` | HTTP 200 and the text `"status": "ok"` | Database, storage, Redis all working. A broken one returns 503 |
| Public check works | `https://YOUR-DOMAIN/api/v1/verification/public/stats` | HTTP 200 | The public verification path answers |
| Certificate | the same domain, "SSL expiry" check if offered | Alert 14 days before | An expired certificate shows every visitor a security warning |

Send the alerts to **two** people and **two** channels (email plus phone app or SMS). One person on holiday must not mean nobody hears.

## 2. Set up the watchdog's alerts

In the server's `.env`:

```
ALERT_EMAIL=you@example.org,second-person@example.org   # who is emailed (default: SUPER_ADMIN_EMAIL)
ALERT_WEBHOOK_URL=                                      # optional second channel, see below
BACKUP_MAX_AGE_HOURS=26                                 # a backup older than this is an alert
```

Email alone is not enough: if the mail provider is the thing that broke, the alert about it cannot be emailed. So also set a webhook. It is any URL that turns a message into a phone notification:

* **ntfy.sh** (simplest, no account): pick a long random topic name, install the ntfy app on your phone, subscribe to the topic, and set `ALERT_WEBHOOK_URL=https://ntfy.sh/your-long-random-topic`. Anyone who knows the topic name can read it, so keep it secret and never put personal data in alerts (DDVS never does).
* **Slack or Discord**: create an "incoming webhook" in the channel's settings and paste its URL. DDVS sends a JSON message that both understand.
* **Telegram**: use a webhook bridge, or ntfy.

### Make the nightly backup report in

The watchdog can only say "no backup for 26 hours" if the backup says it succeeded. In the server's `.env` (the one `infra/backup/backup.sh` reads) add:

```
DDVS_API_URL=http://127.0.0.1:8000
METRICS_TOKEN=<the same value the backend uses>
```

The script reports as its very last step, only after every earlier step worked. Nothing else to do. The admin console, **System & health**, shows the last backup and its age.

### Test it before you rely on it

1. Admin console, **System & health**, press **Check now**: it should say everything is working.
2. Stop Redis for a minute (`docker compose stop redis`), press **Check now**: within seconds you should get an email (and a webhook message) saying Redis is not answering.
3. Start it again (`docker compose start redis`), press **Check now**: you should get a "Fixed" message.

If step 2 produced no message, fix that now. An alert system you have not tested is a hope, not a plan.

## What each alert means

| Alert | Urgency | What to do first |
|---|---|---|
| The database is not answering | Urgent | `docker compose ps`, then `docker compose logs --tail 100 postgres`. Disk full is the usual cause |
| The document storage (S3 bucket) is not working | Urgent | People cannot issue or open documents. Check the bucket keys and name, and the provider's status page |
| The file storage folder is missing | Urgent | The storage volume is not mounted. Check `docker compose config` and the volume |
| Redis is not answering | Urgent in production | Sign-in limits and one-time codes are affected. `docker compose logs redis`, restart it |
| The last good backup is N hours old | Urgent | Run `./infra/backup/backup.sh` by hand and read the output. Then check cron and the off-site bucket |
| No backup has ever been reported | Urgent (after 48 hours) | The backup job was never set up, or cannot reach the app. Run the script by hand |
| N emails waiting more than 20 minutes | Soon | The mail settings or provider are broken. Check SMTP host, user, password |
| N emails failed in the last hour | Soon | Read `error_message` on the failed `email_outbox` rows |
| The server disk is N% full | Soon, urgent over 95% | Delete old backups under `/var/backups/dvs`, `docker system prune` (images only), rotate logs |

## How alerts behave

* A new problem is announced **once**, immediately.
* While it stays unfixed you are reminded every **6 hours** (urgent) or **24 hours** (soon). You will not get a message every five minutes.
* When it is fixed you get one **Fixed** message.
* The same problem on the next run is recognised, so a flapping service does not create a fresh alert each time.

## What nobody is watching yet (be honest about it)

* **Application errors** (a bug that returns 500 for one screen). Set `SENTRY_DSN` to a free Sentry project and these arrive grouped, with the stack trace. Not set up by default.
* **Speed.** Nothing alerts on slowness yet. `/api/v1/metrics` (protected by `METRICS_TOKEN`) exposes Prometheus numbers if you later add a dashboard.
* **A person.** Tools only send messages. Someone has to read them. Write down who, in `docs/INCIDENT-PLAYBOOK.md`.

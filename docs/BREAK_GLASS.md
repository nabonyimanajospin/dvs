# Break-glass: getting a platform administrator back in

**Who this is for:** whoever runs the DDVS server (the "operator"). **When:** the platform administrator forgot the
password, or lost their authenticator app, and nobody else can sign in to the console.

## Why there is no "forgot password" link for platform administrators

An institution user can reset a password with an email link. A platform administrator cannot, on purpose: this account can
approve institutions, change prices and revoke documents, so it must not be recoverable by anyone who merely controls a
mailbox. The only way back is through the server itself, which proves the person already controls the system.

## The procedure (about two minutes)

1. Open a terminal on the server, in the `dvs-backend` folder, with the backend's virtual environment active
   (on Windows: `venv\Scripts\python.exe`).
2. See the platform administrator accounts:

   ```
   python scripts/reset_super_admin_password.py --list
   ```

3. Reset the one that is locked out (add `--reset-mfa` only if the authenticator app is lost as well):

   ```
   python scripts/reset_super_admin_password.py --email admin@dvs.rw --yes
   ```

4. The screen shows a **temporary password once**. Copy it. It is not stored anywhere in plain text.
5. Sign in to the console with it. The console takes you straight to **Security**, where you must choose your own
   password before doing anything else. Other devices are signed out.
6. If two-factor sign-in was switched off with `--reset-mfa`, turn it on again in **Security**. When the platform requires
   two-step sign-in (`REQUIRE_SUPER_ADMIN_MFA`, on by default in the production stack), the console does this for you: until it is
   on, you can only reach **Security**, and every other administrator action is refused. Keep the 10 recovery codes it shows
   you somewhere safe, away from your phone; each works once if the authenticator is ever lost.

## What the tool does, and what it does not do

- It changes only **platform administrator** accounts. An institution user cannot be reset this way.
- It signs the account out everywhere, and marks it so a new password is demanded at the next sign-in.
- It writes an audit entry (`break_glass.super_admin_password_reset`, by "server_operator") so the reset is visible in the audit log.
- It never prints, logs or stores the temporary password anywhere except the one screen you are looking at.

## Keep it safe

- Anyone who can run this script can take over the platform, so access to the server and its `.env` is the real lock.
  Limit it to the smallest number of people, and keep a second platform administrator account for emergencies.
- After a reset, check the audit log: only the resets you did should appear.
- Production note: back up the database first (`infra/` scripts) the first time you use it on real data.

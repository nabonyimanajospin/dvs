#!/usr/bin/env python
"""Break-glass recovery for a platform administrator who cannot sign in.

Platform administrator accounts cannot use the email "forgot password" link (that is deliberate: the most powerful
account must not be recoverable by whoever controls a mailbox). The way back in is this script, which only someone
with access to the server and its database can run.

    python scripts/reset_super_admin_password.py --list
    python scripts/reset_super_admin_password.py --email admin@dvs.rw --yes
    python scripts/reset_super_admin_password.py --email admin@dvs.rw --yes --reset-mfa

What it does, and nothing else:
  * sets a new random temporary password and shows it ONCE on the screen (it is never stored in plain text or logged);
  * marks the account so the console demands a new password at the next sign-in;
  * signs the account out everywhere (all refresh sessions are revoked);
  * with --reset-mfa, also switches off two-factor sign-in, for the case where the authenticator was lost too;
  * writes an audit entry saying the reset was done by the server operator.
"""
from __future__ import annotations

import argparse
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import SessionLocal  # noqa: E402
from app.services.break_glass_service import list_super_admins, reset_super_admin_password  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--list", action="store_true", help="show the platform administrator accounts and exit")
    parser.add_argument("--email", help="the platform administrator to recover")
    parser.add_argument("--reset-mfa", action="store_true", help="also switch off two-factor sign-in for this account")
    parser.add_argument("--yes", action="store_true", help="confirm that you really want to reset this password")
    args = parser.parse_args()

    with SessionLocal() as db:
        if args.list or not args.email:
            print("Platform administrator accounts:")
            for admin in list_super_admins(db):
                print(f"  {admin.email}  active={admin.is_active}  two-factor={'on' if admin.mfa_enabled else 'off'}")
            if not args.email:
                print("\nTo recover one:  python scripts/reset_super_admin_password.py --email <address> --yes")
            return 0
        if not args.yes:
            print(f"This will replace the password of {args.email} and sign it out everywhere. Run again with --yes to do it.")
            return 1
        temporary = reset_super_admin_password(db, args.email, reset_mfa=args.reset_mfa)

    if temporary is None:
        print("No platform administrator has that email. Run with --list to see them.", file=sys.stderr)
        return 2
    print(f"\nPassword reset for {args.email}.")
    print(f"Temporary password (shown once): {temporary}")
    print("Sign in with it, then choose your own password when the console asks. Do not share the temporary one.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

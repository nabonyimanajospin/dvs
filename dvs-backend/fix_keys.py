import sys
sys.path.insert(0, '.')

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.institution import Institution
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import (
    BestAvailableEncryption, Encoding, PrivateFormat, PublicFormat, load_pem_private_key
)
from datetime import datetime, timezone

db = SessionLocal()
password = settings.SIGNING_KEY_PASSWORD.encode()
print(f"Using SIGNING_KEY_PASSWORD: {settings.SIGNING_KEY_PASSWORD[:12]}...")

insts = db.query(Institution).all()
print(f"Found {len(insts)} institutions")

for i in insts:
    private_key = Ed25519PrivateKey.generate()
    i.signing_private_key_pem = private_key.private_bytes(
        Encoding.PEM, PrivateFormat.PKCS8, BestAvailableEncryption(password)
    ).decode()
    i.signing_public_key_pem = private_key.public_key().public_bytes(
        Encoding.PEM, PublicFormat.SubjectPublicKeyInfo
    ).decode()
    i.signing_key_created_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.add(i)
    print(f"  Regenerated key for: {i.name}")

db.commit()
print("Committed.")

# Verify
for i in db.query(Institution).all():
    if i.signing_private_key_pem:
        try:
            load_pem_private_key(i.signing_private_key_pem.encode(), password=password)
            print(f"  VERIFY OK: {i.name}")
        except Exception as e:
            print(f"  VERIFY FAIL: {i.name} => {e}")

db.close()
print("Done.")

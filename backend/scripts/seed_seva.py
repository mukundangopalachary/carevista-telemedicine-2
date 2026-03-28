import os
import base64
import hashlib
from datetime import datetime
from pathlib import Path

import firebase_admin
from firebase_admin import credentials, firestore

DEFAULT_SERVICE_ACCOUNT_PATH = (
    Path(__file__).resolve().parents[1]
    / "carevista-71601-firebase-adminsdk-fbsvc-bfa07717a5.json"
)
SERVICE_ACCOUNT_PATH = os.getenv(
    "FIREBASE_SERVICE_ACCOUNT_PATH",
    str(DEFAULT_SERVICE_ACCOUNT_PATH),
)

def normalize_registration_number(value: str) -> str:
    return "".join(value.strip().upper().split())

def hash_password(password: str, salt: bytes | None = None) -> tuple[str, str]:
    password_salt = salt or os.urandom(16)
    derived_key = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        password_salt,
        310_000,
    )
    return (
        base64.b64encode(password_salt).decode("utf-8"),
        base64.b64encode(derived_key).decode("utf-8"),
    )

def ensure_app():
    if not firebase_admin._apps:
        cred = credentials.Certificate(SERVICE_ACCOUNT_PATH)
        firebase_admin.initialize_app(cred)

def main():
    ensure_app()
    db = firestore.client()
    institution_id = normalize_registration_number("SEVA-CARE")
    password = "SevaPass123!"
    worker_id = normalize_registration_number("SEVA-WORKER")
    worker_password = "SevaWorker123!"

    salt, password_hash = hash_password(password)
    institution_data = {
        "id": institution_id,
        "organization_name": "Seva Community PHC",
        "registration_id": institution_id,
        "location": "Seva Block, Rural District",
        "role": "institution",
        "verification_status": "verified",
        "created_at": datetime.utcnow().isoformat(),
        "password_salt": salt,
        "password_hash": password_hash,
    }
    db.collection("institutions").document(institution_id).set(institution_data)

    worker_document_id = f"{institution_id}:{worker_id}"
    worker_salt, worker_hash = hash_password(worker_password)
    worker_data = {
        "id": worker_document_id,
        "worker_name": "Seva Outreach Worker",
        "worker_id": worker_id,
        "institution_id": institution_id,
        "institution_registration_id": institution_id,
        "role": "health_worker",
        "created_at": datetime.utcnow().isoformat(),
        "password_salt": worker_salt,
        "password_hash": worker_hash,
    }
    db.collection("worker_accounts").document(worker_document_id).set(worker_data)

    print("Seeded institution + worker for testing:")
    print(f"  Institution ID: {institution_id}")
    print(f"  Institution password: {password}")
    print(f"  Worker ID: {worker_id}")
    print(f"  Worker password: {worker_password}")

if __name__ == "__main__":
    main()

import os
import base64
import hashlib
import hmac
import re
from collections import Counter
from datetime import datetime, timedelta
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, Depends, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import requests

import firebase_admin
from firebase_admin import credentials, auth as firebase_auth, firestore

# Load environment variables
load_dotenv()

# Initialize Firebase Admin SDK
service_account_path = os.getenv("FIREBASE_SERVICE_ACCOUNT_PATH", "carevista-71601-firebase-adminsdk-fbsvc-bfa07717a5.json")
cred = credentials.Certificate(service_account_path)
firebase_admin.initialize_app(cred)

# Firestore client
db = firestore.client()
PASSWORD_ITERATIONS = 310_000
DEFAULT_TIMELINE_DAYS = 7
HUGGINGFACE_SUMMARY_MODEL = os.getenv(
    "HUGGINGFACE_SUMMARY_MODEL",
    "meta-llama/Llama-3.1-8B-Instruct",
)
HUGGINGFACE_API_TOKEN = os.getenv("HUGGINGFACE_API_TOKEN")

app = FastAPI(
    title="CareVista Telemedicine API",
    description="Backend API for CareVista Medical Platform",
    version="1.0.0"
)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ──────────────────────────────────────────────
# Auth Dependency
# ──────────────────────────────────────────────

async def verify_firebase_token(authorization: str = Header(...)):
    """Extract and verify the Firebase ID token from the Authorization header."""
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Invalid authorization header format. Expected 'Bearer <token>'.")
    
    token = authorization.split("Bearer ")[1]
    try:
        decoded_token = firebase_auth.verify_id_token(token)
        return decoded_token
    except firebase_auth.InvalidIdTokenError:
        raise HTTPException(status_code=401, detail="Invalid or expired token.")
    except firebase_auth.ExpiredIdTokenError:
        raise HTTPException(status_code=401, detail="Token has expired.")
    except Exception:
        raise HTTPException(status_code=401, detail="Authentication failed.")


async def verify_doctor_access(
    x_doctor_registration_number: str = Header(..., alias="X-Doctor-Registration-Number")
):
    normalized_registration_number = normalize_registration_number(
        x_doctor_registration_number
    )
    doctor_doc = (
        db.collection("doctor_accounts")
        .document(normalized_registration_number)
        .get()
    )

    if not doctor_doc.exists:
        raise HTTPException(status_code=401, detail="Doctor session could not be verified.")

    return normalized_registration_number


def normalize_registration_number(registration_number: str) -> str:
    return "".join(registration_number.upper().split())


def hash_password(password: str, salt: bytes | None = None) -> tuple[str, str]:
    password_salt = salt or os.urandom(16)
    derived_key = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        password_salt,
        PASSWORD_ITERATIONS,
    )
    return (
        base64.b64encode(password_salt).decode("utf-8"),
        base64.b64encode(derived_key).decode("utf-8"),
    )


def verify_password(password: str, salt_b64: str, expected_hash_b64: str) -> bool:
    salt = base64.b64decode(salt_b64.encode("utf-8"))
    _, password_hash = hash_password(password, salt=salt)
    return hmac.compare_digest(password_hash, expected_hash_b64)


def extract_duration(text: str) -> str:
    patterns = [
        r"\b(\d+\s*(?:day|days|week|weeks|month|months|hour|hours))\b",
        r"\b(since yesterday|since today|for a week|for two days|for three days)\b",
    ]

    for pattern in patterns:
        match = re.search(pattern, text, re.IGNORECASE)
        if match:
            return match.group(1)

    return "Not specified"


def extract_severity(text: str) -> str:
    lowered_text = text.lower()

    if any(
        keyword in lowered_text
        for keyword in ["severe", "unable to breathe", "chest pain", "fainted", "unconscious"]
    ):
        return "High"

    if any(
        keyword in lowered_text
        for keyword in ["moderate", "persistent", "high fever", "dizzy", "vomiting"]
    ):
        return "Medium"

    return "Low"


def extract_symptoms(text: str) -> list[str]:
    symptom_keywords = [
        "fever",
        "cough",
        "cold",
        "headache",
        "chest pain",
        "stomach pain",
        "vomiting",
        "dizziness",
        "fatigue",
        "sore throat",
        "breathlessness",
        "body pain",
    ]
    lowered_text = text.lower()
    matched = [keyword for keyword in symptom_keywords if keyword in lowered_text]

    if matched:
        return matched

    fragments = [
        fragment.strip(" .")
        for fragment in re.split(r",| and | with ", text)
        if fragment.strip()
    ]
    return fragments[:4] or ["General discomfort"]


def build_structured_summary(raw_transcript: str) -> StructuredSymptomSummary:
    symptoms = extract_symptoms(raw_transcript)
    duration = extract_duration(raw_transcript)
    severity = extract_severity(raw_transcript)

    return StructuredSymptomSummary(
        symptoms=symptoms,
        duration=duration,
        severity=severity,
        notes="AI-assisted structuring only. This summary does not diagnose or prescribe.",
    )


def build_triage(summary: StructuredSymptomSummary) -> TriageAssessment:
    if summary.severity == "High":
        return TriageAssessment(
            level="HIGH",
            explanation="Escalated because the transcript contains high-risk symptom language that needs prompt clinician review.",
        )

    if summary.severity == "Medium":
        return TriageAssessment(
            level="MEDIUM",
            explanation="Marked medium because symptoms appear persistent or disruptive and should enter the consultation queue soon.",
        )

    return TriageAssessment(
        level="LOW",
        explanation="No urgent high-risk pattern was detected in the current symptom description.",
    )


# ──────────────────────────────────────────────
# Models
# ──────────────────────────────────────────────

class HealthCheck(BaseModel):
    status: str
    message: str

class PatientProfile(BaseModel):
    uid: str
    name: str
    email: str
    role: str
    photo_url: str | None = None
    created_at: str


class DoctorRegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    registration_number: str = Field(min_length=3, max_length=40)
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)


class DoctorLoginRequest(BaseModel):
    registration_number: str = Field(min_length=3, max_length=40)
    password: str = Field(min_length=8, max_length=128)


class DoctorProfile(BaseModel):
    id: str
    name: str
    registration_number: str
    role: str
    created_at: str


class InstitutionRegisterRequest(BaseModel):
    organization_name: str = Field(min_length=2, max_length=160)
    registration_id: str = Field(min_length=3, max_length=60)
    location: str = Field(min_length=2, max_length=160)
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)


class InstitutionLoginRequest(BaseModel):
    registration_id: str = Field(min_length=3, max_length=60)
    password: str = Field(min_length=8, max_length=128)


class InstitutionProfile(BaseModel):
    id: str
    organization_name: str
    registration_id: str
    location: str
    role: str
    verification_status: str
    created_at: str


class WorkerRegisterRequest(BaseModel):
    institution_registration_id: str = Field(min_length=3, max_length=60)
    worker_name: str = Field(min_length=2, max_length=120)
    worker_id: str = Field(min_length=3, max_length=60)
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)


class WorkerLoginRequest(BaseModel):
    institution_registration_id: str = Field(min_length=3, max_length=60)
    worker_id: str = Field(min_length=3, max_length=60)
    password: str = Field(min_length=8, max_length=128)


class WorkerProfile(BaseModel):
    id: str
    worker_name: str
    worker_id: str
    institution_id: str
    institution_registration_id: str
    role: str
    created_at: str


class ConsentPayload(BaseModel):
    recording: bool
    transcription: bool
    sharing: bool


class SymptomIntakeRequest(BaseModel):
    language: str = Field(min_length=2, max_length=20)
    input_mode: str = Field(pattern="^(voice|text)$")
    raw_transcript: str = Field(min_length=1, max_length=2000)
    consent: ConsentPayload


class StructuredSymptomSummary(BaseModel):
    symptoms: list[str]
    duration: str
    severity: str
    notes: str


class TriageAssessment(BaseModel):
    level: str
    explanation: str


class SymptomIntakeResponse(BaseModel):
    id: str
    language: str
    input_mode: str
    raw_transcript: str
    structured_summary: StructuredSymptomSummary
    triage: TriageAssessment
    created_at: str


class DoctorTimelineEntry(BaseModel):
    id: str
    language: str
    input_mode: str
    raw_transcript: str
    structured_summary: StructuredSymptomSummary
    triage: TriageAssessment
    created_at: str


class DoctorPatientOverview(BaseModel):
    uid: str
    name: str
    email: str
    photo_url: str | None = None
    created_at: str
    timeframe_days: int
    summary_text: str
    summary_source: Literal["huggingface", "fallback"]
    summary_model: str | None = None
    highest_triage: str
    last_entry_at: str
    recent_entries: list[DoctorTimelineEntry]


class DoctorPatientOverviewResponse(BaseModel):
    generated_at: str
    timeframe_days: int
    patients: list[DoctorPatientOverview]


TRIAGE_PRIORITY = {"LOW": 1, "MEDIUM": 2, "HIGH": 3}


def compute_highest_triage(entries: list[DoctorTimelineEntry]) -> str:
    highest = "LOW"

    for entry in entries:
        if TRIAGE_PRIORITY[entry.triage.level] > TRIAGE_PRIORITY[highest]:
            highest = entry.triage.level

    return highest


def build_timeline_prompt(patient_name: str, entries: list[DoctorTimelineEntry]) -> str:
    timeline_lines = []

    for entry in entries:
        timeline_lines.append(
            (
                f"- {entry.created_at}: symptoms={', '.join(entry.structured_summary.symptoms)}; "
                f"duration={entry.structured_summary.duration}; severity={entry.structured_summary.severity}; "
                f"triage={entry.triage.level}; transcript={entry.raw_transcript}"
            )
        )

    timeline_block = "\n".join(timeline_lines)

    return (
        "You are assisting a doctor with a non-diagnostic weekly symptom recap.\n"
        f"Summarize the last {DEFAULT_TIMELINE_DAYS} days of patient symptom logs for {patient_name}.\n"
        "Return 3 to 5 concise sentences covering progression, repeated symptoms, worsening or improving patterns, "
        "and the highest risk signal mentioned. Avoid diagnosis, medication, and treatment advice.\n"
        f"Timeline:\n{timeline_block}"
    )


def build_fallback_timeline_summary(
    patient_name: str, entries: list[DoctorTimelineEntry]
) -> str:
    symptom_counter = Counter(
        symptom
        for entry in entries
        for symptom in entry.structured_summary.symptoms
    )
    common_symptoms = ", ".join(
        f"{symptom} ({count})"
        for symptom, count in symptom_counter.most_common(4)
    ) or "no repeated symptom pattern detected"
    highest_triage = compute_highest_triage(entries)
    latest_entry = entries[0]

    return (
        f"{patient_name} logged {len(entries)} shared symptom updates in the last {DEFAULT_TIMELINE_DAYS} days. "
        f"Most frequent symptoms: {common_symptoms}. "
        f"Highest observed triage level was {highest_triage}. "
        f"Latest update on {latest_entry.created_at} reported: {latest_entry.raw_transcript}"
    )


def parse_huggingface_summary(response_payload: object) -> str | None:
    if isinstance(response_payload, list) and response_payload:
        first_item = response_payload[0]
        if isinstance(first_item, dict):
            generated_text = first_item.get("generated_text")
            if isinstance(generated_text, str) and generated_text.strip():
                return generated_text.strip()

    if isinstance(response_payload, dict):
        generated_text = response_payload.get("generated_text")
        if isinstance(generated_text, str) and generated_text.strip():
            return generated_text.strip()

        choices = response_payload.get("choices")
        if isinstance(choices, list) and choices:
            first_choice = choices[0]
            if isinstance(first_choice, dict):
                message = first_choice.get("message", {})
                if isinstance(message, dict):
                    content = message.get("content")
                    if isinstance(content, str) and content.strip():
                        return content.strip()

    return None


def summarize_timeline_with_huggingface(
    patient_name: str, entries: list[DoctorTimelineEntry]
) -> tuple[str, Literal["huggingface", "fallback"], str | None]:
    fallback_summary = build_fallback_timeline_summary(patient_name, entries)

    if not HUGGINGFACE_API_TOKEN:
        return fallback_summary, "fallback", None

    prompt = build_timeline_prompt(patient_name, entries)

    try:
        response = requests.post(
            f"https://api-inference.huggingface.co/models/{HUGGINGFACE_SUMMARY_MODEL}",
            headers={
                "Authorization": f"Bearer {HUGGINGFACE_API_TOKEN}",
                "Content-Type": "application/json",
            },
            json={
                "inputs": prompt,
                "parameters": {
                    "max_new_tokens": 220,
                    "temperature": 0.2,
                    "return_full_text": False,
                },
            },
            timeout=25,
        )
        response.raise_for_status()
        summary_text = parse_huggingface_summary(response.json())

        if not summary_text:
            return fallback_summary, "fallback", None

        return summary_text, "huggingface", HUGGINGFACE_SUMMARY_MODEL
    except requests.RequestException:
        return fallback_summary, "fallback", None


def get_recent_shared_entries(uid: str, since_iso: str) -> list[DoctorTimelineEntry]:
    symptom_docs = (
        db.collection("users")
        .document(uid)
        .collection("symptom_intakes")
        .order_by("created_at", direction=firestore.Query.DESCENDING)
        .limit(30)
        .stream()
    )

    entries: list[DoctorTimelineEntry] = []

    for symptom_doc in symptom_docs:
        symptom_data = symptom_doc.to_dict()
        if not symptom_data:
            continue

        created_at = symptom_data.get("created_at", "")
        consent = symptom_data.get("consent", {})

        if created_at < since_iso or not consent.get("sharing", False):
            continue

        entries.append(DoctorTimelineEntry(**symptom_data))

    return entries


# ──────────────────────────────────────────────
# Routes
# ──────────────────────────────────────────────

@app.get("/", response_model=HealthCheck)
async def root():
    return HealthCheck(
        status="success",
        message="CareVista API is running securely."
    )


@app.post("/api/auth/patient", response_model=PatientProfile)
async def patient_login(decoded_token: dict = Depends(verify_firebase_token)):
    """
    Verify patient's Firebase ID token.
    If the patient profile doesn't exist in Firestore, create one.
    Returns the patient profile data.
    """
    uid = decoded_token["uid"]
    name = decoded_token.get("name", "")
    email = decoded_token.get("email", "")
    photo_url = decoded_token.get("picture", None)

    # Check if patient profile already exists
    doc_ref = db.collection("users").document(uid)
    doc = doc_ref.get()

    if doc.exists:
        profile_data = doc.to_dict()
        return PatientProfile(
            uid=uid,
            name=profile_data.get("name", name),
            email=profile_data.get("email", email),
            role=profile_data.get("role", "patient"),
            photo_url=profile_data.get("photo_url", photo_url),
            created_at=profile_data.get("created_at", ""),
        )
    
    # Create new patient profile
    now = datetime.utcnow().isoformat()
    profile = {
        "uid": uid,
        "name": name,
        "email": email,
        "role": "patient",
        "photo_url": photo_url,
        "created_at": now,
    }
    doc_ref.set(profile)

    return PatientProfile(**profile, created_at=now) if "created_at" not in profile else PatientProfile(**profile)


@app.post("/api/patient/symptoms", response_model=SymptomIntakeResponse, status_code=201)
async def create_symptom_intake(
    payload: SymptomIntakeRequest, decoded_token: dict = Depends(verify_firebase_token)
):
    if not payload.consent.transcription:
        raise HTTPException(
            status_code=400,
            detail="Transcription consent is required before processing symptoms.",
        )

    if payload.input_mode == "voice" and not payload.consent.recording:
        raise HTTPException(
            status_code=400,
            detail="Recording consent is required for voice symptom intake.",
        )

    uid = decoded_token["uid"]
    now = datetime.utcnow().isoformat()
    structured_summary = build_structured_summary(payload.raw_transcript.strip())
    triage = build_triage(structured_summary)

    doc_ref = (
        db.collection("users")
        .document(uid)
        .collection("symptom_intakes")
        .document()
    )

    symptom_record = {
        "id": doc_ref.id,
        "language": payload.language,
        "input_mode": payload.input_mode,
        "raw_transcript": payload.raw_transcript.strip(),
        "structured_summary": structured_summary.model_dump(),
        "triage": triage.model_dump(),
        "consent": payload.consent.model_dump(),
        "created_at": now,
    }
    doc_ref.set(symptom_record)

    return SymptomIntakeResponse(**symptom_record)


@app.get(
    "/api/doctor/patients/weekly-overview",
    response_model=DoctorPatientOverviewResponse,
)
async def get_doctor_patient_weekly_overview(
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    del doctor_registration_number

    now = datetime.utcnow()
    since_iso = (now - timedelta(days=DEFAULT_TIMELINE_DAYS)).isoformat()
    patient_docs = db.collection("users").stream()
    patients: list[DoctorPatientOverview] = []

    for patient_doc in patient_docs:
        patient_data = patient_doc.to_dict()
        if not patient_data or patient_data.get("role") != "patient":
            continue

        recent_entries = get_recent_shared_entries(patient_doc.id, since_iso)
        if not recent_entries:
            continue

        summary_text, summary_source, summary_model = summarize_timeline_with_huggingface(
            patient_data.get("name", "Patient"),
            recent_entries,
        )
        patients.append(
            DoctorPatientOverview(
                uid=patient_doc.id,
                name=patient_data.get("name", "Patient"),
                email=patient_data.get("email", ""),
                photo_url=patient_data.get("photo_url"),
                created_at=patient_data.get("created_at", ""),
                timeframe_days=DEFAULT_TIMELINE_DAYS,
                summary_text=summary_text,
                summary_source=summary_source,
                summary_model=summary_model,
                highest_triage=compute_highest_triage(recent_entries),
                last_entry_at=recent_entries[0].created_at,
                recent_entries=recent_entries,
            )
        )

    patients.sort(key=lambda patient: patient.last_entry_at, reverse=True)

    return DoctorPatientOverviewResponse(
        generated_at=now.isoformat(),
        timeframe_days=DEFAULT_TIMELINE_DAYS,
        patients=patients,
    )


@app.post("/api/auth/doctor/register", response_model=DoctorProfile, status_code=201)
async def doctor_register(payload: DoctorRegisterRequest):
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")

    normalized_registration_number = normalize_registration_number(
        payload.registration_number
    )
    doc_ref = db.collection("doctor_accounts").document(normalized_registration_number)
    existing_doctor = doc_ref.get()

    if existing_doctor.exists:
        raise HTTPException(
            status_code=409,
            detail="A doctor account with this registration number already exists.",
        )

    salt, password_hash = hash_password(payload.password)
    now = datetime.utcnow().isoformat()
    doctor_profile = {
        "id": normalized_registration_number,
        "name": payload.name.strip(),
        "registration_number": normalized_registration_number,
        "role": "doctor",
        "created_at": now,
        "password_hash": password_hash,
        "password_salt": salt,
    }

    doc_ref.set(doctor_profile)

    return DoctorProfile(
        id=doctor_profile["id"],
        name=doctor_profile["name"],
        registration_number=doctor_profile["registration_number"],
        role=doctor_profile["role"],
        created_at=doctor_profile["created_at"],
    )


@app.post("/api/auth/doctor/login", response_model=DoctorProfile)
async def doctor_login(payload: DoctorLoginRequest):
    normalized_registration_number = normalize_registration_number(
        payload.registration_number
    )
    doc_ref = db.collection("doctor_accounts").document(normalized_registration_number)
    doctor_doc = doc_ref.get()

    if not doctor_doc.exists:
        raise HTTPException(status_code=401, detail="Invalid registration number or password.")

    doctor_data = doctor_doc.to_dict()
    is_password_valid = verify_password(
        payload.password,
        doctor_data.get("password_salt", ""),
        doctor_data.get("password_hash", ""),
    )

    if not is_password_valid:
        raise HTTPException(status_code=401, detail="Invalid registration number or password.")

    return DoctorProfile(
        id=doctor_data["id"],
        name=doctor_data["name"],
        registration_number=doctor_data["registration_number"],
        role=doctor_data.get("role", "doctor"),
        created_at=doctor_data["created_at"],
    )


@app.post(
    "/api/auth/institution/register",
    response_model=InstitutionProfile,
    status_code=201,
)
async def institution_register(payload: InstitutionRegisterRequest):
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")

    normalized_registration_id = normalize_registration_number(payload.registration_id)
    doc_ref = db.collection("institutions").document(normalized_registration_id)
    existing_institution = doc_ref.get()

    if existing_institution.exists:
        raise HTTPException(
            status_code=409,
            detail="An institution with this registration ID already exists.",
        )

    salt, password_hash = hash_password(payload.password)
    now = datetime.utcnow().isoformat()
    institution_profile = {
        "id": normalized_registration_id,
        "organization_name": payload.organization_name.strip(),
        "registration_id": normalized_registration_id,
        "location": payload.location.strip(),
        "role": "institution",
        "verification_status": "verified",
        "created_at": now,
        "password_hash": password_hash,
        "password_salt": salt,
    }
    doc_ref.set(institution_profile)

    return InstitutionProfile(
        id=institution_profile["id"],
        organization_name=institution_profile["organization_name"],
        registration_id=institution_profile["registration_id"],
        location=institution_profile["location"],
        role=institution_profile["role"],
        verification_status=institution_profile["verification_status"],
        created_at=institution_profile["created_at"],
    )


@app.post("/api/auth/institution/login", response_model=InstitutionProfile)
async def institution_login(payload: InstitutionLoginRequest):
    normalized_registration_id = normalize_registration_number(payload.registration_id)
    doc_ref = db.collection("institutions").document(normalized_registration_id)
    institution_doc = doc_ref.get()

    if not institution_doc.exists:
        raise HTTPException(status_code=401, detail="Invalid registration ID or password.")

    institution_data = institution_doc.to_dict()
    is_password_valid = verify_password(
        payload.password,
        institution_data.get("password_salt", ""),
        institution_data.get("password_hash", ""),
    )

    if not is_password_valid:
        raise HTTPException(status_code=401, detail="Invalid registration ID or password.")

    return InstitutionProfile(
        id=institution_data["id"],
        organization_name=institution_data["organization_name"],
        registration_id=institution_data["registration_id"],
        location=institution_data["location"],
        role=institution_data.get("role", "institution"),
        verification_status=institution_data.get("verification_status", "verified"),
        created_at=institution_data["created_at"],
    )


@app.post("/api/auth/worker/register", response_model=WorkerProfile, status_code=201)
async def worker_register(payload: WorkerRegisterRequest):
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")

    normalized_institution_id = normalize_registration_number(
        payload.institution_registration_id
    )
    normalized_worker_id = normalize_registration_number(payload.worker_id)

    institution_ref = db.collection("institutions").document(normalized_institution_id)
    institution_doc = institution_ref.get()

    if not institution_doc.exists:
        raise HTTPException(status_code=404, detail="Institution not found.")

    institution_data = institution_doc.to_dict()
    if institution_data.get("verification_status") != "verified":
        raise HTTPException(
            status_code=403,
            detail="Institution is not verified for worker onboarding.",
        )

    worker_document_id = f"{normalized_institution_id}:{normalized_worker_id}"
    worker_ref = db.collection("worker_accounts").document(worker_document_id)
    existing_worker = worker_ref.get()

    if existing_worker.exists:
        raise HTTPException(
            status_code=409,
            detail="A worker with this ID already exists for the institution.",
        )

    salt, password_hash = hash_password(payload.password)
    now = datetime.utcnow().isoformat()
    worker_profile = {
        "id": worker_document_id,
        "worker_name": payload.worker_name.strip(),
        "worker_id": normalized_worker_id,
        "institution_id": normalized_institution_id,
        "institution_registration_id": normalized_institution_id,
        "role": "health_worker",
        "created_at": now,
        "password_hash": password_hash,
        "password_salt": salt,
    }
    worker_ref.set(worker_profile)

    return WorkerProfile(
        id=worker_profile["id"],
        worker_name=worker_profile["worker_name"],
        worker_id=worker_profile["worker_id"],
        institution_id=worker_profile["institution_id"],
        institution_registration_id=worker_profile["institution_registration_id"],
        role=worker_profile["role"],
        created_at=worker_profile["created_at"],
    )


@app.post("/api/auth/worker/login", response_model=WorkerProfile)
async def worker_login(payload: WorkerLoginRequest):
    normalized_institution_id = normalize_registration_number(
        payload.institution_registration_id
    )
    normalized_worker_id = normalize_registration_number(payload.worker_id)
    worker_document_id = f"{normalized_institution_id}:{normalized_worker_id}"

    institution_ref = db.collection("institutions").document(normalized_institution_id)
    institution_doc = institution_ref.get()
    if not institution_doc.exists:
        raise HTTPException(status_code=401, detail="Invalid institution, worker ID, or password.")

    institution_data = institution_doc.to_dict()
    if institution_data.get("verification_status") != "verified":
        raise HTTPException(status_code=403, detail="Institution is not verified.")

    worker_ref = db.collection("worker_accounts").document(worker_document_id)
    worker_doc = worker_ref.get()

    if not worker_doc.exists:
        raise HTTPException(status_code=401, detail="Invalid institution, worker ID, or password.")

    worker_data = worker_doc.to_dict()
    is_password_valid = verify_password(
        payload.password,
        worker_data.get("password_salt", ""),
        worker_data.get("password_hash", ""),
    )

    if not is_password_valid:
        raise HTTPException(status_code=401, detail="Invalid institution, worker ID, or password.")

    return WorkerProfile(
        id=worker_data["id"],
        worker_name=worker_data["worker_name"],
        worker_id=worker_data["worker_id"],
        institution_id=worker_data["institution_id"],
        institution_registration_id=worker_data["institution_registration_id"],
        role=worker_data.get("role", "health_worker"),
        created_at=worker_data["created_at"],
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)

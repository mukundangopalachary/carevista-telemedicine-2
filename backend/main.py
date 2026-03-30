from __future__ import annotations

import os
import base64
import hashlib
import hmac
import re
from collections import Counter
from datetime import datetime, timedelta
from typing import Literal
from uuid import uuid4

from dotenv import load_dotenv
from fastapi import FastAPI, Depends, HTTPException, Header, Response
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
if not firebase_admin._apps:
    firebase_admin.initialize_app(cred)

# Firestore client
db = firestore.client()
PASSWORD_ITERATIONS = 310_000
DEFAULT_TIMELINE_DAYS = 7
ASSISTED_ACCESS_SESSION_MINUTES = 120
HUGGINGFACE_SUMMARY_MODEL = os.getenv(
    "HUGGINGFACE_SUMMARY_MODEL",
    "meta-llama/Llama-3.1-8B-Instruct",
)
HUGGINGFACE_CHAT_MODEL = os.getenv(
    "HUGGINGFACE_CHAT_MODEL",
    HUGGINGFACE_SUMMARY_MODEL,
)
HUGGINGFACE_API_TOKEN = os.getenv("HUGGINGFACE_API_TOKEN")
RECENT_CHAT_CONTEXT_MESSAGES = 8
MEDICAL_SCOPE_KEYWORDS = {
    "abdomen",
    "ache",
    "allergy",
    "asthma",
    "blood",
    "blood pressure",
    "breath",
    "breathing",
    "chest",
    "clinic",
    "cold",
    "consultation",
    "cough",
    "diabetes",
    "dizzy",
    "doctor",
    "dosage",
    "fatigue",
    "fever",
    "headache",
    "health",
    "hospital",
    "illness",
    "injury",
    "itching",
    "lab",
    "medicine",
    "medication",
    "medical",
    "nausea",
    "pain",
    "prescription",
    "rash",
    "scan",
    "sick",
    "side effect",
    "sore throat",
    "stomach",
    "sugar",
    "symptom",
    "tablet",
    "temperature",
    "therapy",
    "throat",
    "treatment",
    "vomit",
    "vomiting",
    "weakness",
    "wound",
}
SYMPTOM_EVENT_KEYWORDS = {
    "ache",
    "bleeding",
    "breath",
    "breathing",
    "chest",
    "cold",
    "cough",
    "diarrhea",
    "dizzy",
    "dizziness",
    "fatigue",
    "fever",
    "headache",
    "itching",
    "nausea",
    "pain",
    "rash",
    "sore throat",
    "stomach",
    "swelling",
    "vomit",
    "vomiting",
    "weakness",
}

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


async def verify_worker_access(
    x_worker_account_id: str = Header(..., alias="X-Worker-Account-Id")
):
    worker_doc = db.collection("worker_accounts").document(x_worker_account_id).get()

    if not worker_doc.exists:
        raise HTTPException(status_code=401, detail="Worker session could not be verified.")

    return x_worker_account_id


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
    age: int | None = None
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
    specialty: str | None = None
    bio: str | None = None
    location: str | None = None
    availability_note: str | None = None


class DoctorDirectoryEntry(BaseModel):
    id: str
    name: str
    registration_number: str
    role: str
    created_at: str
    specialty: str | None = None
    bio: str | None = None
    location: str | None = None
    availability_note: str | None = None


class DoctorDirectoryResponse(BaseModel):
    doctors: list[DoctorDirectoryEntry]


class ConsultationSelectionRequest(BaseModel):
    doctor_registration_number: str = Field(min_length=3, max_length=40)


class ConsultationSelectionResponse(BaseModel):
    id: str
    patient_uid: str
    patient_name: str
    patient_email: str
    patient_age: int | None = None
    doctor_registration_number: str
    doctor_name: str
    status: str
    created_at: str
    updated_at: str | None = None
    chat_enabled: bool = False
    call_room_id: str | None = None
    call_room_url: str | None = None
    prescription_available: bool = False
    prescription_created_at: str | None = None


class ConsultationStatusUpdateResponse(BaseModel):
    id: str
    status: str
    updated_at: str


class PatientProfileUpdateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    age: int | None = Field(default=None, ge=0, le=120)


class DoctorProfileUpdateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    specialty: str | None = Field(default=None, max_length=120)
    bio: str | None = Field(default=None, max_length=1000)
    location: str | None = Field(default=None, max_length=160)
    availability_note: str | None = Field(default=None, max_length=160)


class TriageMetrics(BaseModel):
    high_count: int
    medium_count: int
    low_count: int
    total_entries: int
    symptom_frequency: dict[str, int]


class DoctorConsultationRequestItem(BaseModel):
    consultation_request_id: str
    patient_uid: str
    patient_name: str
    patient_email: str
    patient_age: int | None = None
    doctor_registration_number: str
    doctor_name: str
    status: str
    created_at: str
    updated_at: str | None = None
    chat_enabled: bool = False
    call_room_id: str | None = None
    call_room_url: str | None = None
    prescription_available: bool = False
    prescription_created_at: str | None = None
    highest_triage: str
    latest_log_at: str | None = None
    summary_text: str
    summary_source: Literal["huggingface", "fallback"]
    summary_model: str | None = None


class DoctorConsultationRequestsResponse(BaseModel):
    generated_at: str
    time_filter: str
    triage_filter: str
    status_filter: str
    requests: list[DoctorConsultationRequestItem]


class DoctorConsultationRequestDetail(BaseModel):
    consultation_request_id: str
    patient_uid: str
    patient_name: str
    patient_email: str
    patient_age: int | None = None
    patient_photo_url: str | None = None
    doctor_registration_number: str
    doctor_name: str
    status: str
    created_at: str
    updated_at: str | None = None
    chat_enabled: bool = False
    call_room_id: str | None = None
    call_room_url: str | None = None
    prescription_available: bool = False
    prescription_created_at: str | None = None
    highest_triage: str
    latest_log_at: str | None = None
    timeframe_days: int
    summary_text: str
    summary_source: Literal["huggingface", "fallback"]
    summary_model: str | None = None
    triage_metrics: TriageMetrics
    recent_entries: list[DoctorTimelineEntry]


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


class AssistedAccessStartRequest(BaseModel):
    patient_identifier: str = Field(min_length=2, max_length=160)
    consent_mode: Literal["voice", "text"]
    consent_language: str = Field(min_length=2, max_length=40)
    consent_statement: str = Field(min_length=4, max_length=2000)
    otp_request_id: str = Field(min_length=8, max_length=120)
    otp: str = Field(min_length=4, max_length=12)


class AssistedAccessExtendRequest(BaseModel):
    consent_mode: Literal["voice", "text"]
    consent_language: str = Field(min_length=2, max_length=40)
    consent_statement: str = Field(min_length=4, max_length=2000)
    otp_request_id: str = Field(min_length=8, max_length=120)
    otp: str = Field(min_length=4, max_length=12)


class AssistedAccessOtpRequestPayload(BaseModel):
    patient_identifier: str = Field(min_length=2, max_length=160)


class AssistedAccessOtpRequestResponse(BaseModel):
    otp_request_id: str
    patient_email: str
    expires_at: str
    otp: str


class AssistedAccessRevokeRequest(BaseModel):
    reason: str = Field(min_length=2, max_length=240)


class AssistedAccessSessionSummary(BaseModel):
    id: str
    patient_uid: str
    patient_name: str
    patient_email: str
    institution_registration_id: str
    worker_account_id: str
    worker_name: str
    status: Literal["active", "revoked", "expired"]
    consent_mode: Literal["voice", "text"]
    consent_language: str
    consent_statement: str
    created_at: str
    expires_at: str
    last_activity_at: str
    remaining_seconds: int
    extension_count: int = 0


class AssistedAccessAuditItem(BaseModel):
    id: str
    action: str
    actor_role: str
    actor_id: str
    timestamp: str
    details: dict[str, object] = Field(default_factory=dict)


class AssistedAccessSessionDetail(AssistedAccessSessionSummary):
    patient_age: int | None = None
    patient_photo_url: str | None = None
    latest_consultations: list[dict[str, object]] = Field(default_factory=list)
    recent_audit: list[AssistedAccessAuditItem] = Field(default_factory=list)


class AssistedAccessSessionListResponse(BaseModel):
    sessions: list[AssistedAccessSessionSummary]


class AssistedWorkerSymptomRequest(BaseModel):
    language: str = Field(min_length=2, max_length=20)
    input_mode: str = Field(pattern="^(voice|text)$")
    raw_transcript: str = Field(min_length=1, max_length=2000)


class AssistedWorkerChatRequest(BaseModel):
    session_id: str | None = None
    language: str = Field(min_length=2, max_length=20)
    message: str = Field(min_length=1, max_length=2000)


class AssistedDoctorSelectionRequest(BaseModel):
    doctor_registration_number: str = Field(min_length=3, max_length=40)


class CrowdfundingResource(BaseModel):
    id: str
    title: str
    description: str
    url: str


class CrowdfundingResourceListResponse(BaseModel):
    resources: list[CrowdfundingResource]


class DevSeedResponse(BaseModel):
    institution_registration_id: str
    institution_password: str
    worker_id: str
    worker_password: str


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


class PatientChatRequest(BaseModel):
    session_id: str | None = None
    language: str = Field(min_length=2, max_length=20)
    message: str = Field(min_length=1, max_length=2000)
    consent: ConsentPayload


class PatientChatMessage(BaseModel):
    id: str
    role: Literal["user", "assistant"]
    content: str
    created_at: str
    in_medical_scope: bool = True


class PatientChatResponse(BaseModel):
    session_id: str
    session_created_at: str
    session_updated_at: str
    reply: PatientChatMessage
    extracted_symptom_entry: SymptomIntakeResponse | None = None


class PatientChatSessionSummary(BaseModel):
    session_id: str
    language: str
    created_at: str
    updated_at: str
    last_message_preview: str
    message_count: int


class PatientChatSessionListResponse(BaseModel):
    sessions: list[PatientChatSessionSummary]


class PatientChatSessionDetail(BaseModel):
    session_id: str
    language: str
    created_at: str
    updated_at: str
    messages: list[PatientChatMessage]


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


class ConsultationSummary(BaseModel):
    consultation_request_id: str
    patient_uid: str
    patient_name: str
    patient_email: str
    patient_age: int | None = None
    doctor_registration_number: str
    doctor_name: str
    status: str
    created_at: str
    updated_at: str | None = None
    chat_enabled: bool = False
    call_room_id: str | None = None
    call_room_url: str | None = None
    prescription_available: bool = False
    prescription_created_at: str | None = None


class PatientConsultationListResponse(BaseModel):
    consultations: list[ConsultationSummary]


class ConsultationMessage(BaseModel):
    id: str
    sender_role: Literal["patient", "doctor"]
    sender_id: str
    sender_name: str
    content: str
    created_at: str


class ConsultationMessageCreateRequest(BaseModel):
    content: str = Field(min_length=1, max_length=4000)


class ConsultationMessageListResponse(BaseModel):
    consultation_request_id: str
    status: str
    call_room_id: str | None = None
    call_room_url: str | None = None
    messages: list[ConsultationMessage]


class ConsultationPrescriptionRequest(BaseModel):
    diagnosis: str = Field(min_length=2, max_length=1000)
    medications: str = Field(min_length=2, max_length=2000)
    instructions: str = Field(min_length=2, max_length=2000)
    signature_name: str = Field(min_length=2, max_length=120)


# ---------------------------------------------------------------------------
# AI Clinical Insights — Models
# ---------------------------------------------------------------------------


class ClinicalConsideration(BaseModel):
    condition: str
    reasoning: str


class ClinicalRedFlag(BaseModel):
    issue: str
    severity: Literal["Low", "Moderate", "High"]
    reason: str


class ClinicalSuggestedNextSteps(BaseModel):
    questions_to_ask: list[str]
    recommended_tests: list[str]
    monitoring_advice: list[str]


class ClinicalInsightsResponse(BaseModel):
    clinical_summary: str
    key_findings: list[str]
    possible_considerations: list[ClinicalConsideration]
    red_flags: list[ClinicalRedFlag]
    suggested_next_steps: ClinicalSuggestedNextSteps
    confidence_level: Literal["Low", "Moderate", "High"]
    disclaimer: str = (
        "AI-generated assistive suggestions only. "
        "Final decision must be made by the doctor."
    )


class ClinicalInsightFeedbackRequest(BaseModel):
    action: Literal["accepted", "dismissed", "edited"]
    doctor_notes: str | None = None


# ---------------------------------------------------------------------------
# AI Clinical Insights — Rule-Based Engine
# ---------------------------------------------------------------------------

CLINICAL_CONDITION_RULES: list[dict] = [
    {
        "keywords": {"chest pain", "breathlessness"},
        "condition": "Cardiac or pulmonary event",
        "reasoning": "Chest pain combined with breathlessness may suggest a cardiac or pulmonary condition that could require urgent evaluation.",
        "tests": ["ECG / 12-lead", "Chest X-ray", "Troponin levels"],
        "questions": ["Is the chest pain radiating to arm or jaw?", "Any history of heart disease in the family?"],
        "monitoring": ["Continuous SpO2 monitoring", "Serial vital signs every 4 hours"],
    },
    {
        "keywords": {"fever", "cough", "sore throat"},
        "condition": "Upper respiratory infection",
        "reasoning": "The combination of fever, cough, and sore throat could indicate an upper respiratory tract infection.",
        "tests": ["CBC with differential", "Throat swab culture"],
        "questions": ["How many days has the fever persisted?", "Any recent travel or exposure to sick contacts?"],
        "monitoring": ["Temperature log twice daily", "Watch for worsening breathlessness"],
    },
    {
        "keywords": {"fever", "cough"},
        "condition": "Respiratory tract infection",
        "reasoning": "Persistent fever with cough may suggest an ongoing respiratory infection that could indicate involvement of the lower airways.",
        "tests": ["CBC", "Chest X-ray if cough persists beyond 7 days"],
        "questions": ["Is the cough productive or dry?", "Any blood-tinged sputum?"],
        "monitoring": ["Track cough duration and character daily"],
    },
    {
        "keywords": {"headache", "dizziness", "vomiting"},
        "condition": "Intracranial pressure or severe migraine",
        "reasoning": "Headache with dizziness and vomiting could indicate raised intracranial pressure or a severe migraine variant that cannot be ruled out without further evaluation.",
        "tests": ["Neurological examination", "CT scan if symptoms persist"],
        "questions": ["Any recent head trauma?", "Is there visual disturbance or neck stiffness?"],
        "monitoring": ["Glasgow Coma Scale assessment", "Monitor for altered consciousness"],
    },
    {
        "keywords": {"headache", "dizziness"},
        "condition": "Vestibular disorder or tension headache",
        "reasoning": "Recurrent headache with dizziness may suggest a vestibular disorder or chronic tension-type headache.",
        "tests": ["Blood pressure monitoring", "Basic metabolic panel"],
        "questions": ["Does the dizziness worsen with position changes?", "Any hearing changes or tinnitus?"],
        "monitoring": ["Blood pressure log for 1 week"],
    },
    {
        "keywords": {"stomach pain", "vomiting"},
        "condition": "Gastric or abdominal pathology",
        "reasoning": "Stomach pain accompanied by vomiting could indicate gastritis, gastroenteritis, or other abdominal conditions that may require clinical correlation.",
        "tests": ["Abdominal ultrasound", "Serum amylase and lipase"],
        "questions": ["Is the pain localized or diffuse?", "Any blood in vomit or stool?"],
        "monitoring": ["Hydration status", "Pain intensity tracking"],
    },
    {
        "keywords": {"fatigue", "body pain", "fever"},
        "condition": "Viral or systemic infection",
        "reasoning": "Generalized fatigue with body pain and fever may suggest a systemic viral infection such as influenza or dengue in endemic regions.",
        "tests": ["CBC", "Dengue NS1 / IgM if endemic area", "Peripheral smear for malaria"],
        "questions": ["Any joint swelling or rash?", "Recent insect bites or outdoor exposure?"],
        "monitoring": ["Platelet count monitoring if dengue suspected", "Hydration intake"],
    },
    {
        "keywords": {"fatigue", "body pain"},
        "condition": "Viral myalgia or chronic fatigue",
        "reasoning": "Persistent fatigue with body pain could indicate a viral myalgia or early presentation of a systemic condition.",
        "tests": ["CBC", "ESR / CRP"],
        "questions": ["How long has the fatigue lasted?", "Any unintentional weight loss?"],
        "monitoring": ["Activity tolerance assessment"],
    },
    {
        "keywords": {"breathlessness"},
        "condition": "Respiratory compromise",
        "reasoning": "Isolated breathlessness could indicate asthma exacerbation, COPD, or other respiratory conditions that cannot be ruled out without spirometry.",
        "tests": ["Pulse oximetry", "Spirometry", "Chest X-ray"],
        "questions": ["Any known asthma or respiratory conditions?", "Does it worsen at night or with exertion?"],
        "monitoring": ["SpO2 levels 3 times daily", "Peak flow readings if available"],
    },
    {
        "keywords": {"chest pain"},
        "condition": "Musculoskeletal or cardiac chest pain",
        "reasoning": "Chest pain without accompanying breathlessness may suggest musculoskeletal origin but cardiac causes cannot be ruled out without investigation.",
        "tests": ["ECG", "Troponin if cardiac risk factors present"],
        "questions": ["Is the pain reproducible on palpation?", "Does it worsen with deep breathing?"],
        "monitoring": ["Heart rate and blood pressure tracking"],
    },
]

RED_FLAG_RULES: list[dict] = [
    {
        "keywords": {"chest pain"},
        "issue": "Chest pain reported",
        "base_severity": "High",
        "reason": "Chest pain cannot rule out acute coronary syndrome or pulmonary pathology and may require urgent evaluation.",
    },
    {
        "keywords": {"breathlessness"},
        "issue": "Breathlessness or respiratory distress",
        "base_severity": "High",
        "reason": "Significant breathlessness could indicate compromised respiratory function requiring immediate assessment.",
    },
    {
        "keywords": {"vomiting", "stomach pain"},
        "issue": "Persistent GI symptoms",
        "base_severity": "Moderate",
        "reason": "Ongoing vomiting with abdominal pain may suggest a condition requiring imaging or surgical consultation.",
    },
    {
        "keywords": {"headache", "vomiting"},
        "issue": "Neurological warning signs",
        "base_severity": "Moderate",
        "reason": "Headache with vomiting could indicate raised intracranial pressure or meningeal irritation.",
    },
    {
        "keywords": {"fever"},
        "issue": "Persistent fever",
        "base_severity": "Low",
        "reason": "Prolonged fever without a clear source may suggest an underlying infection requiring targeted workup.",
    },
]


def _suppress_severity_for_triage(severity: str, highest_triage: str) -> str:
    """Enforce triage alignment: suppress High red flags when triage is LOW or MEDIUM."""
    if severity == "High" and highest_triage in ("LOW", "MEDIUM"):
        return "Moderate"
    return severity


def generate_clinical_insights(
    summary_text: str,
    recent_entries: list[dict],
    triage_metrics: dict,
    highest_triage: str,
) -> ClinicalInsightsResponse:
    # --- Step 1: Aggregate all symptoms across entries ---
    all_symptoms: set[str] = set()
    all_durations: list[str] = []
    all_severities: list[str] = []
    has_triage_data = False

    for entry in recent_entries:
        ss = entry.get("structured_summary", {})
        symptoms_list = ss.get("symptoms", [])
        for s in symptoms_list:
            all_symptoms.add(s.lower().strip())
        duration = ss.get("duration", "")
        if duration and duration != "Not specified":
            all_durations.append(duration)
        severity = ss.get("severity", "")
        if severity:
            all_severities.append(severity)
        triage = entry.get("triage", {})
        if triage.get("level"):
            has_triage_data = True

    has_duration = len(all_durations) > 0

    # --- Step 2: Minimum data threshold ---
    if len(all_symptoms) < 2 or (not has_duration and not has_triage_data):
        return ClinicalInsightsResponse(
            clinical_summary="Insufficient data for meaningful clinical suggestions.",
            key_findings=[],
            possible_considerations=[],
            red_flags=[],
            suggested_next_steps=ClinicalSuggestedNextSteps(
                questions_to_ask=["Please gather more detailed symptom history from the patient."],
                recommended_tests=[],
                monitoring_advice=[],
            ),
            confidence_level="Low",
        )

    # --- Step 3: Build key findings (max 3) ---
    key_findings: list[str] = []
    high_count = triage_metrics.get("high_count", 0)
    medium_count = triage_metrics.get("medium_count", 0)
    total_entries = triage_metrics.get("total_entries", 0)

    if high_count > 0:
        key_findings.append(
            f"{high_count} out of {total_entries} symptom entries classified as HIGH triage priority."
        )
    if all_durations:
        key_findings.append(f"Reported duration: {all_durations[0]}.")
    high_severity_count = sum(1 for s in all_severities if s == "High")
    if high_severity_count > 0:
        key_findings.append(
            f"{high_severity_count} entries report high symptom severity."
        )
    elif medium_count > 0:
        key_findings.append(
            f"{medium_count} entries with moderate triage level noted."
        )
    if not key_findings:
        key_findings.append(f"Patient presents with {len(all_symptoms)} reported symptoms across {total_entries} entries.")

    key_findings = key_findings[:3]

    # --- Step 4: Match conditions (max 3) ---
    matched_conditions: list[ClinicalConsideration] = []
    matched_tests: list[str] = []
    matched_questions: list[str] = []
    matched_monitoring: list[str] = []

    for rule in CLINICAL_CONDITION_RULES:
        if rule["keywords"].issubset(all_symptoms):
            matched_conditions.append(
                ClinicalConsideration(
                    condition=rule["condition"],
                    reasoning=rule["reasoning"],
                )
            )
            matched_tests.extend(rule.get("tests", []))
            matched_questions.extend(rule.get("questions", []))
            matched_monitoring.extend(rule.get("monitoring", []))
            if len(matched_conditions) >= 3:
                break

    if not matched_conditions:
        symptom_list_str = ", ".join(sorted(all_symptoms)[:4])
        matched_conditions.append(
            ClinicalConsideration(
                condition="Unclassified symptom cluster",
                reasoning=f"The reported symptoms ({symptom_list_str}) do not match a specific known pattern. Further clinical evaluation may be needed to determine the underlying cause.",
            )
        )

    # --- Step 5: Red flags (max 2, triage-aligned) ---
    red_flags: list[ClinicalRedFlag] = []
    for rule in RED_FLAG_RULES:
        if rule["keywords"].issubset(all_symptoms):
            aligned_severity = _suppress_severity_for_triage(
                rule["base_severity"], highest_triage
            )
            red_flags.append(
                ClinicalRedFlag(
                    issue=rule["issue"],
                    severity=aligned_severity,
                    reason=rule["reason"],
                )
            )
            if len(red_flags) >= 2:
                break

    # --- Step 6: Suggested next steps ---
    # Deduplicate
    seen_tests: set[str] = set()
    unique_tests: list[str] = []
    for t in matched_tests:
        if t not in seen_tests:
            seen_tests.add(t)
            unique_tests.append(t)
    seen_questions: set[str] = set()
    unique_questions: list[str] = []
    for q in matched_questions:
        if q not in seen_questions:
            seen_questions.add(q)
            unique_questions.append(q)
    seen_monitoring: set[str] = set()
    unique_monitoring: list[str] = []
    for m in matched_monitoring:
        if m not in seen_monitoring:
            seen_monitoring.add(m)
            unique_monitoring.append(m)

    # Fallback suggestions
    if not unique_questions:
        unique_questions = ["When did the symptoms first appear?", "Any known allergies or chronic conditions?"]
    if not unique_tests:
        unique_tests = ["CBC with differential"]
    if not unique_monitoring:
        unique_monitoring = ["Track symptom progression daily"]

    next_steps = ClinicalSuggestedNextSteps(
        questions_to_ask=unique_questions[:4],
        recommended_tests=unique_tests[:4],
        monitoring_advice=unique_monitoring[:3],
    )

    # --- Step 7: Clinical summary (2-3 lines) ---
    symptom_str = ", ".join(sorted(all_symptoms)[:4])
    condition_names = [c.condition for c in matched_conditions[:2]]
    conditions_str = " or ".join(condition_names)
    clinical_summary = (
        f"Patient presents with {symptom_str}. "
        f"The symptom pattern could indicate {conditions_str}. "
        f"{'Multiple HIGH-priority entries suggest urgency.' if high_count > 1 else 'Clinical correlation is recommended.'}"
    )

    # --- Step 8: Confidence level ---
    if total_entries >= 3 and has_duration and has_triage_data:
        confidence = "High"
    elif total_entries >= 1 and (has_duration or has_triage_data):
        confidence = "Moderate"
    else:
        confidence = "Low"

    return ClinicalInsightsResponse(
        clinical_summary=clinical_summary,
        key_findings=key_findings,
        possible_considerations=matched_conditions,
        red_flags=red_flags,
        suggested_next_steps=next_steps,
        confidence_level=confidence,
    )


TRIAGE_PRIORITY = {
    "LOW": 1, 
    "ROUTINE": 1, 
    "MEDIUM": 2, 
    "GENERAL": 2, 
    "HIGH": 3, 
    "URGENCY": 3, 
    "EMERGENCY": 4
}
CONSULTATION_TIME_FILTERS = {
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
    "30d": timedelta(days=30),
}


def clip_text(text: str, limit: int = 240) -> str:
    stripped = " ".join(text.split())
    if len(stripped) <= limit:
        return stripped
    return f"{stripped[: limit - 3].rstrip()}..."


def parse_huggingface_text(response_payload: object) -> str | None:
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


def generate_huggingface_text(
    *,
    prompt: str,
    model: str,
    max_new_tokens: int,
    temperature: float,
) -> str | None:
    if not HUGGINGFACE_API_TOKEN:
        return None

    try:
        response = requests.post(
            f"https://api-inference.huggingface.co/models/{model}",
            headers={
                "Authorization": f"Bearer {HUGGINGFACE_API_TOKEN}",
                "Content-Type": "application/json",
            },
            json={
                "inputs": prompt,
                "parameters": {
                    "max_new_tokens": max_new_tokens,
                    "temperature": temperature,
                    "return_full_text": False,
                },
            },
            timeout=25,
        )
        response.raise_for_status()
        return parse_huggingface_text(response.json())
    except requests.RequestException:
        return None


def is_medical_scope_message(
    message: str, recent_messages: list[dict[str, object]] | None = None
) -> bool:
    lowered_message = message.lower()

    if any(keyword in lowered_message for keyword in MEDICAL_SCOPE_KEYWORDS):
        return True

    if lowered_message.strip() in {"hi", "hello", "hey"}:
        return True

    if recent_messages:
        recent_text = " ".join(
            str(message_item.get("content", "")).lower()
            for message_item in recent_messages
        )
        if any(keyword in recent_text for keyword in MEDICAL_SCOPE_KEYWORDS):
            return True

    return False


def build_non_medical_refusal() -> str:
    return (
        "I can only help with medical symptoms, health concerns, medicines at a general safety level, "
        "and care-related questions. I cannot help with unrelated topics. If you want, describe the symptom, "
        "health issue, or medicine concern you need to discuss."
    )


def should_create_symptom_event(message: str) -> bool:
    lowered_message = message.lower()
    return any(keyword in lowered_message for keyword in SYMPTOM_EVENT_KEYWORDS)


def build_chat_prompt(
    *,
    patient_name: str,
    language: str,
    user_message: str,
    recent_messages: list[dict[str, object]],
) -> str:
    history_lines = []

    for message in recent_messages[-RECENT_CHAT_CONTEXT_MESSAGES:]:
        role = str(message.get("role", "user")).upper()
        content = clip_text(str(message.get("content", "")), limit=320)
        history_lines.append(f"{role}: {content}")

    history_block = "\n".join(history_lines) if history_lines else "No prior messages."

    return (
        "You are CareVista, a medical intake chatbot assisting a patient before clinician review.\n"
        "Allowed topics: symptoms, health concerns, general medicine-safety questions, diagnostics, triage, and consultation preparation.\n"
        "Disallowed behavior: do not prescribe, do not recommend medicine names, do not suggest dosages, do not diagnose, "
        "and do not provide treatment plans.\n"
        "If the patient mentions emergency red flags such as chest pain, severe breathlessness, unconsciousness, heavy bleeding, "
        "or stroke-like symptoms, advise urgent in-person or emergency care immediately.\n"
        "Keep the reply under 120 words. Prefer one concise paragraph and, when useful, one follow-up question.\n"
        f"Patient name: {patient_name}\n"
        f"Language tag: {language}\n"
        f"Recent conversation:\n{history_block}\n"
        f"Latest patient message:\nUSER: {user_message}"
    )


def build_fallback_chat_reply(user_message: str) -> str:
    structured_summary = build_structured_summary(user_message)
    symptoms = ", ".join(structured_summary.symptoms)

    if structured_summary.severity == "High":
        return (
            f"I noted {symptoms}. Because your message suggests higher-risk symptoms, please seek urgent clinician or emergency evaluation now. "
            "If you are able, tell me when this started and whether the symptoms are getting worse."
        )

    return (
        f"I noted {symptoms}. I can help organize your symptoms for the doctor, but I cannot prescribe medicines or treatment. "
        "Tell me when this started, how severe it feels, and whether anything makes it better or worse."
    )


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


def compute_highest_triage(entries: list[DoctorTimelineEntry]) -> str:
    highest = "LOW"

    for entry in entries:
        if TRIAGE_PRIORITY[entry.triage.level] > TRIAGE_PRIORITY[highest]:
            highest = entry.triage.level

    return highest


def build_triage_metrics(entries: list[DoctorTimelineEntry]) -> TriageMetrics:
    symptom_frequency = Counter(
        symptom
        for entry in entries
        for symptom in entry.structured_summary.symptoms
    )

    return TriageMetrics(
        high_count=sum(1 for entry in entries if entry.triage.level == "HIGH"),
        medium_count=sum(1 for entry in entries if entry.triage.level == "MEDIUM"),
        low_count=sum(1 for entry in entries if entry.triage.level == "LOW"),
        total_entries=len(entries),
        symptom_frequency=dict(symptom_frequency.most_common(8)),
    )


def build_patient_overview(
    patient_uid: str,
    patient_data: dict[str, object],
    recent_entries: list[DoctorTimelineEntry],
) -> DoctorPatientOverview:
    summary_text, summary_source, summary_model = summarize_timeline_with_huggingface(
        str(patient_data.get("name", "Patient")),
        recent_entries,
    )

    return DoctorPatientOverview(
        uid=patient_uid,
        name=str(patient_data.get("name", "Patient")),
        email=str(patient_data.get("email", "")),
        photo_url=patient_data.get("photo_url") if isinstance(patient_data.get("photo_url"), str) else None,
        created_at=str(patient_data.get("created_at", "")),
        timeframe_days=DEFAULT_TIMELINE_DAYS,
        summary_text=summary_text,
        summary_source=summary_source,
        summary_model=summary_model,
        highest_triage=compute_highest_triage(recent_entries),
        last_entry_at=recent_entries[0].created_at,
        recent_entries=recent_entries,
    )


def get_time_filter_since(time_filter: str) -> str | None:
    if time_filter == "all":
        return None

    delta = CONSULTATION_TIME_FILTERS.get(time_filter)
    if not delta:
        raise HTTPException(
            status_code=400,
            detail="Invalid time_filter. Use one of: 24h, 7d, 30d, all.",
        )

    return (datetime.utcnow() - delta).isoformat()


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


def summarize_timeline_with_huggingface(
    patient_name: str, entries: list[DoctorTimelineEntry]
) -> tuple[str, Literal["huggingface", "fallback"], str | None]:
    fallback_summary = build_fallback_timeline_summary(patient_name, entries)

    prompt = build_timeline_prompt(patient_name, entries)
    summary_text = generate_huggingface_text(
        prompt=prompt,
        model=HUGGINGFACE_SUMMARY_MODEL,
        max_new_tokens=220,
        temperature=0.2,
    )

    if not summary_text:
        return fallback_summary, "fallback", None

    return summary_text, "huggingface", HUGGINGFACE_SUMMARY_MODEL


def build_chat_symptom_entry(
    *,
    uid: str,
    language: str,
    raw_message: str,
    consent: ConsentPayload,
) -> SymptomIntakeResponse:
    now = datetime.utcnow().isoformat()
    structured_summary = build_structured_summary(raw_message.strip())
    triage = build_triage(structured_summary)
    doc_ref = (
        db.collection("users")
        .document(uid)
        .collection("symptom_intakes")
        .document()
    )

    symptom_record = {
        "id": doc_ref.id,
        "language": language,
        "input_mode": "chat",
        "raw_transcript": raw_message.strip(),
        "structured_summary": structured_summary.model_dump(),
        "triage": triage.model_dump(),
        "consent": consent.model_dump(),
        "created_at": now,
    }
    doc_ref.set(symptom_record)

    return SymptomIntakeResponse(**symptom_record)


def hash_otp_value(otp: str) -> str:
    return hashlib.sha256(otp.strip().encode("utf-8")).hexdigest()


def generate_numeric_otp(length: int = 6) -> str:
    return "".join(str(int.from_bytes(os.urandom(1), "big") % 10) for _ in range(length))


def get_patient_profile_by_identifier(patient_identifier: str) -> tuple[str, dict[str, object]]:
    normalized_identifier = patient_identifier.strip()
    patient_doc = db.collection("users").document(normalized_identifier).get()
    if patient_doc.exists:
        patient_data = patient_doc.to_dict() or {}
        if patient_data.get("role") == "patient":
            return patient_doc.id, patient_data

    patient_docs = (
        db.collection("users")
        .where("email", "==", normalized_identifier)
        .limit(1)
        .stream()
    )
    for doc in patient_docs:
        patient_data = doc.to_dict() or {}
        if patient_data.get("role") == "patient":
            return doc.id, patient_data

    raise HTTPException(status_code=404, detail="Patient could not be found.")


def verify_assisted_access_otp(
    *,
    otp_request_id: str,
    worker_account_id: str,
    patient_uid: str,
    otp: str,
):
    otp_ref = db.collection("assisted_access_otp_requests").document(otp_request_id)
    otp_doc = otp_ref.get()
    if not otp_doc.exists:
        raise HTTPException(status_code=400, detail="OTP request not found.")

    otp_data = otp_doc.to_dict() or {}
    if str(otp_data.get("worker_account_id", "")) != worker_account_id:
        raise HTTPException(status_code=403, detail="OTP request access denied.")
    if str(otp_data.get("patient_uid", "")) != patient_uid:
        raise HTTPException(status_code=400, detail="OTP request does not match this patient.")
    if bool(otp_data.get("consumed", False)):
        raise HTTPException(status_code=400, detail="OTP has already been used.")
    if str(otp_data.get("expires_at", "")) <= datetime.utcnow().isoformat():
        raise HTTPException(status_code=400, detail="OTP has expired.")
    if str(otp_data.get("otp_hash", "")) != hash_otp_value(otp):
        raise HTTPException(status_code=400, detail="Invalid OTP.")

    otp_ref.set(
        {
            "consumed": True,
            "consumed_at": datetime.utcnow().isoformat(),
        },
        merge=True,
    )


def ensure_assisted_session_status(
    session_ref, session_data: dict[str, object]
) -> dict[str, object]:
    if (
        str(session_data.get("status", "active")) == "active"
        and str(session_data.get("expires_at", "")) <= datetime.utcnow().isoformat()
    ):
        session_data = {
            **session_data,
            "status": "expired",
        }
        session_ref.set(
            {
                "status": "expired",
                "last_activity_at": datetime.utcnow().isoformat(),
            },
            merge=True,
        )
    return session_data


def get_assisted_access_session_or_404(session_id: str):
    session_ref = db.collection("assisted_access_sessions").document(session_id)
    session_doc = session_ref.get()
    if not session_doc.exists:
        raise HTTPException(status_code=404, detail="Assisted access session not found.")
    session_data = ensure_assisted_session_status(session_ref, session_doc.to_dict() or {})
    return session_ref, session_data


def require_worker_assisted_session_access(
    worker_account_id: str, session_id: str
) -> tuple[object, dict[str, object]]:
    session_ref, session_data = get_assisted_access_session_or_404(session_id)
    if str(session_data.get("worker_account_id", "")) != worker_account_id:
        raise HTTPException(status_code=403, detail="Assisted access denied.")
    if str(session_data.get("status", "")) != "active":
        raise HTTPException(status_code=403, detail="Assisted access session is not active.")
    return session_ref, session_data


def build_assisted_consent(input_mode: str) -> ConsentPayload:
    return ConsentPayload(
        recording=input_mode == "voice",
        transcription=True,
        sharing=True,
    )


def log_assisted_access_event(
    *,
    session_id: str,
    patient_uid: str,
    worker_account_id: str,
    actor_role: str,
    actor_id: str,
    action: str,
    details: dict[str, object] | None = None,
):
    event_id = uuid4().hex
    event = {
        "id": event_id,
        "session_id": session_id,
        "patient_uid": patient_uid,
        "worker_account_id": worker_account_id,
        "actor_role": actor_role,
        "actor_id": actor_id,
        "action": action,
        "timestamp": datetime.utcnow().isoformat(),
        "details": details or {},
    }
    db.collection("assisted_access_audit_logs").document(event_id).set(event)
    db.collection("assisted_access_sessions").document(session_id).collection("audit").document(event_id).set(event)


def build_assisted_session_summary(session_data: dict[str, object]) -> AssistedAccessSessionSummary:
    expires_at = str(session_data.get("expires_at", ""))
    remaining_seconds = max(
        0,
        int(
            (
                datetime.fromisoformat(expires_at) - datetime.utcnow()
            ).total_seconds()
        ),
    ) if expires_at else 0
    status = str(session_data.get("status", "active"))
    if remaining_seconds == 0 and status == "active":
        status = "expired"
    return AssistedAccessSessionSummary(
        id=str(session_data.get("id", "")),
        patient_uid=str(session_data.get("patient_uid", "")),
        patient_name=str(session_data.get("patient_name", "Patient")),
        patient_email=str(session_data.get("patient_email", "")),
        institution_registration_id=str(session_data.get("institution_registration_id", "")),
        worker_account_id=str(session_data.get("worker_account_id", "")),
        worker_name=str(session_data.get("worker_name", "Health Worker")),
        status=status,  # type: ignore[arg-type]
        consent_mode=str(session_data.get("consent_mode", "text")),  # type: ignore[arg-type]
        consent_language=str(session_data.get("consent_language", "en")),
        consent_statement=str(session_data.get("consent_statement", "")),
        created_at=str(session_data.get("created_at", "")),
        expires_at=expires_at,
        last_activity_at=str(session_data.get("last_activity_at", session_data.get("created_at", ""))),
        remaining_seconds=remaining_seconds,
        extension_count=int(session_data.get("extension_count", 0)),
    )


def list_patient_consultation_summaries(patient_uid: str) -> list[dict[str, object]]:
    request_docs = (
        db.collection("consultation_requests")
        .where("patient_uid", "==", patient_uid)
        .stream()
    )
    consultations: list[dict[str, object]] = []
    for request_doc in request_docs:
        request_data = request_doc.to_dict()
        if not request_data:
            continue
        consultations.append(
            {
                "consultation_request_id": str(request_data.get("id", request_doc.id)),
                "patient_uid": patient_uid,
                "patient_name": str(request_data.get("patient_name", "Patient")),
                "patient_email": str(request_data.get("patient_email", "")),
                "patient_age": request_data.get("patient_age"),
                "doctor_registration_number": str(
                    request_data.get("doctor_registration_number", "")
                ),
                "doctor_name": str(request_data.get("doctor_name", "Doctor")),
                "status": str(request_data.get("status", "pending")),
                "created_at": str(request_data.get("created_at", "")),
                "updated_at": (
                    str(request_data.get("updated_at"))
                    if request_data.get("updated_at")
                    else None
                ),
                "call_room_id": (
                    str(request_data.get("call_room_id"))
                    if request_data.get("call_room_id")
                    else None
                ),
                "call_room_url": (
                    str(request_data.get("call_room_url"))
                    if request_data.get("call_room_url")
                    else None
                ),
                "chat_enabled": bool(request_data.get("chat_enabled", False)),
                "prescription_available": bool(
                    request_data.get("prescription_available", False)
                ),
                "prescription_created_at": (
                    str(request_data.get("prescription_created_at"))
                    if request_data.get("prescription_created_at")
                    else None
                ),
            }
        )
    consultations.sort(key=lambda item: str(item.get("created_at", "")), reverse=True)
    return consultations


def load_recent_chat_messages(uid: str, session_id: str) -> list[dict[str, object]]:
    message_docs = (
        db.collection("users")
        .document(uid)
        .collection("chat_sessions")
        .document(session_id)
        .collection("messages")
        .order_by("created_at", direction=firestore.Query.DESCENDING)
        .limit(RECENT_CHAT_CONTEXT_MESSAGES)
        .stream()
    )

    recent_messages = []
    for message_doc in message_docs:
        message_data = message_doc.to_dict()
        if message_data:
            recent_messages.append(message_data)

    recent_messages.reverse()
    return recent_messages


def generate_patient_chat_reply(
    *,
    patient_name: str,
    language: str,
    user_message: str,
    recent_messages: list[dict[str, object]],
) -> tuple[str, bool, Literal["huggingface", "fallback"]]:
    in_scope = is_medical_scope_message(user_message, recent_messages)

    if not in_scope:
        return build_non_medical_refusal(), False, "fallback"

    prompt = build_chat_prompt(
        patient_name=patient_name,
        language=language,
        user_message=user_message,
        recent_messages=recent_messages,
    )
    generated_reply = generate_huggingface_text(
        prompt=prompt,
        model=HUGGINGFACE_CHAT_MODEL,
        max_new_tokens=180,
        temperature=0.3,
    )

    if generated_reply:
        return generated_reply, True, "huggingface"

    return build_fallback_chat_reply(user_message), True, "fallback"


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


def build_consultation_room(consultation_request_id: str) -> tuple[str, str]:
    room_id = f"carevista-{consultation_request_id[:16].lower()}"
    return room_id, f"https://meet.jit.si/{room_id}"


def load_consultation_messages(
    consultation_request_id: str,
) -> list[ConsultationMessage]:
    message_docs = (
        db.collection("consultation_requests")
        .document(consultation_request_id)
        .collection("messages")
        .order_by("created_at", direction=firestore.Query.ASCENDING)
        .limit(200)
        .stream()
    )

    messages: list[ConsultationMessage] = []
    for message_doc in message_docs:
        message_data = message_doc.to_dict()
        if message_data:
            messages.append(ConsultationMessage(**message_data))

    return messages


def get_consultation_request_or_404(consultation_request_id: str):
    request_ref = db.collection("consultation_requests").document(
        consultation_request_id
    )
    request_doc = request_ref.get()

    if not request_doc.exists:
        raise HTTPException(status_code=404, detail="Consultation request not found.")

    return request_ref, request_doc.to_dict() or {}


def require_patient_consultation_access(uid: str, consultation_request_id: str):
    request_ref, request_data = get_consultation_request_or_404(
        consultation_request_id
    )
    if str(request_data.get("patient_uid", "")) != uid:
        raise HTTPException(status_code=403, detail="Consultation access denied.")

    return request_ref, request_data


def require_doctor_consultation_access(
    doctor_registration_number: str, consultation_request_id: str
):
    request_ref, request_data = get_consultation_request_or_404(
        consultation_request_id
    )
    if (
        str(request_data.get("doctor_registration_number", ""))
        != doctor_registration_number
    ):
        raise HTTPException(status_code=403, detail="Consultation access denied.")

    return request_ref, request_data


def require_active_consultation_chat(request_data: dict[str, object]):
    if str(request_data.get("status", "")).lower() not in {"accepted", "completed"}:
        raise HTTPException(
            status_code=400,
            detail="Consultation chat is available only after the request is accepted.",
        )


def pdf_escape(value: str) -> str:
    return (
        value.replace("\\", "\\\\")
        .replace("(", "\\(")
        .replace(")", "\\)")
    )


def build_simple_pdf(lines: list[str]) -> bytes:
    content_lines = ["BT", "/F1 12 Tf", "50 780 Td", "14 TL"]
    for index, line in enumerate(lines):
        safe_line = pdf_escape(line[:1500])
        if index == 0:
            content_lines.append(f"({safe_line}) Tj")
        else:
            content_lines.append(f"T* ({safe_line}) Tj")
    content_lines.append("ET")
    stream = "\n".join(content_lines).encode("latin-1", errors="replace")

    objects = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n",
        b"4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        f"5 0 obj << /Length {len(stream)} >> stream\n".encode("latin-1")
        + stream
        + b"\nendstream endobj\n",
    ]

    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(pdf))
        pdf.extend(obj)

    xref_offset = len(pdf)
    pdf.extend(f"xref\n0 {len(offsets)}\n".encode("latin-1"))
    pdf.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        pdf.extend(f"{offset:010d} 00000 n \n".encode("latin-1"))
    pdf.extend(
        (
            f"trailer << /Size {len(offsets)} /Root 1 0 R >>\n"
            f"startxref\n{xref_offset}\n%%EOF"
        ).encode("latin-1")
    )
    return bytes(pdf)


def build_prescription_pdf(
    *,
    doctor_name: str,
    doctor_registration_number: str,
    patient_name: str,
    diagnosis: str,
    medications: str,
    instructions: str,
    signature_name: str,
    issued_at: str,
) -> tuple[bytes, str]:
    signature_digest = hashlib.sha256(
        f"{signature_name}|{doctor_registration_number}|{issued_at}".encode("utf-8")
    ).hexdigest()[:16].upper()
    lines = [
        "CareVista Prescription",
        "",
        f"Issued At: {issued_at}",
        f"Patient: {patient_name}",
        f"Doctor: Dr. {doctor_name}",
        f"Registration: {doctor_registration_number}",
        "",
        "Diagnosis / Clinical Note:",
        diagnosis,
        "",
        "Medications / Prescription:",
        medications,
        "",
        "Instructions:",
        instructions,
        "",
        f"E-Signature: {signature_name}",
        f"Verification Code: {signature_digest}",
    ]
    return build_simple_pdf(lines), signature_digest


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
            age=profile_data.get("age"),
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
        "age": None,
        "created_at": now,
    }
    doc_ref.set(profile)

    return PatientProfile(**profile, created_at=now) if "created_at" not in profile else PatientProfile(**profile)


@app.post("/api/patient/chat", response_model=PatientChatResponse, status_code=201)
async def patient_chat(
    payload: PatientChatRequest,
    decoded_token: dict = Depends(verify_firebase_token),
):
    if not payload.consent.transcription:
        raise HTTPException(
            status_code=400,
            detail="Transcription consent is required before using the medical chat.",
        )

    uid = decoded_token["uid"]
    patient_name = decoded_token.get("name", "Patient") or "Patient"
    now = datetime.utcnow().isoformat()
    session_id = payload.session_id or uuid4().hex
    session_ref = (
        db.collection("users")
        .document(uid)
        .collection("chat_sessions")
        .document(session_id)
    )
    session_doc = session_ref.get()
    session_data = session_doc.to_dict() if session_doc.exists else {}
    created_at = session_data.get("created_at", now)
    recent_messages = load_recent_chat_messages(uid, session_id)
    reply_text, in_medical_scope, _reply_source = generate_patient_chat_reply(
        patient_name=patient_name,
        language=payload.language,
        user_message=payload.message.strip(),
        recent_messages=recent_messages,
    )

    user_message = {
        "id": uuid4().hex,
        "role": "user",
        "content": payload.message.strip(),
        "created_at": now,
        "in_medical_scope": in_medical_scope,
    }
    assistant_message = {
        "id": uuid4().hex,
        "role": "assistant",
        "content": reply_text,
        "created_at": now,
        "in_medical_scope": in_medical_scope,
    }

    messages_collection = session_ref.collection("messages")
    messages_collection.document(user_message["id"]).set(user_message)
    messages_collection.document(assistant_message["id"]).set(assistant_message)

    session_ref.set(
        {
            "session_id": session_id,
            "language": payload.language,
            "created_at": created_at,
            "updated_at": now,
            "last_message_preview": clip_text(payload.message, limit=160),
            "message_count": int(session_data.get("message_count", 0)) + 2,
            "sharing": payload.consent.sharing,
            "transcription": payload.consent.transcription,
        },
        merge=True,
    )

    extracted_symptom_entry: SymptomIntakeResponse | None = None
    if in_medical_scope and should_create_symptom_event(payload.message):
        extracted_symptom_entry = build_chat_symptom_entry(
            uid=uid,
            language=payload.language,
            raw_message=payload.message,
            consent=payload.consent,
        )

    return PatientChatResponse(
        session_id=session_id,
        session_created_at=created_at,
        session_updated_at=now,
        reply=PatientChatMessage(**assistant_message),
        extracted_symptom_entry=extracted_symptom_entry,
    )


@app.get("/api/patient/profile", response_model=PatientProfile)
async def get_patient_profile(
    decoded_token: dict = Depends(verify_firebase_token),
):
    uid = decoded_token["uid"]
    profile_doc = db.collection("users").document(uid).get()

    if not profile_doc.exists:
        raise HTTPException(status_code=404, detail="Patient profile not found.")

    profile_data = profile_doc.to_dict() or {}
    return PatientProfile(
        uid=uid,
        name=profile_data.get("name", decoded_token.get("name", "")),
        email=profile_data.get("email", decoded_token.get("email", "")),
        role=profile_data.get("role", "patient"),
        photo_url=profile_data.get("photo_url", decoded_token.get("picture")),
        age=profile_data.get("age"),
        created_at=profile_data.get("created_at", ""),
    )


@app.put("/api/patient/profile", response_model=PatientProfile)
async def update_patient_profile(
    payload: PatientProfileUpdateRequest,
    decoded_token: dict = Depends(verify_firebase_token),
):
    uid = decoded_token["uid"]
    profile_ref = db.collection("users").document(uid)
    profile_doc = profile_ref.get()

    if not profile_doc.exists:
        raise HTTPException(status_code=404, detail="Patient profile not found.")

    existing_profile = profile_doc.to_dict() or {}
    updated_profile = {
        **existing_profile,
        "uid": uid,
        "name": payload.name.strip(),
        "email": existing_profile.get("email", decoded_token.get("email", "")),
        "role": "patient",
        "photo_url": existing_profile.get("photo_url", decoded_token.get("picture")),
        "age": payload.age,
        "created_at": existing_profile.get("created_at", ""),
    }
    profile_ref.set(updated_profile, merge=True)

    return PatientProfile(**updated_profile)


@app.get(
    "/api/patient/chat/sessions",
    response_model=PatientChatSessionListResponse,
)
async def list_patient_chat_sessions(
    decoded_token: dict = Depends(verify_firebase_token),
):
    uid = decoded_token["uid"]
    session_docs = (
        db.collection("users")
        .document(uid)
        .collection("chat_sessions")
        .order_by("updated_at", direction=firestore.Query.DESCENDING)
        .stream()
    )

    sessions = []
    for session_doc in session_docs:
        session_data = session_doc.to_dict()
        if not session_data:
            continue

        sessions.append(
            PatientChatSessionSummary(
                session_id=session_doc.id,
                language=session_data.get("language", "en"),
                created_at=session_data.get("created_at", ""),
                updated_at=session_data.get("updated_at", ""),
                last_message_preview=session_data.get("last_message_preview", ""),
                message_count=int(session_data.get("message_count", 0)),
            )
        )

    return PatientChatSessionListResponse(sessions=sessions)


@app.get(
    "/api/patient/chat/sessions/{session_id}",
    response_model=PatientChatSessionDetail,
)
async def get_patient_chat_session(
    session_id: str,
    decoded_token: dict = Depends(verify_firebase_token),
):
    uid = decoded_token["uid"]
    session_ref = (
        db.collection("users")
        .document(uid)
        .collection("chat_sessions")
        .document(session_id)
    )
    session_doc = session_ref.get()

    if not session_doc.exists:
        raise HTTPException(status_code=404, detail="Chat session not found.")

    session_data = session_doc.to_dict() or {}
    message_docs = (
        session_ref.collection("messages")
        .order_by("created_at", direction=firestore.Query.ASCENDING)
        .stream()
    )
    messages = []
    for message_doc in message_docs:
        message_data = message_doc.to_dict()
        if message_data:
            messages.append(PatientChatMessage(**message_data))

    return PatientChatSessionDetail(
        session_id=session_id,
        language=session_data.get("language", "en"),
        created_at=session_data.get("created_at", ""),
        updated_at=session_data.get("updated_at", ""),
        messages=messages,
    )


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


@app.get("/api/doctors", response_model=DoctorDirectoryResponse)
async def list_doctors_for_patients():
    doctor_docs = (
        db.collection("doctor_accounts")
        .order_by("created_at", direction=firestore.Query.ASCENDING)
        .stream()
    )
    doctors = []

    for doctor_doc in doctor_docs:
        doctor_data = doctor_doc.to_dict()
        if not doctor_data:
            continue

        doctors.append(
            DoctorDirectoryEntry(
                id=doctor_data.get("id", doctor_doc.id),
                name=doctor_data.get("name", "Doctor"),
                registration_number=doctor_data.get(
                    "registration_number", doctor_doc.id
                ),
                role=doctor_data.get("role", "doctor"),
                created_at=doctor_data.get("created_at", ""),
                specialty=doctor_data.get("specialty"),
                bio=doctor_data.get("bio"),
                location=doctor_data.get("location"),
                availability_note=doctor_data.get("availability_note"),
            )
        )

    return DoctorDirectoryResponse(doctors=doctors)


@app.post(
    "/api/patient/consultations",
    response_model=ConsultationSelectionResponse,
    status_code=201,
)
async def create_consultation_selection(
    payload: ConsultationSelectionRequest,
    decoded_token: dict = Depends(verify_firebase_token),
):
    uid = decoded_token["uid"]
    normalized_registration_number = normalize_registration_number(
        payload.doctor_registration_number
    )
    doctor_ref = (
        db.collection("doctor_accounts")
        .document(normalized_registration_number)
    )
    doctor_doc = doctor_ref.get()

    if not doctor_doc.exists:
        raise HTTPException(status_code=404, detail="Doctor not found.")

    doctor_data = doctor_doc.to_dict() or {}
    patient_doc = db.collection("users").document(uid).get()
    patient_data = patient_doc.to_dict() if patient_doc.exists else {}
    now = datetime.utcnow().isoformat()
    selection_ref = db.collection("consultation_requests").document()
    patient_selection_ref = (
        db.collection("users")
        .document(uid)
        .collection("consultation_requests")
        .document(selection_ref.id)
    )
    selection_record = {
        "id": selection_ref.id,
        "patient_uid": uid,
        "patient_name": str(
            patient_data.get("name")
            or decoded_token.get("name")
            or "Patient"
        ),
        "patient_email": str(
            patient_data.get("email")
            or decoded_token.get("email")
            or ""
        ),
        "patient_age": patient_data.get("age"),
        "doctor_registration_number": normalized_registration_number,
        "doctor_name": doctor_data.get("name", "Doctor"),
        "status": "pending",
        "created_at": now,
        "updated_at": now,
        "chat_enabled": False,
        "call_room_id": None,
        "call_room_url": None,
        "prescription_available": False,
        "prescription_created_at": None,
    }
    selection_ref.set(selection_record)
    patient_selection_ref.set(selection_record)

    return ConsultationSelectionResponse(**selection_record)


@app.get(
    "/api/patient/consultations",
    response_model=PatientConsultationListResponse,
)
async def list_patient_consultations(
    decoded_token: dict = Depends(verify_firebase_token),
):
    uid = decoded_token["uid"]
    request_docs = (
        db.collection("consultation_requests")
        .where("patient_uid", "==", uid)
        .stream()
    )

    consultations: list[ConsultationSummary] = []
    for request_doc in request_docs:
        request_data = request_doc.to_dict()
        if not request_data:
            continue

        consultations.append(
            ConsultationSummary(
                consultation_request_id=str(request_data.get("id", request_doc.id)),
                patient_uid=uid,
                patient_name=str(request_data.get("patient_name", "Patient")),
                patient_email=str(
                    request_data.get("patient_email")
                    or decoded_token.get("email")
                    or ""
                ),
                patient_age=request_data.get("patient_age"),
                doctor_registration_number=str(
                    request_data.get("doctor_registration_number", "")
                ),
                doctor_name=str(request_data.get("doctor_name", "Doctor")),
                status=str(request_data.get("status", "pending")),
                created_at=str(request_data.get("created_at", "")),
                updated_at=(
                    str(request_data.get("updated_at"))
                    if request_data.get("updated_at")
                    else None
                ),
                chat_enabled=bool(request_data.get("chat_enabled", False)),
                call_room_id=(
                    str(request_data.get("call_room_id"))
                    if request_data.get("call_room_id")
                    else None
                ),
                call_room_url=(
                    str(request_data.get("call_room_url"))
                    if request_data.get("call_room_url")
                    else None
                ),
                prescription_available=bool(
                    request_data.get("prescription_available", False)
                ),
                prescription_created_at=(
                    str(request_data.get("prescription_created_at"))
                    if request_data.get("prescription_created_at")
                    else None
                ),
            )
        )

    consultations.sort(key=lambda item: item.created_at, reverse=True)
    return PatientConsultationListResponse(consultations=consultations)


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

        patients.append(
            build_patient_overview(patient_doc.id, patient_data, recent_entries)
        )

    patients.sort(key=lambda patient: patient.last_entry_at, reverse=True)

    return DoctorPatientOverviewResponse(
        generated_at=now.isoformat(),
        timeframe_days=DEFAULT_TIMELINE_DAYS,
        patients=patients,
    )


@app.get("/api/doctor/profile", response_model=DoctorProfile)
async def get_doctor_profile(
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    doctor_doc = (
        db.collection("doctor_accounts")
        .document(doctor_registration_number)
        .get()
    )
    doctor_data = doctor_doc.to_dict() or {}

    return DoctorProfile(
        id=doctor_data.get("id", doctor_registration_number),
        name=doctor_data.get("name", "Doctor"),
        registration_number=doctor_data.get(
            "registration_number", doctor_registration_number
        ),
        role=doctor_data.get("role", "doctor"),
        created_at=doctor_data.get("created_at", ""),
        specialty=doctor_data.get("specialty"),
        bio=doctor_data.get("bio"),
        location=doctor_data.get("location"),
        availability_note=doctor_data.get("availability_note"),
    )


@app.put("/api/doctor/profile", response_model=DoctorProfile)
async def update_doctor_profile(
    payload: DoctorProfileUpdateRequest,
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    doctor_ref = (
        db.collection("doctor_accounts")
        .document(doctor_registration_number)
    )
    doctor_doc = doctor_ref.get()

    if not doctor_doc.exists:
        raise HTTPException(status_code=404, detail="Doctor profile not found.")

    existing_doctor = doctor_doc.to_dict() or {}
    updated_doctor = {
        **existing_doctor,
        "id": existing_doctor.get("id", doctor_registration_number),
        "name": payload.name.strip(),
        "registration_number": existing_doctor.get(
            "registration_number", doctor_registration_number
        ),
        "role": existing_doctor.get("role", "doctor"),
        "created_at": existing_doctor.get("created_at", ""),
        "specialty": payload.specialty.strip() if payload.specialty else None,
        "bio": payload.bio.strip() if payload.bio else None,
        "location": payload.location.strip() if payload.location else None,
        "availability_note": payload.availability_note.strip()
        if payload.availability_note
        else None,
    }
    doctor_ref.set(updated_doctor, merge=True)

    return DoctorProfile(**updated_doctor)


@app.get(
    "/api/doctor/consultation-requests",
    response_model=DoctorConsultationRequestsResponse,
)
async def list_doctor_consultation_requests(
    time_filter: str = "7d",
    triage: str = "all",
    status: str = "pending",
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    triage_filter = triage.upper()
    status_filter = status.lower()
    if triage_filter not in {"ALL", "LOW", "MEDIUM", "HIGH"}:
        raise HTTPException(
            status_code=400,
            detail="Invalid triage filter. Use one of: all, low, medium, high.",
        )
    if status_filter not in {"all", "pending", "accepted", "completed"}:
        raise HTTPException(
            status_code=400,
            detail="Invalid status filter. Use one of: all, pending, accepted, completed.",
        )

    since_iso = get_time_filter_since(time_filter)
    request_docs = db.collection("consultation_requests").stream()

    requests_list: list[DoctorConsultationRequestItem] = []
    for request_doc in request_docs:
        request_data = request_doc.to_dict()
        if not request_data:
            continue

        if since_iso and str(request_data.get("created_at", "")) < since_iso:
            continue
        request_status = str(request_data.get("status", "pending")).lower()
        if status_filter != "all" and request_status != status_filter:
            continue
        if (
            str(request_data.get("doctor_registration_number", ""))
            != doctor_registration_number
        ):
            continue

        patient_uid = str(request_data.get("patient_uid", ""))
        patient_doc = db.collection("users").document(patient_uid).get()
        patient_data = patient_doc.to_dict() if patient_doc.exists else {}
        recent_entries = get_recent_shared_entries(
            patient_uid,
            (datetime.utcnow() - timedelta(days=DEFAULT_TIMELINE_DAYS)).isoformat(),
        )
        if recent_entries:
            patient_overview = build_patient_overview(
                patient_uid,
                patient_data,
                recent_entries,
            )
            highest_triage = patient_overview.highest_triage
            latest_log_at = patient_overview.last_entry_at
            summary_text = patient_overview.summary_text
            summary_source = patient_overview.summary_source
            summary_model = patient_overview.summary_model
        else:
            highest_triage = "LOW"
            latest_log_at = None
            summary_text = (
                "No shared symptom timeline is available yet. Open the request to "
                "review the patient profile and accept consultation when ready."
            )
            summary_source = "fallback"
            summary_model = None

        if triage_filter != "ALL" and highest_triage != triage_filter:
            continue

        requests_list.append(
            DoctorConsultationRequestItem(
                consultation_request_id=str(request_data.get("id", request_doc.id)),
                patient_uid=patient_uid,
                patient_name=str(
                    patient_data.get("name")
                    or request_data.get("patient_name")
                    or "Patient"
                ),
                patient_email=str(
                    patient_data.get("email")
                    or request_data.get("patient_email")
                    or "No email provided"
                ),
                patient_age=(
                    patient_data.get("age")
                    if patient_doc.exists
                    else request_data.get("patient_age")
                ),
                doctor_registration_number=doctor_registration_number,
                doctor_name=str(request_data.get("doctor_name", "Doctor")),
                status=request_status,
                created_at=str(request_data.get("created_at", "")),
                updated_at=(
                    str(request_data.get("updated_at"))
                    if request_data.get("updated_at")
                    else None
                ),
                chat_enabled=bool(request_data.get("chat_enabled", False)),
                call_room_id=(
                    str(request_data.get("call_room_id"))
                    if request_data.get("call_room_id")
                    else None
                ),
                call_room_url=(
                    str(request_data.get("call_room_url"))
                    if request_data.get("call_room_url")
                    else None
                ),
                prescription_available=bool(
                    request_data.get("prescription_available", False)
                ),
                prescription_created_at=(
                    str(request_data.get("prescription_created_at"))
                    if request_data.get("prescription_created_at")
                    else None
                ),
                highest_triage=highest_triage,
                latest_log_at=latest_log_at,
                summary_text=summary_text,
                summary_source=summary_source,
                summary_model=summary_model,
            )
        )

    requests_list.sort(key=lambda item: item.created_at, reverse=True)

    return DoctorConsultationRequestsResponse(
        generated_at=datetime.utcnow().isoformat(),
        time_filter=time_filter,
        triage_filter=triage_filter.lower(),
        status_filter=status_filter,
        requests=requests_list,
    )


@app.get(
    "/api/doctor/consultation-requests/{patient_uid}/{consultation_request_id}",
    response_model=DoctorConsultationRequestDetail,
)
async def get_doctor_consultation_request_detail(
    patient_uid: str,
    consultation_request_id: str,
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    request_ref = db.collection("consultation_requests").document(
        consultation_request_id
    )
    request_doc = request_ref.get()

    if not request_doc.exists:
        raise HTTPException(status_code=404, detail="Consultation request not found.")

    request_data = request_doc.to_dict() or {}
    if request_data.get("doctor_registration_number") != doctor_registration_number:
        raise HTTPException(status_code=403, detail="Consultation request access denied.")

    patient_doc = db.collection("users").document(patient_uid).get()
    patient_data = patient_doc.to_dict() if patient_doc.exists else {}
    recent_entries = get_recent_shared_entries(
        patient_uid,
        (datetime.utcnow() - timedelta(days=DEFAULT_TIMELINE_DAYS)).isoformat(),
    )
    if recent_entries:
        patient_overview = build_patient_overview(
            patient_uid, patient_data, recent_entries
        )
        highest_triage = patient_overview.highest_triage
        latest_log_at = patient_overview.last_entry_at
        summary_text = patient_overview.summary_text
        summary_source = patient_overview.summary_source
        summary_model = patient_overview.summary_model
        triage_metrics = build_triage_metrics(recent_entries)
    else:
        highest_triage = "LOW"
        latest_log_at = None
        summary_text = (
            "No shared symptom timeline is available yet. Review the request details "
            "and wait for new patient symptom logs if clinical context is needed."
        )
        summary_source = "fallback"
        summary_model = None
        triage_metrics = build_triage_metrics([])

    return DoctorConsultationRequestDetail(
        consultation_request_id=consultation_request_id,
        patient_uid=patient_uid,
        patient_name=str(
            patient_data.get("name")
            or request_data.get("patient_name")
            or patient_data.get("display_name")
            or "Patient"
        ),
        patient_email=str(
            patient_data.get("email")
            or request_data.get("patient_email")
            or "No email provided"
        ),
        patient_age=(
            patient_data.get("age")
            if patient_doc.exists
            else request_data.get("patient_age")
        ),
        patient_photo_url=(
            patient_data.get("photo_url")
            if isinstance(patient_data.get("photo_url"), str)
            else None
        ),
        doctor_registration_number=doctor_registration_number,
        doctor_name=str(request_data.get("doctor_name", "Doctor")),
        status=str(request_data.get("status", "pending")),
        created_at=str(request_data.get("created_at", "")),
        updated_at=(
            str(request_data.get("updated_at"))
            if request_data.get("updated_at")
            else None
        ),
        chat_enabled=bool(request_data.get("chat_enabled", False)),
        call_room_id=(
            str(request_data.get("call_room_id"))
            if request_data.get("call_room_id")
            else None
        ),
        call_room_url=(
            str(request_data.get("call_room_url"))
            if request_data.get("call_room_url")
            else None
        ),
        prescription_available=bool(request_data.get("prescription_available", False)),
        prescription_created_at=(
            str(request_data.get("prescription_created_at"))
            if request_data.get("prescription_created_at")
            else None
        ),
        highest_triage=highest_triage,
        latest_log_at=latest_log_at,
        timeframe_days=DEFAULT_TIMELINE_DAYS,
        summary_text=summary_text,
        summary_source=summary_source,
        summary_model=summary_model,
        triage_metrics=triage_metrics,
        recent_entries=recent_entries,
    )


# ---------------------------------------------------------------------------
# AI Clinical Insights — Endpoints
# ---------------------------------------------------------------------------


@app.get(
    "/api/doctor/consultation-requests/{patient_uid}/{consultation_request_id}/clinical-insights",
    response_model=ClinicalInsightsResponse,
)
async def get_clinical_insights(
    patient_uid: str,
    consultation_request_id: str,
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    request_ref = db.collection("consultation_requests").document(
        consultation_request_id
    )
    request_doc = request_ref.get()

    if not request_doc.exists:
        raise HTTPException(status_code=404, detail="Consultation request not found.")

    request_data = request_doc.to_dict() or {}
    if request_data.get("doctor_registration_number") != doctor_registration_number:
        raise HTTPException(status_code=403, detail="Consultation request access denied.")

    recent_entries_raw = get_recent_shared_entries(
        patient_uid,
        (datetime.utcnow() - timedelta(days=DEFAULT_TIMELINE_DAYS)).isoformat(),
    )

    if recent_entries_raw:
        patient_doc = db.collection("users").document(patient_uid).get()
        patient_data = patient_doc.to_dict() if patient_doc.exists else {}
        patient_overview = build_patient_overview(
            patient_uid, patient_data, recent_entries_raw
        )
        highest_triage = patient_overview.highest_triage
        summary_text = patient_overview.summary_text
        triage_metrics = build_triage_metrics(recent_entries_raw)

        entries_as_dicts = []
        for entry in recent_entries_raw:
            if isinstance(entry, dict):
                entry_data = entry
            elif hasattr(entry, "model_dump"):
                entry_data = entry.model_dump()
            elif hasattr(entry, "dict"):
                entry_data = entry.dict()
            else:
                entry_data = entry
            entries_as_dicts.append(entry_data)
    else:
        highest_triage = "LOW"
        summary_text = "No shared symptom timeline is available."
        triage_metrics = build_triage_metrics([])
        entries_as_dicts = []

    triage_metrics_dict = (
        triage_metrics.dict()
        if hasattr(triage_metrics, "dict")
        else triage_metrics.model_dump()
        if hasattr(triage_metrics, "model_dump")
        else triage_metrics
    )

    return generate_clinical_insights(
        summary_text=summary_text,
        recent_entries=entries_as_dicts,
        triage_metrics=triage_metrics_dict,
        highest_triage=highest_triage,
    )


@app.post(
    "/api/doctor/consultation-requests/{patient_uid}/{consultation_request_id}/clinical-insights/feedback",
)
async def submit_clinical_insight_feedback(
    patient_uid: str,
    consultation_request_id: str,
    feedback: ClinicalInsightFeedbackRequest,
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    request_ref = db.collection("consultation_requests").document(
        consultation_request_id
    )
    request_doc = request_ref.get()

    if not request_doc.exists:
        raise HTTPException(status_code=404, detail="Consultation request not found.")

    request_data = request_doc.to_dict() or {}
    if request_data.get("doctor_registration_number") != doctor_registration_number:
        raise HTTPException(status_code=403, detail="Consultation request access denied.")

    feedback_doc = {
        "consultation_request_id": consultation_request_id,
        "patient_uid": patient_uid,
        "doctor_registration_number": doctor_registration_number,
        "action": feedback.action,
        "doctor_notes": feedback.doctor_notes,
        "created_at": datetime.utcnow().isoformat(),
    }

    db.collection("clinical_insight_feedback").add(feedback_doc)

    return {
        "status": "ok",
        "action": feedback.action,
        "created_at": feedback_doc["created_at"],
    }


@app.post(
    "/api/doctor/consultation-requests/{patient_uid}/{consultation_request_id}/accept",
    response_model=ConsultationStatusUpdateResponse,
)
async def accept_doctor_consultation_request(
    patient_uid: str,
    consultation_request_id: str,
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    request_ref = db.collection("consultation_requests").document(
        consultation_request_id
    )
    patient_request_ref = (
        db.collection("users")
        .document(patient_uid)
        .collection("consultation_requests")
        .document(consultation_request_id)
    )
    request_doc = request_ref.get()

    if not request_doc.exists:
        raise HTTPException(status_code=404, detail="Consultation request not found.")

    request_data = request_doc.to_dict() or {}
    if request_data.get("doctor_registration_number") != doctor_registration_number:
        raise HTTPException(status_code=403, detail="Consultation request access denied.")

    now = datetime.utcnow().isoformat()
    call_room_id, call_room_url = build_consultation_room(consultation_request_id)
    request_ref.set(
        {
            "status": "accepted",
            "updated_at": now,
            "chat_enabled": True,
            "call_room_id": call_room_id,
            "call_room_url": call_room_url,
        },
        merge=True,
    )
    patient_request_ref.set(
        {
            "status": "accepted",
            "updated_at": now,
            "chat_enabled": True,
            "call_room_id": call_room_id,
            "call_room_url": call_room_url,
        },
        merge=True,
    )

    return ConsultationStatusUpdateResponse(
        id=consultation_request_id,
        status="accepted",
        updated_at=now,
    )


@app.post(
    "/api/doctor/consultation-requests/{patient_uid}/{consultation_request_id}/complete",
    response_model=ConsultationStatusUpdateResponse,
)
async def complete_doctor_consultation_request(
    patient_uid: str,
    consultation_request_id: str,
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    request_ref = db.collection("consultation_requests").document(
        consultation_request_id
    )
    patient_request_ref = (
        db.collection("users")
        .document(patient_uid)
        .collection("consultation_requests")
        .document(consultation_request_id)
    )
    request_doc = request_ref.get()

    if not request_doc.exists:
        raise HTTPException(status_code=404, detail="Consultation request not found.")

    request_data = request_doc.to_dict() or {}
    if request_data.get("doctor_registration_number") != doctor_registration_number:
        raise HTTPException(status_code=403, detail="Consultation request access denied.")

    if str(request_data.get("status", "")).lower() != "accepted":
        raise HTTPException(
            status_code=400,
            detail="Only accepted consultations can be marked as completed.",
        )

    now = datetime.utcnow().isoformat()
    request_ref.set(
        {
            "status": "completed",
            "updated_at": now,
        },
        merge=True,
    )
    patient_request_ref.set(
        {
            "status": "completed",
            "updated_at": now,
        },
        merge=True,
    )

    return ConsultationStatusUpdateResponse(
        id=consultation_request_id,
        status="completed",
        updated_at=now,
    )


@app.get(
    "/api/patient/consultations/{consultation_request_id}/messages",
    response_model=ConsultationMessageListResponse,
)
async def list_patient_consultation_messages(
    consultation_request_id: str,
    decoded_token: dict = Depends(verify_firebase_token),
):
    _request_ref, request_data = require_patient_consultation_access(
        decoded_token["uid"], consultation_request_id
    )
    require_active_consultation_chat(request_data)

    return ConsultationMessageListResponse(
        consultation_request_id=consultation_request_id,
        status=str(request_data.get("status", "accepted")),
        call_room_id=(
            str(request_data.get("call_room_id"))
            if request_data.get("call_room_id")
            else None
        ),
        call_room_url=(
            str(request_data.get("call_room_url"))
            if request_data.get("call_room_url")
            else None
        ),
        messages=load_consultation_messages(consultation_request_id),
    )


@app.post(
    "/api/patient/consultations/{consultation_request_id}/messages",
    response_model=ConsultationMessage,
    status_code=201,
)
async def create_patient_consultation_message(
    consultation_request_id: str,
    payload: ConsultationMessageCreateRequest,
    decoded_token: dict = Depends(verify_firebase_token),
):
    request_ref, request_data = require_patient_consultation_access(
        decoded_token["uid"], consultation_request_id
    )
    require_active_consultation_chat(request_data)

    now = datetime.utcnow().isoformat()
    message = ConsultationMessage(
        id=uuid4().hex,
        sender_role="patient",
        sender_id=decoded_token["uid"],
        sender_name=str(
            request_data.get("patient_name")
            or decoded_token.get("name")
            or "Patient"
        ),
        content=payload.content.strip(),
        created_at=now,
    )
    request_ref.collection("messages").document(message.id).set(message.model_dump())
    request_ref.set({"updated_at": now}, merge=True)

    patient_request_ref = (
        db.collection("users")
        .document(decoded_token["uid"])
        .collection("consultation_requests")
        .document(consultation_request_id)
    )
    patient_request_ref.set({"updated_at": now}, merge=True)

    return message


@app.get(
    "/api/doctor/consultations/{consultation_request_id}/messages",
    response_model=ConsultationMessageListResponse,
)
async def list_doctor_consultation_messages(
    consultation_request_id: str,
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    _request_ref, request_data = require_doctor_consultation_access(
        doctor_registration_number, consultation_request_id
    )
    require_active_consultation_chat(request_data)

    return ConsultationMessageListResponse(
        consultation_request_id=consultation_request_id,
        status=str(request_data.get("status", "accepted")),
        call_room_id=(
            str(request_data.get("call_room_id"))
            if request_data.get("call_room_id")
            else None
        ),
        call_room_url=(
            str(request_data.get("call_room_url"))
            if request_data.get("call_room_url")
            else None
        ),
        messages=load_consultation_messages(consultation_request_id),
    )


@app.post(
    "/api/doctor/consultations/{consultation_request_id}/messages",
    response_model=ConsultationMessage,
    status_code=201,
)
async def create_doctor_consultation_message(
    consultation_request_id: str,
    payload: ConsultationMessageCreateRequest,
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    request_ref, request_data = require_doctor_consultation_access(
        doctor_registration_number, consultation_request_id
    )
    require_active_consultation_chat(request_data)

    doctor_doc = (
        db.collection("doctor_accounts")
        .document(doctor_registration_number)
        .get()
    )
    doctor_data = doctor_doc.to_dict() or {}
    now = datetime.utcnow().isoformat()
    message = ConsultationMessage(
        id=uuid4().hex,
        sender_role="doctor",
        sender_id=doctor_registration_number,
        sender_name=str(doctor_data.get("name", "Doctor")),
        content=payload.content.strip(),
        created_at=now,
    )
    request_ref.collection("messages").document(message.id).set(message.model_dump())
    request_ref.set({"updated_at": now}, merge=True)

    patient_uid = str(request_data.get("patient_uid", ""))
    if patient_uid:
        patient_request_ref = (
            db.collection("users")
            .document(patient_uid)
            .collection("consultation_requests")
            .document(consultation_request_id)
        )
        patient_request_ref.set({"updated_at": now}, merge=True)

    return message


@app.post(
    "/api/doctor/consultations/{consultation_request_id}/prescription",
)
async def create_doctor_consultation_prescription(
    consultation_request_id: str,
    payload: ConsultationPrescriptionRequest,
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    request_ref, request_data = require_doctor_consultation_access(
        doctor_registration_number, consultation_request_id
    )
    if str(request_data.get("status", "")).lower() not in {"accepted", "completed"}:
        raise HTTPException(
            status_code=400,
            detail="Prescription can only be issued for accepted or completed consultations.",
        )

    doctor_doc = (
        db.collection("doctor_accounts")
        .document(doctor_registration_number)
        .get()
    )
    doctor_data = doctor_doc.to_dict() or {}
    issued_at = datetime.utcnow().isoformat()
    pdf_bytes, signature_digest = build_prescription_pdf(
        doctor_name=str(doctor_data.get("name", "Doctor")),
        doctor_registration_number=doctor_registration_number,
        patient_name=str(request_data.get("patient_name", "Patient")),
        diagnosis=payload.diagnosis.strip(),
        medications=payload.medications.strip(),
        instructions=payload.instructions.strip(),
        signature_name=payload.signature_name.strip(),
        issued_at=issued_at,
    )
    pdf_b64 = base64.b64encode(pdf_bytes).decode("utf-8")
    file_name = f"prescription-{consultation_request_id}.pdf"
    prescription_data = {
        "prescription_available": True,
        "prescription_created_at": issued_at,
        "prescription_file_name": file_name,
        "prescription_pdf_base64": pdf_b64,
        "prescription_signature_name": payload.signature_name.strip(),
        "prescription_signature_hash": signature_digest,
    }
    request_ref.set(
        {
            **prescription_data,
            "updated_at": issued_at,
        },
        merge=True,
    )

    patient_uid = str(request_data.get("patient_uid", ""))
    if patient_uid:
        patient_request_ref = (
            db.collection("users")
            .document(patient_uid)
            .collection("consultation_requests")
            .document(consultation_request_id)
        )
        patient_request_ref.set(
            {
                **prescription_data,
                "updated_at": issued_at,
            },
            merge=True,
        )

    return {
        "file_name": file_name,
        "created_at": issued_at,
        "signature_hash": signature_digest,
    }


@app.get("/api/doctor/consultations/{consultation_request_id}/prescription")
async def download_doctor_consultation_prescription(
    consultation_request_id: str,
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    _request_ref, request_data = require_doctor_consultation_access(
        doctor_registration_number, consultation_request_id
    )
    pdf_b64 = request_data.get("prescription_pdf_base64")
    if not pdf_b64:
        raise HTTPException(status_code=404, detail="Prescription PDF not found.")

    pdf_bytes = base64.b64decode(str(pdf_b64).encode("utf-8"))
    file_name = str(
        request_data.get(
            "prescription_file_name", f"prescription-{consultation_request_id}.pdf"
        )
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{file_name}"',
        },
    )


@app.get("/api/patient/consultations/{consultation_request_id}/prescription")
async def download_patient_consultation_prescription(
    consultation_request_id: str,
    decoded_token: dict = Depends(verify_firebase_token),
):
    _request_ref, request_data = require_patient_consultation_access(
        decoded_token["uid"], consultation_request_id
    )
    pdf_b64 = request_data.get("prescription_pdf_base64")
    if not pdf_b64:
        raise HTTPException(status_code=404, detail="Prescription PDF not found.")

    pdf_bytes = base64.b64decode(str(pdf_b64).encode("utf-8"))
    file_name = str(
        request_data.get(
            "prescription_file_name", f"prescription-{consultation_request_id}.pdf"
        )
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{file_name}"',
        },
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
        specialty=doctor_profile.get("specialty"),
        bio=doctor_profile.get("bio"),
        location=doctor_profile.get("location"),
        availability_note=doctor_profile.get("availability_note"),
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
        specialty=doctor_data.get("specialty"),
        bio=doctor_data.get("bio"),
        location=doctor_data.get("location"),
        availability_note=doctor_data.get("availability_note"),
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


@app.post(
    "/api/worker/assisted-access/otp/request",
    response_model=AssistedAccessOtpRequestResponse,
    status_code=201,
)
async def request_worker_assisted_access_otp(
    payload: AssistedAccessOtpRequestPayload,
    worker_account_id: str = Depends(verify_worker_access),
):
    worker_doc = db.collection("worker_accounts").document(worker_account_id).get()
    worker_data = worker_doc.to_dict() or {}
    patient_uid, patient_data = get_patient_profile_by_identifier(
        payload.patient_identifier
    )
    patient_email = str(patient_data.get("email", "")).strip()
    if not patient_email:
        raise HTTPException(
            status_code=400,
            detail="Patient does not have an email address available for OTP delivery.",
        )

    otp = generate_numeric_otp()
    otp_request_ref = db.collection("assisted_access_otp_requests").document()
    expires_at = datetime.utcnow() + timedelta(minutes=10)
    otp_request_ref.set(
        {
            "id": otp_request_ref.id,
            "worker_account_id": worker_account_id,
            "worker_name": str(worker_data.get("worker_name", "Health Worker")),
            "patient_uid": patient_uid,
            "patient_email": patient_email,
            "otp_hash": hash_otp_value(otp),
            "created_at": datetime.utcnow().isoformat(),
            "expires_at": expires_at.isoformat(),
            "consumed": False,
        }
    )
    return AssistedAccessOtpRequestResponse(
        otp_request_id=otp_request_ref.id,
        patient_email=patient_email,
        expires_at=expires_at.isoformat(),
        otp=otp,
    )


@app.post(
    "/api/worker/assisted-access/sessions/start",
    response_model=AssistedAccessSessionSummary,
    status_code=201,
)
async def start_assisted_access_session(
    payload: AssistedAccessStartRequest,
    worker_account_id: str = Depends(verify_worker_access),
):
    worker_doc = db.collection("worker_accounts").document(worker_account_id).get()
    worker_data = worker_doc.to_dict() or {}
    patient_uid, patient_data = get_patient_profile_by_identifier(
        payload.patient_identifier
    )
    existing_sessions = (
        db.collection("assisted_access_sessions")
        .where("patient_uid", "==", patient_uid)
        .where("worker_account_id", "==", worker_account_id)
        .where("status", "==", "active")
        .stream()
    )
    for existing_session in existing_sessions:
        existing_data = ensure_assisted_session_status(
            db.collection("assisted_access_sessions").document(existing_session.id),
            existing_session.to_dict() or {},
        )
        if str(existing_data.get("status", "")) == "active":
            raise HTTPException(
                status_code=400,
                detail="An active assisted-access session already exists for this patient. Extend or revoke that session before starting a new one.",
            )
    verify_assisted_access_otp(
        otp_request_id=payload.otp_request_id,
        worker_account_id=worker_account_id,
        patient_uid=patient_uid,
        otp=payload.otp,
    )
    now = datetime.utcnow()
    expires_at = now + timedelta(minutes=ASSISTED_ACCESS_SESSION_MINUTES)
    session_ref = db.collection("assisted_access_sessions").document()
    session_data = {
        "id": session_ref.id,
        "patient_uid": patient_uid,
        "patient_name": str(patient_data.get("name", "Patient")),
        "patient_email": str(patient_data.get("email", "")),
        "patient_age": patient_data.get("age"),
        "patient_photo_url": patient_data.get("photo_url"),
        "institution_id": str(worker_data.get("institution_id", "")),
        "institution_registration_id": str(
            worker_data.get("institution_registration_id", "")
        ),
        "worker_account_id": worker_account_id,
        "worker_name": str(worker_data.get("worker_name", "Health Worker")),
        "status": "active",
        "consent_mode": payload.consent_mode,
        "consent_language": payload.consent_language.strip(),
        "consent_statement": payload.consent_statement.strip(),
        "created_at": now.isoformat(),
        "expires_at": expires_at.isoformat(),
        "last_activity_at": now.isoformat(),
        "extension_count": 0,
    }
    session_ref.set(session_data)
    log_assisted_access_event(
        session_id=session_ref.id,
        patient_uid=patient_uid,
        worker_account_id=worker_account_id,
        actor_role="worker",
        actor_id=worker_account_id,
        action="session_started",
        details={
            "consent_mode": payload.consent_mode,
            "consent_language": payload.consent_language.strip(),
        },
    )
    return build_assisted_session_summary(session_data)


@app.get(
    "/api/worker/assisted-access/sessions",
    response_model=AssistedAccessSessionListResponse,
)
async def list_worker_assisted_access_sessions(
    worker_account_id: str = Depends(verify_worker_access),
):
    session_docs = (
        db.collection("assisted_access_sessions")
        .where("worker_account_id", "==", worker_account_id)
        .stream()
    )
    sessions: list[AssistedAccessSessionSummary] = []
    for session_doc in session_docs:
        session_data = session_doc.to_dict()
        if not session_data:
            continue
        session_data = ensure_assisted_session_status(
            db.collection("assisted_access_sessions").document(session_doc.id),
            session_data,
        )
        sessions.append(build_assisted_session_summary(session_data))
    sessions.sort(key=lambda item: item.created_at, reverse=True)
    return AssistedAccessSessionListResponse(sessions=sessions)


@app.get(
    "/api/worker/assisted-access/sessions/{session_id}",
    response_model=AssistedAccessSessionDetail,
)
async def get_worker_assisted_access_session_detail(
    session_id: str,
    worker_account_id: str = Depends(verify_worker_access),
):
    session_ref, session_data = require_worker_assisted_session_access(
        worker_account_id, session_id
    )
    audit_docs = (
        session_ref.collection("audit")
        .order_by("timestamp", direction=firestore.Query.DESCENDING)
        .limit(12)
        .stream()
    )
    audit_items: list[AssistedAccessAuditItem] = []
    for audit_doc in audit_docs:
        audit_data = audit_doc.to_dict()
        if audit_data:
            audit_items.append(AssistedAccessAuditItem(**audit_data))

    summary = build_assisted_session_summary(session_data)
    return AssistedAccessSessionDetail(
        **summary.model_dump(),
        patient_age=session_data.get("patient_age"),
        patient_photo_url=(
            session_data.get("patient_photo_url")
            if isinstance(session_data.get("patient_photo_url"), str)
            else None
        ),
        latest_consultations=list_patient_consultation_summaries(
            str(session_data.get("patient_uid", ""))
        )[:6],
        recent_audit=audit_items,
    )


@app.post(
    "/api/worker/assisted-access/sessions/{session_id}/extend",
    response_model=AssistedAccessSessionSummary,
)
async def extend_worker_assisted_access_session(
    session_id: str,
    payload: AssistedAccessExtendRequest,
    worker_account_id: str = Depends(verify_worker_access),
):
    session_ref, session_data = require_worker_assisted_session_access(
        worker_account_id, session_id
    )
    verify_assisted_access_otp(
        otp_request_id=payload.otp_request_id,
        worker_account_id=worker_account_id,
        patient_uid=str(session_data.get("patient_uid", "")),
        otp=payload.otp,
    )
    now = datetime.utcnow()
    expires_at = now + timedelta(minutes=ASSISTED_ACCESS_SESSION_MINUTES)
    updated_session = {
        "consent_mode": payload.consent_mode,
        "consent_language": payload.consent_language.strip(),
        "consent_statement": payload.consent_statement.strip(),
        "expires_at": expires_at.isoformat(),
        "last_activity_at": now.isoformat(),
        "extension_count": int(session_data.get("extension_count", 0)) + 1,
    }
    session_ref.set(updated_session, merge=True)
    next_session = {**session_data, **updated_session}
    log_assisted_access_event(
        session_id=session_id,
        patient_uid=str(session_data.get("patient_uid", "")),
        worker_account_id=worker_account_id,
        actor_role="worker",
        actor_id=worker_account_id,
        action="session_extended",
        details={
            "consent_mode": payload.consent_mode,
            "consent_language": payload.consent_language.strip(),
        },
    )
    return build_assisted_session_summary(next_session)


@app.post(
    "/api/worker/assisted-access/sessions/{session_id}/revoke",
    response_model=AssistedAccessSessionSummary,
)
async def revoke_worker_assisted_access_session(
    session_id: str,
    payload: AssistedAccessRevokeRequest,
    worker_account_id: str = Depends(verify_worker_access),
):
    session_ref, session_data = require_worker_assisted_session_access(
        worker_account_id, session_id
    )
    now = datetime.utcnow().isoformat()
    updated_session = {
        "status": "revoked",
        "revoked_at": now,
        "revoked_by": worker_account_id,
        "revocation_reason": payload.reason.strip(),
        "last_activity_at": now,
    }
    session_ref.set(updated_session, merge=True)
    log_assisted_access_event(
        session_id=session_id,
        patient_uid=str(session_data.get("patient_uid", "")),
        worker_account_id=worker_account_id,
        actor_role="worker",
        actor_id=worker_account_id,
        action="session_revoked",
        details={"reason": payload.reason.strip()},
    )
    return build_assisted_session_summary({**session_data, **updated_session})


@app.get(
    "/api/patient/assisted-access/sessions",
    response_model=AssistedAccessSessionListResponse,
)
async def list_patient_assisted_access_sessions(
    decoded_token: dict = Depends(verify_firebase_token),
):
    session_docs = (
        db.collection("assisted_access_sessions")
        .where("patient_uid", "==", decoded_token["uid"])
        .stream()
    )
    sessions: list[AssistedAccessSessionSummary] = []
    for session_doc in session_docs:
        session_data = session_doc.to_dict()
        if not session_data:
            continue
        session_data = ensure_assisted_session_status(
            db.collection("assisted_access_sessions").document(session_doc.id),
            session_data,
        )
        sessions.append(build_assisted_session_summary(session_data))
    sessions.sort(key=lambda item: item.created_at, reverse=True)
    return AssistedAccessSessionListResponse(sessions=sessions)


@app.post(
    "/api/patient/assisted-access/sessions/{session_id}/revoke",
    response_model=AssistedAccessSessionSummary,
)
async def revoke_patient_assisted_access_session(
    session_id: str,
    payload: AssistedAccessRevokeRequest,
    decoded_token: dict = Depends(verify_firebase_token),
):
    session_ref, session_data = get_assisted_access_session_or_404(session_id)
    if str(session_data.get("patient_uid", "")) != decoded_token["uid"]:
        raise HTTPException(status_code=403, detail="Assisted access denied.")
    if str(session_data.get("status", "")) != "active":
        raise HTTPException(status_code=400, detail="Session is not active.")
    now = datetime.utcnow().isoformat()
    updated_session = {
        "status": "revoked",
        "revoked_at": now,
        "revoked_by": decoded_token["uid"],
        "revocation_reason": payload.reason.strip(),
        "last_activity_at": now,
    }
    session_ref.set(updated_session, merge=True)
    log_assisted_access_event(
        session_id=session_id,
        patient_uid=decoded_token["uid"],
        worker_account_id=str(session_data.get("worker_account_id", "")),
        actor_role="patient",
        actor_id=decoded_token["uid"],
        action="session_revoked_by_patient",
        details={"reason": payload.reason.strip()},
    )
    return build_assisted_session_summary({**session_data, **updated_session})


@app.post(
    "/api/worker/assisted-access/sessions/{session_id}/symptoms",
    response_model=SymptomIntakeResponse,
    status_code=201,
)
async def create_worker_assisted_symptom_intake(
    session_id: str,
    payload: AssistedWorkerSymptomRequest,
    worker_account_id: str = Depends(verify_worker_access),
):
    session_ref, session_data = require_worker_assisted_session_access(
        worker_account_id, session_id
    )
    consent = build_assisted_consent(payload.input_mode)
    response = build_chat_symptom_entry(
        uid=str(session_data.get("patient_uid", "")),
        language=payload.language,
        raw_message=payload.raw_transcript,
        consent=consent,
    )
    now = datetime.utcnow().isoformat()
    session_ref.set({"last_activity_at": now}, merge=True)
    log_assisted_access_event(
        session_id=session_id,
        patient_uid=str(session_data.get("patient_uid", "")),
        worker_account_id=worker_account_id,
        actor_role="worker",
        actor_id=worker_account_id,
        action="symptom_logged",
        details={
            "input_mode": payload.input_mode,
            "language": payload.language,
            "symptom_entry_id": response.id,
        },
    )
    return response


@app.post(
    "/api/worker/assisted-access/sessions/{session_id}/chat",
    response_model=PatientChatResponse,
    status_code=201,
)
async def create_worker_assisted_chat(
    session_id: str,
    payload: AssistedWorkerChatRequest,
    worker_account_id: str = Depends(verify_worker_access),
):
    session_ref, session_data = require_worker_assisted_session_access(
        worker_account_id, session_id
    )
    patient_uid = str(session_data.get("patient_uid", ""))
    patient_name = str(session_data.get("patient_name", "Patient"))
    now = datetime.utcnow().isoformat()
    chat_session_id = payload.session_id or f"assisted-{session_id}"
    patient_chat_ref = (
        db.collection("users")
        .document(patient_uid)
        .collection("chat_sessions")
        .document(chat_session_id)
    )
    existing_chat_doc = patient_chat_ref.get()
    existing_chat = existing_chat_doc.to_dict() if existing_chat_doc.exists else {}
    created_at = existing_chat.get("created_at", now)
    recent_messages = load_recent_chat_messages(patient_uid, chat_session_id)
    consent = build_assisted_consent("text")
    reply_text, in_medical_scope, _reply_source = generate_patient_chat_reply(
        patient_name=patient_name,
        language=payload.language,
        user_message=payload.message.strip(),
        recent_messages=recent_messages,
    )
    user_message = {
        "id": uuid4().hex,
        "role": "user",
        "content": payload.message.strip(),
        "created_at": now,
        "in_medical_scope": in_medical_scope,
    }
    assistant_message = {
        "id": uuid4().hex,
        "role": "assistant",
        "content": reply_text,
        "created_at": now,
        "in_medical_scope": in_medical_scope,
    }
    messages_collection = patient_chat_ref.collection("messages")
    messages_collection.document(user_message["id"]).set(user_message)
    messages_collection.document(assistant_message["id"]).set(assistant_message)
    patient_chat_ref.set(
        {
            "session_id": chat_session_id,
            "language": payload.language,
            "created_at": created_at,
            "updated_at": now,
            "last_message_preview": clip_text(payload.message, limit=160),
            "message_count": int(existing_chat.get("message_count", 0)) + 2,
            "sharing": True,
            "transcription": True,
        },
        merge=True,
    )
    extracted_symptom_entry = None
    if in_medical_scope and should_create_symptom_event(payload.message):
        extracted_symptom_entry = build_chat_symptom_entry(
            uid=patient_uid,
            language=payload.language,
            raw_message=payload.message,
            consent=consent,
        )
    session_ref.set({"last_activity_at": now}, merge=True)
    log_assisted_access_event(
        session_id=session_id,
        patient_uid=patient_uid,
        worker_account_id=worker_account_id,
        actor_role="worker",
        actor_id=worker_account_id,
        action="chat_used",
        details={"chat_session_id": chat_session_id, "language": payload.language},
    )
    return PatientChatResponse(
        session_id=chat_session_id,
        session_created_at=created_at,
        session_updated_at=now,
        reply=PatientChatMessage(**assistant_message),
        extracted_symptom_entry=extracted_symptom_entry,
    )


@app.get(
    "/api/worker/assisted-access/sessions/{session_id}/consultations",
    response_model=PatientConsultationListResponse,
)
async def list_worker_assisted_consultations(
    session_id: str,
    worker_account_id: str = Depends(verify_worker_access),
):
    _session_ref, session_data = require_worker_assisted_session_access(
        worker_account_id, session_id
    )
    consultations = list_patient_consultation_summaries(
        str(session_data.get("patient_uid", ""))
    )
    return PatientConsultationListResponse(
        consultations=[ConsultationSummary(**consultation) for consultation in consultations]
    )


@app.post(
    "/api/worker/assisted-access/sessions/{session_id}/consultations",
    response_model=ConsultationSelectionResponse,
    status_code=201,
)
async def create_worker_assisted_consultation(
    session_id: str,
    payload: AssistedDoctorSelectionRequest,
    worker_account_id: str = Depends(verify_worker_access),
):
    session_ref, session_data = require_worker_assisted_session_access(
        worker_account_id, session_id
    )
    normalized_registration_number = normalize_registration_number(
        payload.doctor_registration_number
    )
    doctor_ref = db.collection("doctor_accounts").document(normalized_registration_number)
    doctor_doc = doctor_ref.get()
    if not doctor_doc.exists:
        raise HTTPException(status_code=404, detail="Doctor not found.")
    doctor_data = doctor_doc.to_dict() or {}
    patient_uid = str(session_data.get("patient_uid", ""))
    patient_doc = db.collection("users").document(patient_uid).get()
    patient_data = patient_doc.to_dict() if patient_doc.exists else {}
    now = datetime.utcnow().isoformat()
    selection_ref = db.collection("consultation_requests").document()
    patient_selection_ref = (
        db.collection("users")
        .document(patient_uid)
        .collection("consultation_requests")
        .document(selection_ref.id)
    )
    selection_record = {
        "id": selection_ref.id,
        "patient_uid": patient_uid,
        "patient_name": str(patient_data.get("name") or session_data.get("patient_name") or "Patient"),
        "patient_email": str(patient_data.get("email") or session_data.get("patient_email") or ""),
        "patient_age": patient_data.get("age", session_data.get("patient_age")),
        "doctor_registration_number": normalized_registration_number,
        "doctor_name": doctor_data.get("name", "Doctor"),
        "status": "pending",
        "created_at": now,
        "updated_at": now,
        "chat_enabled": False,
        "call_room_id": None,
        "call_room_url": None,
        "prescription_available": False,
        "prescription_created_at": None,
    }
    selection_ref.set(selection_record)
    patient_selection_ref.set(selection_record)
    session_ref.set({"last_activity_at": now}, merge=True)
    log_assisted_access_event(
        session_id=session_id,
        patient_uid=patient_uid,
        worker_account_id=worker_account_id,
        actor_role="worker",
        actor_id=worker_account_id,
        action="consultation_requested",
        details={"doctor_registration_number": normalized_registration_number},
    )
    return ConsultationSelectionResponse(**selection_record)


@app.get(
    "/api/worker/assisted-access/sessions/{session_id}/consultations/{consultation_request_id}/prescription",
)
async def download_worker_assisted_prescription(
    session_id: str,
    consultation_request_id: str,
    worker_account_id: str = Depends(verify_worker_access),
):
    _session_ref, session_data = require_worker_assisted_session_access(
        worker_account_id, session_id
    )
    request_ref, request_data = get_consultation_request_or_404(consultation_request_id)
    del request_ref
    if str(request_data.get("patient_uid", "")) != str(session_data.get("patient_uid", "")):
        raise HTTPException(status_code=403, detail="Prescription access denied.")
    pdf_b64 = request_data.get("prescription_pdf_base64")
    if not pdf_b64:
        raise HTTPException(status_code=404, detail="Prescription PDF not found.")
    pdf_bytes = base64.b64decode(str(pdf_b64).encode("utf-8"))
    file_name = str(
        request_data.get(
            "prescription_file_name", f"prescription-{consultation_request_id}.pdf"
        )
    )
    log_assisted_access_event(
        session_id=session_id,
        patient_uid=str(session_data.get("patient_uid", "")),
        worker_account_id=worker_account_id,
        actor_role="worker",
        actor_id=worker_account_id,
        action="prescription_viewed",
        details={"consultation_request_id": consultation_request_id},
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{file_name}"'},
    )


@app.get(
    "/api/worker/assisted-access/sessions/{session_id}/crowdfunding",
    response_model=CrowdfundingResourceListResponse,
)
async def list_worker_assisted_crowdfunding_resources(
    session_id: str,
    worker_account_id: str = Depends(verify_worker_access),
):
    _session_ref, session_data = require_worker_assisted_session_access(
        worker_account_id, session_id
    )
    log_assisted_access_event(
        session_id=session_id,
        patient_uid=str(session_data.get("patient_uid", "")),
        worker_account_id=worker_account_id,
        actor_role="worker",
        actor_id=worker_account_id,
        action="crowdfunding_viewed",
        details={},
    )
    return CrowdfundingResourceListResponse(
        resources=[
            CrowdfundingResource(
                id="carevista-relief",
                title="CareVista Relief Fund",
                description="Platform-managed financial assistance channel for urgent care and medicines.",
                url="https://carevista.example/relief-fund",
            ),
            CrowdfundingResource(
                id="community-health",
                title="Community Health Campaign",
                description="Share a verified care need with local supporters and NGOs.",
                url="https://carevista.example/community-health",
            ),
        ]
    )


@app.post("/api/dev/seed-seva", response_model=DevSeedResponse)
async def seed_seva_test_accounts():
    institution_id = normalize_registration_number("SEVA-CARE")
    institution_password = "SevaPass123!"
    worker_id = normalize_registration_number("SEVA-WORKER")
    worker_password = "SevaWorker123!"
    now = datetime.utcnow().isoformat()

    institution_salt, institution_hash = hash_password(institution_password)
    institution_data = {
        "id": institution_id,
        "organization_name": "Seva Community PHC",
        "registration_id": institution_id,
        "location": "Seva Block, Rural District",
        "role": "institution",
        "verification_status": "verified",
        "created_at": now,
        "password_hash": institution_hash,
        "password_salt": institution_salt,
    }
    db.collection("institutions").document(institution_id).set(institution_data, merge=True)

    worker_document_id = f"{institution_id}:{worker_id}"
    worker_salt, worker_hash = hash_password(worker_password)
    worker_data = {
        "id": worker_document_id,
        "worker_name": "Seva Outreach Worker",
        "worker_id": worker_id,
        "institution_id": institution_id,
        "institution_registration_id": institution_id,
        "role": "health_worker",
        "created_at": now,
        "password_hash": worker_hash,
        "password_salt": worker_salt,
    }
    db.collection("worker_accounts").document(worker_document_id).set(worker_data, merge=True)

    return DevSeedResponse(
        institution_registration_id=institution_id,
        institution_password=institution_password,
        worker_id=worker_id,
        worker_password=worker_password,
    )


# ──────────────────────────────────────────────
# CareVista Cares — Crowdfunding Models
# ──────────────────────────────────────────────

CAMPAIGN_CATEGORIES = {"emergency", "surgery", "chronic_care", "maternal", "pediatric"}
CAMPAIGN_STATUSES = {"pending_verification", "active", "rejected", "funded", "expired"}
CAMPAIGN_DEADLINE_MIN_DAYS = 7
CAMPAIGN_DEADLINE_MAX_DAYS = 180


class CampaignCreateRequest(BaseModel):
    patient_name: str = Field(min_length=2, max_length=120)
    patient_age: int | None = Field(default=None, ge=0, le=120)
    patient_location: str = Field(min_length=2, max_length=160)
    condition: str = Field(min_length=2, max_length=200)
    category: str = Field(pattern="^(emergency|surgery|chronic_care|maternal|pediatric)$")
    story: str = Field(min_length=20, max_length=5000)
    goal_amount: int = Field(ge=100, description="Goal in paise")
    deadline_days: int = Field(ge=CAMPAIGN_DEADLINE_MIN_DAYS, le=CAMPAIGN_DEADLINE_MAX_DAYS)
    image_url: str | None = None
    documents: list[str] = Field(default_factory=list)


class DoctorCampaignCreateRequest(CampaignCreateRequest):
    patient_uid: str | None = Field(default=None, max_length=160)
    doctor_note: str | None = Field(default=None, max_length=2000)


class WorkerCampaignCreateRequest(CampaignCreateRequest):
    patient_identifier: str | None = Field(default=None, max_length=160)


class CampaignListItem(BaseModel):
    id: str
    patient_name: str
    patient_age: int | None
    patient_location: str
    condition: str
    category: str
    story: str
    doctor_note: str | None
    goal_amount: int
    raised_amount: int
    donor_count: int
    status: str
    verified_at: str | None
    deadline: str
    created_at: str
    image_url: str | None


class CampaignListResponse(BaseModel):
    campaigns: list[CampaignListItem]
    total: int


class CampaignDonationItem(BaseModel):
    id: str
    campaign_id: str
    donor_name: str
    amount: int
    message: str | None
    is_demo: bool
    created_at: str


class CampaignUpdateEntry(BaseModel):
    id: str
    campaign_id: str
    title: str
    content: str
    created_at: str


class CampaignDetailResponse(BaseModel):
    id: str
    creator_role: str
    creator_id: str
    patient_name: str
    patient_age: int | None
    patient_location: str
    condition: str
    category: str
    story: str
    doctor_note: str | None
    goal_amount: int
    raised_amount: int
    donor_count: int
    status: str
    rejection_reason: str | None
    verified_at: str | None
    deadline: str
    created_at: str
    updated_at: str
    image_url: str | None
    documents: list[str]
    donations: list[CampaignDonationItem]
    updates: list[CampaignUpdateEntry]


class CampaignStatsResponse(BaseModel):
    total_raised: int
    active_campaigns: int
    patients_helped: int


class DonationCreateRequest(BaseModel):
    amount: int = Field(ge=100, description="Amount in paise")
    donor_name: str | None = Field(default=None, max_length=120)
    message: str | None = Field(default=None, max_length=500)


class DonationCreateResponse(BaseModel):
    id: str
    campaign_id: str
    donor_name: str
    amount: int
    message: str | None
    is_demo: bool
    created_at: str
    new_raised_amount: int
    new_donor_count: int


class CampaignStatusUpdateRequest(BaseModel):
    status: str = Field(pattern="^(active|rejected)$")
    rejection_reason: str | None = Field(default=None, max_length=500)


class CampaignStatusUpdateResponse(BaseModel):
    id: str
    status: str
    updated_at: str


class CampaignCreateResponse(BaseModel):
    id: str
    status: str
    created_at: str


class CampaignUpdateCreateRequest(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    content: str = Field(min_length=5, max_length=2000)


# ──────────────────────────────────────────────
# CareVista Cares — Helpers
# ──────────────────────────────────────────────

def build_campaign_record(
    *,
    creator_role: str,
    creator_id: str,
    payload: CampaignCreateRequest,
    doctor_note: str | None = None,
) -> dict[str, object]:
    now = datetime.utcnow()
    deadline = now + timedelta(days=payload.deadline_days)
    campaign_id = uuid4().hex[:16]
    return {
        "id": campaign_id,
        "creator_role": creator_role,
        "creator_id": creator_id,
        "patient_name": payload.patient_name.strip(),
        "patient_age": payload.patient_age,
        "patient_location": payload.patient_location.strip(),
        "condition": payload.condition.strip(),
        "category": payload.category,
        "story": payload.story.strip(),
        "doctor_note": doctor_note.strip() if doctor_note else None,
        "goal_amount": payload.goal_amount,
        "raised_amount": 0,
        "donor_count": 0,
        "status": "pending_verification",
        "rejection_reason": None,
        "verified_at": None,
        "deadline": deadline.isoformat(),
        "created_at": now.isoformat(),
        "updated_at": now.isoformat(),
        "image_url": payload.image_url,
        "documents": payload.documents,
    }


def campaign_to_list_item(data: dict[str, object]) -> CampaignListItem:
    return CampaignListItem(
        id=str(data.get("id", "")),
        patient_name=str(data.get("patient_name", "Patient")),
        patient_age=data.get("patient_age"),
        patient_location=str(data.get("patient_location", "")),
        condition=str(data.get("condition", "")),
        category=str(data.get("category", "emergency")),
        story=str(data.get("story", "")),
        doctor_note=data.get("doctor_note") if isinstance(data.get("doctor_note"), str) else None,
        goal_amount=int(data.get("goal_amount", 0)),
        raised_amount=int(data.get("raised_amount", 0)),
        donor_count=int(data.get("donor_count", 0)),
        status=str(data.get("status", "active")),
        verified_at=str(data.get("verified_at")) if data.get("verified_at") else None,
        deadline=str(data.get("deadline", "")),
        created_at=str(data.get("created_at", "")),
        image_url=data.get("image_url") if isinstance(data.get("image_url"), str) else None,
    )


# ──────────────────────────────────────────────
# CareVista Cares — Routes
# ──────────────────────────────────────────────

@app.get("/api/campaigns", response_model=CampaignListResponse)
async def list_campaigns(
    category: str | None = None,
    location: str | None = None,
    limit: int = 20,
):
    """List active, verified campaigns. Public endpoint — no auth required."""
    campaign_docs = (
        db.collection("campaigns")
        .order_by("created_at", direction=firestore.Query.DESCENDING)
        .limit(100)
        .stream()
    )

    campaigns: list[CampaignListItem] = []
    for doc in campaign_docs:
        data = doc.to_dict()
        if not data:
            continue
        if str(data.get("status", "")) != "active":
            continue
        if category and str(data.get("category", "")) != category:
            continue
        if location and location.lower() not in str(data.get("patient_location", "")).lower():
            continue

        # Auto-expire campaigns past deadline
        deadline_str = str(data.get("deadline", ""))
        if deadline_str and deadline_str <= datetime.utcnow().isoformat():
            doc.reference.set({"status": "expired", "updated_at": datetime.utcnow().isoformat()}, merge=True)
            continue

        # Auto-mark funded campaigns
        if int(data.get("raised_amount", 0)) >= int(data.get("goal_amount", 1)):
            doc.reference.set({"status": "funded", "updated_at": datetime.utcnow().isoformat()}, merge=True)
            data["status"] = "funded"

        campaigns.append(campaign_to_list_item(data))

    campaigns = campaigns[:limit]
    return CampaignListResponse(campaigns=campaigns, total=len(campaigns))


@app.get("/api/campaigns/stats", response_model=CampaignStatsResponse)
async def get_campaign_stats():
    """Aggregate campaign stats. Public endpoint."""
    campaign_docs = db.collection("campaigns").stream()
    total_raised = 0
    active_count = 0
    funded_count = 0

    for doc in campaign_docs:
        data = doc.to_dict()
        if not data:
            continue
        total_raised += int(data.get("raised_amount", 0))
        status = str(data.get("status", ""))
        if status == "active":
            active_count += 1
        if status == "funded":
            funded_count += 1

    return CampaignStatsResponse(
        total_raised=total_raised,
        active_campaigns=active_count,
        patients_helped=funded_count + active_count,
    )


@app.get("/api/campaigns/{campaign_id}", response_model=CampaignDetailResponse)
async def get_campaign_detail(campaign_id: str):
    """Get full campaign detail including donations and updates. Public endpoint."""
    campaign_ref = db.collection("campaigns").document(campaign_id)
    campaign_doc = campaign_ref.get()

    if not campaign_doc.exists:
        raise HTTPException(status_code=404, detail="Campaign not found.")

    data = campaign_doc.to_dict() or {}

    # Load donations
    donation_docs = (
        campaign_ref.collection("donations")
        .order_by("created_at", direction=firestore.Query.DESCENDING)
        .limit(50)
        .stream()
    )
    donations = []
    for don_doc in donation_docs:
        don_data = don_doc.to_dict()
        if don_data:
            donations.append(CampaignDonationItem(**don_data))

    # Load updates
    update_docs = (
        campaign_ref.collection("updates")
        .order_by("created_at", direction=firestore.Query.DESCENDING)
        .limit(20)
        .stream()
    )
    updates = []
    for upd_doc in update_docs:
        upd_data = upd_doc.to_dict()
        if upd_data:
            updates.append(CampaignUpdateEntry(**upd_data))

    return CampaignDetailResponse(
        id=str(data.get("id", campaign_id)),
        creator_role=str(data.get("creator_role", "patient")),
        creator_id=str(data.get("creator_id", "")),
        patient_name=str(data.get("patient_name", "Patient")),
        patient_age=data.get("patient_age"),
        patient_location=str(data.get("patient_location", "")),
        condition=str(data.get("condition", "")),
        category=str(data.get("category", "emergency")),
        story=str(data.get("story", "")),
        doctor_note=data.get("doctor_note") if isinstance(data.get("doctor_note"), str) else None,
        goal_amount=int(data.get("goal_amount", 0)),
        raised_amount=int(data.get("raised_amount", 0)),
        donor_count=int(data.get("donor_count", 0)),
        status=str(data.get("status", "pending_verification")),
        rejection_reason=data.get("rejection_reason") if isinstance(data.get("rejection_reason"), str) else None,
        verified_at=str(data.get("verified_at")) if data.get("verified_at") else None,
        deadline=str(data.get("deadline", "")),
        created_at=str(data.get("created_at", "")),
        updated_at=str(data.get("updated_at", "")),
        image_url=data.get("image_url") if isinstance(data.get("image_url"), str) else None,
        documents=data.get("documents") if isinstance(data.get("documents"), list) else [],
        donations=donations,
        updates=updates,
    )


@app.post("/api/campaigns", response_model=CampaignCreateResponse, status_code=201)
async def create_patient_campaign(
    payload: CampaignCreateRequest,
    decoded_token: dict = Depends(verify_firebase_token),
):
    """Patient creates a campaign for themselves."""
    uid = decoded_token["uid"]
    patient_name = decoded_token.get("name", payload.patient_name) or payload.patient_name
    payload.patient_name = patient_name

    record = build_campaign_record(
        creator_role="patient",
        creator_id=uid,
        payload=payload,
    )

    db.collection("campaigns").document(record["id"]).set(record)

    # Auto-approve for demo
    now = datetime.utcnow().isoformat()
    db.collection("campaigns").document(record["id"]).set(
        {"status": "active", "verified_at": now, "updated_at": now},
        merge=True,
    )

    return CampaignCreateResponse(
        id=record["id"],
        status="active",
        created_at=str(record["created_at"]),
    )


@app.post("/api/campaigns/doctor", response_model=CampaignCreateResponse, status_code=201)
async def create_doctor_campaign(
    payload: DoctorCampaignCreateRequest,
    doctor_registration_number: str = Depends(verify_doctor_access),
):
    """Doctor creates a campaign for a patient."""
    record = build_campaign_record(
        creator_role="doctor",
        creator_id=doctor_registration_number,
        payload=payload,
        doctor_note=payload.doctor_note,
    )

    db.collection("campaigns").document(record["id"]).set(record)

    # Auto-approve for demo
    now = datetime.utcnow().isoformat()
    db.collection("campaigns").document(record["id"]).set(
        {"status": "active", "verified_at": now, "updated_at": now},
        merge=True,
    )

    return CampaignCreateResponse(
        id=record["id"],
        status="active",
        created_at=str(record["created_at"]),
    )


@app.post("/api/campaigns/worker", response_model=CampaignCreateResponse, status_code=201)
async def create_worker_campaign(
    payload: WorkerCampaignCreateRequest,
    worker_account_id: str = Depends(verify_worker_access),
):
    """Health worker creates a campaign for a patient (assisted mode)."""
    record = build_campaign_record(
        creator_role="worker",
        creator_id=worker_account_id,
        payload=payload,
    )

    db.collection("campaigns").document(record["id"]).set(record)

    # Auto-approve for demo
    now = datetime.utcnow().isoformat()
    db.collection("campaigns").document(record["id"]).set(
        {"status": "active", "verified_at": now, "updated_at": now},
        merge=True,
    )

    return CampaignCreateResponse(
        id=record["id"],
        status="active",
        created_at=str(record["created_at"]),
    )


@app.post("/api/campaigns/{campaign_id}/donate", response_model=DonationCreateResponse, status_code=201)
async def donate_to_campaign(campaign_id: str, payload: DonationCreateRequest):
    """Submit a donation to a campaign. Public endpoint — no auth required."""
    campaign_ref = db.collection("campaigns").document(campaign_id)
    campaign_doc = campaign_ref.get()

    if not campaign_doc.exists:
        raise HTTPException(status_code=404, detail="Campaign not found.")

    data = campaign_doc.to_dict() or {}
    status = str(data.get("status", ""))

    if status != "active":
        raise HTTPException(status_code=400, detail="Donations are only accepted for active campaigns.")

    deadline_str = str(data.get("deadline", ""))
    if deadline_str and deadline_str <= datetime.utcnow().isoformat():
        raise HTTPException(status_code=400, detail="This campaign has expired.")

    now = datetime.utcnow().isoformat()
    donation_id = uuid4().hex[:16]
    donor_name = payload.donor_name.strip() if payload.donor_name and payload.donor_name.strip() else "Anonymous"

    donation_record = {
        "id": donation_id,
        "campaign_id": campaign_id,
        "donor_name": donor_name,
        "amount": payload.amount,
        "message": payload.message.strip() if payload.message else None,
        "is_demo": True,
        "created_at": now,
    }

    # Atomic update: create donation + increment campaign counters
    campaign_ref.collection("donations").document(donation_id).set(donation_record)

    new_raised = int(data.get("raised_amount", 0)) + payload.amount
    new_donor_count = int(data.get("donor_count", 0)) + 1
    update_fields = {
        "raised_amount": new_raised,
        "donor_count": new_donor_count,
        "updated_at": now,
    }

    # Auto-mark as funded if goal reached
    if new_raised >= int(data.get("goal_amount", 1)):
        update_fields["status"] = "funded"

    campaign_ref.set(update_fields, merge=True)

    return DonationCreateResponse(
        id=donation_id,
        campaign_id=campaign_id,
        donor_name=donor_name,
        amount=payload.amount,
        message=donation_record["message"],
        is_demo=True,
        created_at=now,
        new_raised_amount=new_raised,
        new_donor_count=new_donor_count,
    )


@app.put("/api/campaigns/{campaign_id}/status", response_model=CampaignStatusUpdateResponse)
async def update_campaign_status(campaign_id: str, payload: CampaignStatusUpdateRequest):
    """Admin approve/reject a campaign. No auth for now (demo)."""
    campaign_ref = db.collection("campaigns").document(campaign_id)
    campaign_doc = campaign_ref.get()

    if not campaign_doc.exists:
        raise HTTPException(status_code=404, detail="Campaign not found.")

    now = datetime.utcnow().isoformat()
    update_fields: dict[str, object] = {
        "status": payload.status,
        "updated_at": now,
    }

    if payload.status == "active":
        update_fields["verified_at"] = now
    elif payload.status == "rejected":
        update_fields["rejection_reason"] = payload.rejection_reason or "Campaign did not meet verification criteria."

    campaign_ref.set(update_fields, merge=True)

    return CampaignStatusUpdateResponse(
        id=campaign_id,
        status=payload.status,
        updated_at=now,
    )


@app.get("/api/campaigns/my/list", response_model=CampaignListResponse)
async def list_my_campaigns(
    decoded_token: dict = Depends(verify_firebase_token),
):
    """List campaigns created by the logged-in patient."""
    uid = decoded_token["uid"]
    campaign_docs = (
        db.collection("campaigns")
        .where("creator_id", "==", uid)
        .order_by("created_at", direction=firestore.Query.DESCENDING)
        .limit(20)
        .stream()
    )

    campaigns: list[CampaignListItem] = []
    for doc in campaign_docs:
        data = doc.to_dict()
        if data:
            campaigns.append(campaign_to_list_item(data))

    return CampaignListResponse(campaigns=campaigns, total=len(campaigns))


@app.post("/api/campaigns/{campaign_id}/updates", response_model=CampaignUpdateEntry, status_code=201)
async def add_campaign_update(campaign_id: str, payload: CampaignUpdateCreateRequest):
    """Add an update to a campaign timeline. No auth for demo."""
    campaign_ref = db.collection("campaigns").document(campaign_id)
    campaign_doc = campaign_ref.get()

    if not campaign_doc.exists:
        raise HTTPException(status_code=404, detail="Campaign not found.")

    now = datetime.utcnow().isoformat()
    update_id = uuid4().hex[:16]
    update_record = {
        "id": update_id,
        "campaign_id": campaign_id,
        "title": payload.title.strip(),
        "content": payload.content.strip(),
        "created_at": now,
    }

    campaign_ref.collection("updates").document(update_id).set(update_record)
    campaign_ref.set({"updated_at": now}, merge=True)

    return CampaignUpdateEntry(**update_record)


@app.post("/api/dev/seed-campaigns")
async def seed_demo_campaigns():
    """Seed demo campaigns with realistic Indian medical fundraising data."""
    now = datetime.utcnow()

    seed_campaigns = [
        {
            "id": "camp-001",
            "creator_role": "doctor",
            "creator_id": "dr-priya",
            "patient_name": "Lakshmi Devi",
            "patient_age": 62,
            "patient_location": "Jhansi, Uttar Pradesh",
            "condition": "Heart Valve Replacement Surgery",
            "category": "surgery",
            "story": "Lakshmi Devi is a 62-year-old grandmother from a small village near Jhansi. She has spent her entire life caring for her family — raising four children, working in the fields, and making sure everyone ate before she did. A month ago, she collapsed while carrying water from the village well. The doctors at the district hospital found a severely damaged heart valve that needs immediate replacement. The surgery costs ₹4,50,000, which is an impossible amount for her family of daily-wage laborers. Her eldest son Ramesh works as a construction helper earning ₹350 a day. Without this surgery, the doctors say she has less than six months. Lakshmi wants to live — not for herself, but to see her youngest grandchild start school.",
            "doctor_note": "Patient presents with severe aortic stenosis. Echocardiogram confirmed critical valve degeneration. Surgical intervention is urgent and non-negotiable. Post-operative prognosis is excellent given her otherwise stable health. — Dr. Priya Sharma, Cardiology",
            "goal_amount": 45000000,
            "raised_amount": 28750000,
            "donor_count": 147,
            "image_url": "/campaigns/patient-1.png",
            "deadline_offset_days": 18,
            "created_offset_days": -14,
        },
        {
            "id": "camp-002",
            "creator_role": "patient",
            "creator_id": "patient-ramesh",
            "patient_name": "Arjun",
            "patient_age": 8,
            "patient_location": "Bellary, Karnataka",
            "condition": "Thalassemia Major - Monthly Transfusions",
            "category": "chronic_care",
            "story": "Little Arjun was diagnosed with Thalassemia Major when he was just 2 years old. Every month, his father Ramesh carries him on a 4-hour bus ride from their village to the district hospital for a blood transfusion. Arjun is a bright, curious boy who loves drawing pictures of birds and dreams of becoming a pilot. But his condition means he tires quickly and misses school for a week every month. The family needs ₹1,80,000 to cover one full year of Arjun's treatment.",
            "doctor_note": None,
            "goal_amount": 18000000,
            "raised_amount": 7200000,
            "donor_count": 89,
            "image_url": "/campaigns/patient-5.png",
            "deadline_offset_days": 45,
            "created_offset_days": -22,
        },
        {
            "id": "camp-003",
            "creator_role": "worker",
            "creator_id": "worker-seva",
            "patient_name": "Meena",
            "patient_age": 24,
            "patient_location": "Ramanathapuram, Tamil Nadu",
            "condition": "Emergency C-Section & NICU Care",
            "category": "maternal",
            "story": "Meena is a 24-year-old first-time mother from a fishing community. Complications during her eighth month of pregnancy required an emergency cesarean section. The baby was born premature and needs intensive NICU care. The hospital bill is mounting daily — ₹2,500 per day for NICU alone. Both mother and baby are fighters, but they need our help to come home together.",
            "doctor_note": None,
            "goal_amount": 25000000,
            "raised_amount": 22500000,
            "donor_count": 203,
            "image_url": "/campaigns/patient-4.png",
            "deadline_offset_days": 3,
            "created_offset_days": -9,
        },
        {
            "id": "camp-004",
            "creator_role": "doctor",
            "creator_id": "dr-vijay",
            "patient_name": "Ravi Kumar",
            "patient_age": 35,
            "patient_location": "Dharwad, Karnataka",
            "condition": "Kidney Transplant",
            "category": "surgery",
            "story": "Ravi Kumar is a 35-year-old auto-rickshaw driver whose kidneys failed after years of untreated diabetes. For 8 months he has survived on dialysis three times a week. A matching kidney donor has been found — his younger brother. But the transplant surgery costs ₹8,00,000. He wants to get back behind the wheel and provide for his two daughters.",
            "doctor_note": "Patient has end-stage renal disease secondary to diabetic nephropathy. Living related donor transplant from sibling is the best option. Pre-transplant workup is complete. — Dr. Vijay Hegde, Nephrology",
            "goal_amount": 80000000,
            "raised_amount": 31200000,
            "donor_count": 178,
            "image_url": "/campaigns/patient-2.png",
            "deadline_offset_days": 30,
            "created_offset_days": -18,
        },
        {
            "id": "camp-005",
            "creator_role": "patient",
            "creator_id": "patient-anita",
            "patient_name": "Priya",
            "patient_age": 10,
            "patient_location": "Bhilwara, Rajasthan",
            "condition": "Pediatric Bone Tumor Surgery",
            "category": "pediatric",
            "story": "Priya is a 10-year-old girl from Bhilwara who loves dancing at school functions. She was diagnosed with a bone tumor in her left femur that needs surgical removal. The surgery costs ₹3,50,000. Priya tells everyone she'll dance again once her leg is fixed. Let's make sure she can.",
            "doctor_note": None,
            "goal_amount": 35000000,
            "raised_amount": 12600000,
            "donor_count": 112,
            "image_url": "/campaigns/patient-3.png",
            "deadline_offset_days": 25,
            "created_offset_days": -12,
        },
        {
            "id": "camp-006",
            "creator_role": "patient",
            "creator_id": "patient-suresh",
            "patient_name": "Suresh Yadav",
            "patient_age": 58,
            "patient_location": "Sidhi, Madhya Pradesh",
            "condition": "Emergency Spinal Injury Surgery",
            "category": "emergency",
            "story": "Suresh, a 58-year-old farmer, fell from a tree and suffered a severe spinal injury. He needs emergency surgery within 48 hours to avoid permanent paralysis. The surgery costs ₹6,00,000. Time is running out.",
            "doctor_note": "Patient sustained L1-L2 vertebral fracture with spinal cord compression. Surgical decompression is time-critical. — Emergency Ortho Team",
            "goal_amount": 60000000,
            "raised_amount": 15000000,
            "donor_count": 94,
            "image_url": "/campaigns/patient-6.png",
            "deadline_offset_days": 1,
            "created_offset_days": -2,
        },
    ]

    seed_donations = {
        "camp-001": [
            {"donor_name": "Arun Kumar", "amount": 500000, "message": "Get well soon, Amma.", "days_ago": 10},
            {"donor_name": "Anonymous", "amount": 100000, "message": None, "days_ago": 8},
            {"donor_name": "Priya Mehta", "amount": 250000, "message": "My grandmother had the same surgery. Sending strength!", "days_ago": 6},
            {"donor_name": "Rajesh Gupta", "amount": 1000000, "message": "Nobody should die because they can't afford treatment.", "days_ago": 4},
        ],
        "camp-003": [
            {"donor_name": "Women's Collective, RMD", "amount": 500000, "message": "We stand with Meena.", "days_ago": 6},
            {"donor_name": "Dr. Anand", "amount": 1000000, "message": "As a doctor, I know how critical this care is.", "days_ago": 5},
        ],
        "camp-004": [
            {"donor_name": "Auto Drivers Union", "amount": 750000, "message": "Get well soon, brother!", "days_ago": 12},
            {"donor_name": "Anonymous", "amount": 500000, "message": None, "days_ago": 9},
        ],
        "camp-006": [
            {"donor_name": "Village Panchayat, Sidhi", "amount": 3000000, "message": "Our village stands with Suresh bhaiya.", "days_ago": 1},
        ],
    }

    seed_updates = {
        "camp-001": [
            {"title": "Surgery Date Confirmed", "content": "The hospital has confirmed Lakshmi's surgery date. Thank you for the overwhelming support!", "days_ago": 3},
        ],
        "camp-003": [
            {"title": "Baby is Gaining Weight!", "content": "Meena's baby has started gaining weight and is now breathing without support for short periods!", "days_ago": 2},
            {"title": "Almost There!", "content": "We are 90% funded! Just ₹25,000 more needed.", "days_ago": 0},
        ],
        "camp-005": [
            {"title": "Appointment Confirmed in Jaipur", "content": "The specialty hospital in Jaipur has confirmed a surgery slot for Priya next month.", "days_ago": 4},
        ],
        "camp-006": [
            {"title": "URGENT: 48 Hours to Save Suresh", "content": "The surgical window is closing. The hospital needs a deposit of ₹3,00,000 before scheduling surgery.", "days_ago": 0},
        ],
    }

    for campaign_seed in seed_campaigns:
        campaign_id = campaign_seed["id"]
        created = now + timedelta(days=campaign_seed["created_offset_days"])
        deadline = now + timedelta(days=campaign_seed["deadline_offset_days"])

        record = {
            "id": campaign_id,
            "creator_role": campaign_seed["creator_role"],
            "creator_id": campaign_seed["creator_id"],
            "patient_name": campaign_seed["patient_name"],
            "patient_age": campaign_seed["patient_age"],
            "patient_location": campaign_seed["patient_location"],
            "condition": campaign_seed["condition"],
            "category": campaign_seed["category"],
            "story": campaign_seed["story"],
            "doctor_note": campaign_seed["doctor_note"],
            "goal_amount": campaign_seed["goal_amount"],
            "raised_amount": campaign_seed["raised_amount"],
            "donor_count": campaign_seed["donor_count"],
            "status": "active",
            "rejection_reason": None,
            "verified_at": (created + timedelta(days=1)).isoformat(),
            "deadline": deadline.isoformat(),
            "created_at": created.isoformat(),
            "updated_at": now.isoformat(),
            "image_url": campaign_seed["image_url"],
            "documents": ["medical-bill.pdf", "hospital-proof.pdf"],
        }
        db.collection("campaigns").document(campaign_id).set(record, merge=True)

        # Seed donations
        for donation_seed in seed_donations.get(campaign_id, []):
            donation_id = uuid4().hex[:16]
            donation = {
                "id": donation_id,
                "campaign_id": campaign_id,
                "donor_name": donation_seed["donor_name"],
                "amount": donation_seed["amount"],
                "message": donation_seed["message"],
                "is_demo": True,
                "created_at": (now - timedelta(days=donation_seed["days_ago"])).isoformat(),
            }
            db.collection("campaigns").document(campaign_id).collection("donations").document(donation_id).set(donation)

        # Seed updates
        for update_seed in seed_updates.get(campaign_id, []):
            update_id = uuid4().hex[:16]
            update_record = {
                "id": update_id,
                "campaign_id": campaign_id,
                "title": update_seed["title"],
                "content": update_seed["content"],
                "created_at": (now - timedelta(days=update_seed["days_ago"])).isoformat(),
            }
            db.collection("campaigns").document(campaign_id).collection("updates").document(update_id).set(update_record)

    return {"seeded": len(seed_campaigns), "status": "ok"}


@app.post("/api/dev/seed-consultation-test")
async def seed_consultation_test_data():
    """Seed a test patient with symptom entries and a pending consultation request for DOC001."""
    now = datetime.utcnow()
    test_patient_uid = "test-patient-insights-001"
    test_doctor_reg = "DOC001"

    # Create test patient user document
    patient_ref = db.collection("users").document(test_patient_uid)
    patient_ref.set(
        {
            "uid": test_patient_uid,
            "name": "Ramesh Kumar",
            "email": "ramesh.kumar@test.carevista.com",
            "age": 45,
            "role": "patient",
            "created_at": (now - timedelta(days=10)).isoformat(),
        },
        merge=True,
    )

    # Create realistic symptom intake entries
    symptom_entries = [
        {
            "id": "entry-insight-001",
            "language": "en",
            "input_mode": "voice",
            "raw_transcript": "I have been having a high fever for the last 3 days along with a persistent dry cough. I also feel very tired and have body pain all over.",
            "structured_summary": {
                "symptoms": ["fever", "cough", "fatigue", "body pain"],
                "duration": "3 days",
                "severity": "High",
                "notes": "AI-assisted structuring only. This summary does not diagnose or prescribe.",
            },
            "triage": {
                "level": "HIGH",
                "explanation": "High fever with persistent cough and systemic symptoms may indicate a serious respiratory or viral condition requiring urgent medical review.",
            },
            "consent": {"recording": True, "transcription": True, "sharing": True},
            "created_at": (now - timedelta(days=2)).isoformat(),
            "is_demo": True,
        },
        {
            "id": "entry-insight-002",
            "language": "en",
            "input_mode": "text",
            "raw_transcript": "Still having fever. Cough has gotten worse last night. Having headache and dizziness since morning.",
            "structured_summary": {
                "symptoms": ["fever", "cough", "headache", "dizziness"],
                "duration": "4 days total",
                "severity": "High",
                "notes": "AI-assisted structuring only. This summary does not diagnose or prescribe.",
            },
            "triage": {
                "level": "HIGH",
                "explanation": "Worsening symptoms with new neurological complaints (headache plus dizziness) require urgent evaluation.",
            },
            "consent": {"recording": True, "transcription": True, "sharing": True},
            "created_at": (now - timedelta(days=1)).isoformat(),
            "is_demo": True,
        },
        {
            "id": "entry-insight-003",
            "language": "en",
            "input_mode": "text",
            "raw_transcript": "Fever came down slightly but I still have sore throat and mild cough. Body pain is slightly better today.",
            "structured_summary": {
                "symptoms": ["fever", "sore throat", "cough", "body pain"],
                "duration": "5 days total",
                "severity": "Medium",
                "notes": "AI-assisted structuring only. This summary does not diagnose or prescribe.",
            },
            "triage": {
                "level": "MEDIUM",
                "explanation": "Symptoms are showing slight improvement but multi-day fever with sore throat suggests ongoing infection.",
            },
            "consent": {"recording": True, "transcription": True, "sharing": True},
            "created_at": now.isoformat(),
            "is_demo": True,
        },
    ]

    # Write to symptom_intakes subcollection (the collection the doctor review reads from)
    for entry in symptom_entries:
        (
            db.collection("users")
            .document(test_patient_uid)
            .collection("symptom_intakes")
            .document(entry["id"])
            .set(entry, merge=True)
        )

    # Create consultation request
    consultation_id = "consult-insights-test-001"
    doctor_doc = None
    doctor_docs = db.collection("doctors").where("registration_number", "==", test_doctor_reg).limit(1).get()
    doctor_name = "Test Doctor"
    for doc in doctor_docs:
        d = doc.to_dict()
        doctor_name = d.get("name", "Test Doctor")

    consultation_data = {
        "id": consultation_id,
        "patient_uid": test_patient_uid,
        "patient_name": "Ramesh Kumar",
        "patient_email": "ramesh.kumar@test.carevista.com",
        "patient_age": 45,
        "doctor_registration_number": test_doctor_reg,
        "doctor_name": doctor_name,
        "status": "pending",
        "created_at": (now - timedelta(hours=2)).isoformat(),
        "updated_at": None,
        "chat_enabled": False,
        "call_room_id": None,
        "call_room_url": None,
        "prescription_available": False,
        "prescription_created_at": None,
        "is_demo": True,
    }

    db.collection("consultation_requests").document(consultation_id).set(
        consultation_data, merge=True
    )

    # Also store under patient's consultation_requests subcollection
    (
        db.collection("users")
        .document(test_patient_uid)
        .collection("consultation_requests")
        .document(consultation_id)
        .set(consultation_data, merge=True)
    )

    return {
        "status": "ok",
        "patient_uid": test_patient_uid,
        "consultation_request_id": consultation_id,
        "doctor_registration_number": test_doctor_reg,
        "symptom_entries_seeded": len(symptom_entries),
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)

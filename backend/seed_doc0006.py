import os
from datetime import datetime, timedelta
import firebase_admin
from firebase_admin import credentials, firestore

# Setup firebase env
env_path = os.path.join(os.path.dirname(__file__), '..', 'frontend', '.env.local')
cred_path = None
try:
    with open(env_path) as f:
        for line in f:
            if line.startswith('FIREBASE_SERVICE_ACCOUNT_PATH='):
                cred_path = line.strip().split('=', 1)[1]
                break
except Exception:
    pass
    
if not cred_path:
    # try backend .env
    backend_env = os.path.join(os.path.dirname(__file__), '.env')
    try:
        with open(backend_env) as f:
            for line in f:
                if line.startswith('FIREBASE_SERVICE_ACCOUNT_PATH='):
                    cred_path = line.strip().split('=', 1)[1]
                    break
    except Exception:
        pass

if not cred_path:
    print("FATAL: Could not find FIREBASE_SERVICE_ACCOUNT_PATH")
    exit(1)

if not firebase_admin._apps:
    cred = credentials.Certificate(cred_path)
    firebase_admin.initialize_app(cred)

db = firestore.client()

def seed_doctor_0006():
    norm_reg = "DOC0006"
    doc_ref = db.collection("doctor_accounts").document(norm_reg)
    existing = doc_ref.get()
    
    if not existing.exists:
        print(f"Doctor {norm_reg} does not exist. Please register via API first.")
        exit(1)
        
    doc_data = existing.to_dict()
    print(f"Adding 8 test patients for {doc_data.get('name')} ({norm_reg})")
    
    now = datetime.utcnow()
    
    # Define 8 cases covering various triage levels
    cases = [
        {
            "patient_uid": "mock-patient-test-01",
            "patient_name": "Arjun Patel",
            "age": 32,
            "status": "pending",
            "severity": "High",
            "triage_level": "EMERGENCY",
            "duration": "2 hours",
            "symptoms": ["chest pain", "shortness of breath", "sweating"],
            "raw_text": "I was just sitting at my desk and suddenly got this crushing pain in the middle of my chest. It's hard to breathe and I'm sweating heavily. The pain feels like it's going into my left arm.",
            "triage_explanation": "Crushing chest pain radiating to arm with diaphoresis and dyspnea is highly suspicious for acute coronary syndrome. Requires immediate emergency evaluation."
        },
        {
            "patient_uid": "mock-patient-test-02",
            "patient_name": "Sunita Verma",
            "age": 45,
            "status": "pending",
            "severity": "High",
            "triage_level": "URGENCY",
            "duration": "12 hours",
            "symptoms": ["severe abdominal pain", "vomiting", "fever"],
            "raw_text": "Started having terrible pain in my lower right stomach since last night. I've vomited three times and currently have a fever of 101.4F. I can't even stand up straight.",
            "triage_explanation": "Right lower quadrant pain with fever and emesis strongly suggests appendicitis. Urgent surgical evaluation required."
        },
        {
            "patient_uid": "mock-patient-test-03",
            "patient_name": "Rajiv Sharma",
            "age": 28,
            "status": "accepted",
            "severity": "High",
            "triage_level": "URGENCY",
            "duration": "2 days",
            "symptoms": ["high fever", "severe headache", "stiff neck"],
            "raw_text": "I've had a really bad fever for two days, and this morning I woke up with a pounding headache and my neck is so stiff I can barely look down. Light is hurting my eyes.",
            "triage_explanation": "Classic triad of fever, severe headache, and nuchal rigidity raises concern for meningitis. Requires urgent evaluation and possible lumbar puncture."
        },
        {
            "patient_uid": "mock-patient-test-04",
            "patient_name": "Meera Iyer",
            "age": 56,
            "status": "pending",
            "severity": "Medium",
            "triage_level": "GENERAL",
            "duration": "1 week",
            "symptoms": ["persistent cough", "mild fever", "fatigue"],
            "raw_text": "I've had this dry cough that just won't go away for about a week now. I feel completely drained of energy and occasionally have a mild fever in the evenings.",
            "triage_explanation": "Persistent cough with low-grade evening temperatures for a week requires evaluation for lingering viral infection, bronchitis, or other respiratory conditions."
        },
        {
            "patient_uid": "mock-patient-test-05",
            "patient_name": "Vikram Singh",
            "age": 41,
            "status": "pending",
            "severity": "Medium",
            "triage_level": "GENERAL",
            "duration": "3 days",
            "symptoms": ["burning urination", "frequent urination", "lower back pain"],
            "raw_text": "It burns really badly when I pee and I feel like I constantly need to go. Today I started feeling an aching pain in my lower back too.",
            "triage_explanation": "Dysuria and frequency with new onset flank/lower back pain suggests complicated UTI or potential pyelonephritis requiring prompt antibiotic treatment."
        },
        {
            "patient_uid": "mock-patient-test-06",
            "patient_name": "Ayesha Khan",
            "age": 62,
            "status": "pending",
            "severity": "Low",
            "triage_level": "ROUTINE",
            "duration": "1 month",
            "symptoms": ["knee pain", "stiffness", "swelling"],
            "raw_text": "Both my knees have been aching for over a month. They are incredibly stiff in the mornings, taking at least an hour to loosen up. It's getting harder to walk upstairs.",
            "triage_explanation": "Chronic progressive bilateral knee arthralgia with prolonged morning stiffness suggests likely osteoarthritis or rheumatoid arthritis exacerbation."
        },
        {
            "patient_uid": "mock-patient-test-07",
            "patient_name": "Kiran Desai",
            "age": 24,
            "status": "pending",
            "severity": "Low",
            "triage_level": "ROUTINE",
            "duration": "3 days",
            "symptoms": ["runny nose", "sore throat", "sneezing"],
            "raw_text": "Just dealing with a really annoying cold. My throat is scratchy, my nose won't stop running, but I don't have any fever or body aches.",
            "triage_explanation": "Classic upper respiratory infection symptoms lacking systemic 'red flag' signs. Likely viral etiology manageable with supportive care."
        },
        {
            "patient_uid": "mock-patient-test-08",
            "patient_name": "Pooja Reddy",
            "age": 35,
            "status": "pending",
            "severity": "High",
            "triage_level": "GENERAL",
            "duration": "2 weeks",
            "symptoms": ["insomnia", "anxiety", "weight loss"],
            "raw_text": "I haven't been able to sleep properly for two weeks. I'm constantly on edge, my heart races for no reason, and I've lost about 3 kgs without trying. I just feel completely overwhelmed.",
            "triage_explanation": "Symptoms of generalized anxiety disorder with somatic manifestations (insomnia, weight loss, palpitations). Requires detailed psychiatric and endocrine (e.g., thyroid) evaluation."
        }
    ]
    
    for i, c in enumerate(cases):
        patient_uid = c['patient_uid']
        email = f"{c['patient_name'].lower().replace(' ', '.')}@test.carevista.com"
        
        # 1. Create Mock Patient User Document
        db.collection("users").document(patient_uid).set({
            "uid": patient_uid,
            "name": c['patient_name'],
            "email": email,
            "age": c['age'],
            "role": "patient",
            "created_at": (now - timedelta(days=30)).isoformat()
        }, merge=True)
        
        # 2. Add Symptom Intakes for Clinical Insights
        entry_id = f"entry-{patient_uid}-01"
        entry_doc = {
            "id": entry_id,
            "language": "en",
            "input_mode": "text",
            "raw_transcript": c['raw_text'],
            "structured_summary": {
                "symptoms": c['symptoms'],
                "duration": c['duration'],
                "severity": c['severity'],
                "notes": "AI-assisted structuring only."
            },
            "triage": {
                "level": c['triage_level'],
                "explanation": c['triage_explanation']
            },
            "consent": {"recording": True, "transcription": True, "sharing": True},
            "created_at": (now - timedelta(hours=2+i)).isoformat(),
            "is_demo": True
        }
        db.collection("users").document(patient_uid).collection("symptom_intakes").document(entry_id).set(entry_doc, merge=True)
        
        # 3. Create the actual Consultation Request
        consult_id = f"consult-{patient_uid}"
        req_doc = {
            "id": consult_id,
            "consultation_request_id": consult_id,
            "patient_uid": patient_uid,
            "patient_name": c['patient_name'],
            "patient_email": email,
            "patient_age": c['age'],
            "doctor_registration_number": norm_reg,
            "doctor_name": doc_data["name"],
            "status": c['status'],
            "created_at": (now - timedelta(hours=1+i)).isoformat(),
            "updated_at": None,
            "chat_enabled": c['status'] == "accepted",
            "call_room_id": "test-room" if c['status'] == "accepted" else None,
            "call_room_url": "http://localhost:3000/room/test-room" if c['status'] == "accepted" else None,
            "prescription_available": False,
            "is_demo": True
        }
        db.collection("consultation_requests").document(consult_id).set(req_doc, merge=True)
        db.collection("users").document(patient_uid).collection("consultation_requests").document(consult_id).set(req_doc, merge=True)
        
        print(f"[{i+1}/8] Seeded request {consult_id} for patient {c['patient_name']} ({c['triage_level']})")
        
    print(f"Successfully seeded 8 cases for {norm_reg}!")

if __name__ == "__main__":
    seed_doctor_0006()

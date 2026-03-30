import firebase_admin
from firebase_admin import credentials, firestore
import os
from dotenv import load_dotenv

load_dotenv()
cred_path = os.environ.get('FIREBASE_SERVICE_ACCOUNT_PATH')

if not cred_path:
    print("FIREBASE_SERVICE_ACCOUNT_PATH not found in env")
    exit(1)

if not firebase_admin._apps:
    cred = credentials.Certificate(cred_path)
    firebase_admin.initialize_app(cred)

db = firestore.client()

doc_ref = db.collection('consultation_requests').document('consult-insights-test-001')
doc_ref.update({
    'doctor_registration_number': 'DOC003',
    'doctor_name': 'Dr. Simple',
})

db.collection('users').document('test-patient-insights-001').collection(
    'consultation_requests'
).document('consult-insights-test-001').update({
    'doctor_registration_number': 'DOC003',
    'doctor_name': 'Dr. Simple',
})

print("Updated consultation to DOC003 successfully")

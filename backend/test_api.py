from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

response = client.get("/api/doctor/consultation-requests", headers={"X-Doctor-Registration-Number": "DOC0006"})
if response.status_code == 500:
    print("500 ERROR CAUGHT!")
else:
    print(response.status_code, response.json())

# pyrefly: ignore [missing-import]
from locust import HttpUser, task, between
import random

class DVSUser(HttpUser):
    wait_time = between(1, 3)
    
    def on_start(self):
        """Executed when a user starts. We login and get a token."""
        self.login()

    def login(self):
        # We assume some demo users exist, e.g. student1@example.com .. student100@example.com
        # You should create these users or modify this script for your test users.
        user_id = random.randint(1, 10)
        response = self.client.post("/api/v1/auth/login", json={
            "email": f"student{user_id}@demo.com",
            "password": "Password123!"
        })
        
        if response.status_code == 200:
            token = response.json().get("data", {}).get("access_token")
            # If cookies are used (which is the case for staff), Locust handles them automatically.
            # If Bearer token is needed, we could set headers:
            # self.client.headers.update({'Authorization': f'Bearer {token}'})
            
    @task(3)
    def view_dashboard(self):
        """Simulate viewing the main user endpoint"""
        self.client.get("/api/v1/auth/me")

    @task(1)
    def view_public_stats(self):
        """Simulate viewing public endpoints"""
        self.client.get("/api/v1/verification/public/stats")

    @task(2)
    def check_institutions(self):
        """Simulate fetching the institutions list"""
        self.client.get("/api/v1/verification/public/institutions")
        
    @task(1)
    def token_refresh(self):
        """Simulate a token refresh"""
        self.client.post("/api/v1/auth/refresh")

# Run with: locust -f scripts/locustfile.py --host=http://localhost:8000

import os
import pickle

# Hardcoded credentials
DB_PASSWORD = "admin123"
API_KEY = "ghp_abcdefghijklmnopqrstuvwxyz123456"

def load_user_data(data):
    # Insecure deserialization
    return pickle.loads(data)

def get_user(user_id):
    # SQL Injection
    query = f"SELECT * FROM users WHERE id = {user_id}"
    cursor.execute(query)

def weak_password_check(password):
    if password == "password" or len(password) < 4:
        return True
    return False

# Dangerous use of eval
def run_code(code):
    eval(code)

# Unused import and bad naming
from datetime import datetime as dt
x = 10
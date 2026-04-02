"""
This module contains server-side security helpers.
Note: In this E2EE application, actual message encryption/decryption 
is performed exclusively on the client-side (JavaScript).
The server only handles password hashing for authentication.
"""

from .auth import get_password_hash, verify_password

def hash_user_password(password: str) -> str:
    return get_password_hash(password)

def check_user_password(password: str, hashed: str) -> bool:
    return verify_password(password, hashed)

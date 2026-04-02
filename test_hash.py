from passlib.context import CryptContext
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
try:
    print("Hashing 'testpass'...")
    h = pwd_context.hash("testpass")
    print(f"Success: {h}")
except Exception as e:
    import traceback
    print(f"Error: {e}")
    traceback.print_exc()

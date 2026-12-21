"""Create unique local Compose credentials without overwriting an existing file."""
import secrets
import base64
from pathlib import Path

target = Path(__file__).with_name(".env")
try:
    with target.open("x", encoding="utf-8") as file:
        file.write("ENCRYPTION_KEY=" + base64.urlsafe_b64encode(secrets.token_bytes(32)).decode() + "\n")
        for name in ("SECRET_KEY", "DB_PASSWORD", "BOT_INTERNAL_SECRET", "ACS_WEBHOOK_SECRET", "MONITOR_TOKEN"):
            file.write(f"{name}={secrets.token_urlsafe(48)}\n")
except FileExistsError:
    print("Existing .env preserved.")
else:
    print("Created .env for local development.")

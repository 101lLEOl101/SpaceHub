import hashlib
import hmac
import json
import time
from urllib.parse import urlencode


def build_init_data(bot_token: str, *, user: dict | None = None,
                    auth_date: int | None = None, **extra) -> str:
    if auth_date is None:
        auth_date = int(time.time())
    fields = {"auth_date": str(auth_date)}
    if user is not None:
        fields["user"] = json.dumps(user, separators=(",", ":"))
    fields.update({k: str(v) for k, v in extra.items()})

    data_check_string = "\n".join(f"{k}={fields[k]}" for k in sorted(fields))
    secret_key = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    digest = hmac.new(secret_key, data_check_string.encode(), hashlib.sha256).hexdigest()

    return urlencode({**fields, "hash": digest})

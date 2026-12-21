from django.conf import settings
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token


class GoogleTokenError(Exception):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


def verify_google_id_token(raw_token: str) -> dict:
    if not settings.GOOGLE_CLIENT_ID:
        raise GoogleTokenError("google_not_configured")
    if not raw_token:
        raise GoogleTokenError("missing_token")

    try:
        info = google_id_token.verify_oauth2_token(
            raw_token,
            google_requests.Request(),
            settings.GOOGLE_CLIENT_ID,
        )
    except ValueError as exc:
        raise GoogleTokenError("invalid_token") from exc

    if not info.get("sub") or not info.get("email"):
        raise GoogleTokenError("missing_claims")
    if not info.get("email_verified"):
        raise GoogleTokenError("email_not_verified")

    return info

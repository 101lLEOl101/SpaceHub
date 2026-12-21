import logging
import os

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.db import models

log = logging.getLogger(__name__)


def _get_fernet() -> Fernet:
    key = getattr(settings, "ENCRYPTION_KEY", "") or os.environ.get("ENCRYPTION_KEY", "")
    if not key:
        raise ValueError(
            "ENCRYPTION_KEY is not set. "
            "Generate one with: python -c \"from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())\""
        )
    return Fernet(key.encode())


def encrypt_value(plaintext: str) -> str:
    if not plaintext:
        return ""
    f = _get_fernet()
    return f.encrypt(plaintext.encode()).decode()


def decrypt_value(ciphertext: str) -> str:
    if not ciphertext:
        return ""
    f = _get_fernet()
    return f.decrypt(ciphertext.encode()).decode()


class EncryptedTextField(models.TextField):
    def get_prep_value(self, value):
        value = super().get_prep_value(value)
        if value:
            return encrypt_value(value)
        return value

    def from_db_value(self, value, expression, connection):
        if not value:
            return value
        try:
            return decrypt_value(value)
        except InvalidToken:
            log.error(
                "EncryptedTextField: decryption failed (InvalidToken) — "
                "неверный ENCRYPTION_KEY или незашифрованные данные в поле?"
            )
            if getattr(settings, "ENCRYPTION_STRICT", True):
                raise
            return value

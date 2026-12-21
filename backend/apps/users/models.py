import secrets

from django.contrib.auth.models import AbstractUser
from django.db import models


def new_link_token() -> str:
    return secrets.token_urlsafe(16)


class User(AbstractUser):
    email = models.EmailField(
        "email address", unique=True, null=True, blank=True,
    )
    telegram_id = models.BigIntegerField(unique=True, null=True, blank=True)
    google_sub = models.CharField(
        "Google subject ID", max_length=64, unique=True, null=True, blank=True,
        help_text="Идентификатор резидента в Google (поле `sub` из ID-токена).",
    )
    link_token = models.CharField(
        "Токен привязки", max_length=32, unique=True, blank=True,
        help_text="Автоматически генерируется. Используется для привязки Telegram.",
    )
    password_reset_token = models.CharField(
        "Токен сброса пароля", max_length=64, unique=True, blank=True, null=True,
        help_text="Одноразовый токен, выдаётся ботом по запросу. Обнуляется после использования.",
    )
    password_reset_expires_at = models.DateTimeField(
        "Срок действия токена сброса", blank=True, null=True,
    )
    login_token = models.CharField(
        "Токен авто-логина из Telegram", max_length=64, unique=True, blank=True, null=True,
        help_text=(
            "Одноразовый токен, выдаётся ботом по нажатию «Открыть личный кабинет». "
            "TTL короткий (~60с). Обнуляется сразу после использования."
        ),
    )
    login_token_expires_at = models.DateTimeField(
        "Срок действия токена авто-логина", blank=True, null=True,
    )
    platforms = models.JSONField(
        "Категории", default=list, blank=True,
        help_text='Список категорий резидента, например: ["exit", "rooms"]',
    )
    admin_label = models.CharField(
        "Имя от админа", max_length=128, blank=True,
        help_text=(
            "Кто это для админа («Вася Пупкин»). Заполняется автоматически из "
            "Invite.recipient_label при регистрации по приглашению. Видно только в "
            "админке, резиденту не показывается."
        ),
    )
    note = models.TextField(blank=True, help_text="Заметка админа о пользователе")

    class Meta:
        verbose_name = "Резидент"
        verbose_name_plural = "Резиденты"

    def save(self, *args, **kwargs):
        if not self.link_token:
            self.link_token = new_link_token()


        if self.email == "":
            self.email = None
        super().save(*args, **kwargs)

    def __str__(self):
        return self.username

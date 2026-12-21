import secrets

from django.db import models
from django.conf import settings


class Invite(models.Model):
    token = models.CharField(
        "Токен", max_length=32, unique=True, blank=True,
        help_text="Генерируется автоматически",
    )


    recipient_label = models.CharField(
        "Имя получателя",
        max_length=128,
        blank=True,
    )


    linked_articles = models.ManyToManyField(
        "help.HelpArticle",
        blank=True,
        verbose_name="Инструкции для показа",
        help_text="Статьи, которые увидит резидент сразу после регистрации",
    )
    linked_videos = models.ManyToManyField(
        "help.HelpVideo",
        blank=True,
        verbose_name="Видео для показа",
    )


    max_uses = models.PositiveIntegerField(
        "Макс. использований", default=1,
        help_text="0 = безлимитно",
    )
    times_used = models.PositiveIntegerField("Использовано раз", default=0)
    used_by = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        blank=True,
        verbose_name="Кто использовал",
        related_name="used_invites",
    )
    is_active = models.BooleanField("Активен", default=True)
    created_at = models.DateTimeField("Создан", auto_now_add=True)

    class Meta:
        verbose_name = "Приглашение"
        verbose_name_plural = "Приглашения"
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        if not self.token:
            self.token = secrets.token_urlsafe(16)
        super().save(*args, **kwargs)

    @property
    def is_usable(self) -> bool:
        if not self.is_active:
            return False
        if self.max_uses == 0:
            return True
        return self.times_used < self.max_uses

    def __str__(self) -> str:
        status = "active" if self.is_usable else "exhausted"
        label = f" — {self.recipient_label}" if self.recipient_label else ""
        return f"Invite {self.token[:8]}... ({status}){label}"

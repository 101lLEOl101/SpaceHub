from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import User


@admin.register(User)
class MemberAdmin(UserAdmin):
    fieldsets = UserAdmin.fieldsets + (
        ("Коворкинг", {"fields": ("admin_label", "note", "telegram_id")}),
    )
    readonly_fields = ("telegram_id",)

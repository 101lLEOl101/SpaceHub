from django.contrib import admin

from .models import Invite


@admin.register(Invite)
class InviteAdmin(admin.ModelAdmin):
    list_display = ("recipient_label", "times_used", "max_uses", "is_active")
    readonly_fields = ("token", "times_used", "used_by")

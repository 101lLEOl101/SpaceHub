from django.contrib import admin
from .models import Plan, Zone, Subscription, MobilePass, CardPass


@admin.register(Subscription)
class SubscriptionAdmin(admin.ModelAdmin):
    list_display = ("name", "user", "plan", "is_active", "expires_at")
    list_filter = ("plan", "is_active")
    search_fields = ("user__username", "name")


admin.site.register([Zone, Plan, MobilePass, CardPass])

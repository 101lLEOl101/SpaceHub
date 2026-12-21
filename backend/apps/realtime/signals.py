from django.contrib.auth import get_user_model
from django.db.models.signals import m2m_changed, post_delete, post_save

from apps.passes.models import Plan, Zone, Subscription, MobilePass, CardPass
from apps.invites.models import Invite

from .events import notify


MODEL_TOPICS = {
    get_user_model(): ("users",),
    Subscription: ("subscriptions", "users"),
    MobilePass: ("passes", "subscriptions", "acs"),
    CardPass: ("passes", "subscriptions"),
    Invite: ("invites",),
    Plan: ("plans",),
    Zone: ("zones",),
}


def _handler(topics):
    def handler(sender, raw=False, **kwargs):
        if raw:
            return
        notify(*topics)
    return handler


for _model, _topics in MODEL_TOPICS.items():
    _h = _handler(_topics)
    post_save.connect(_h, sender=_model, weak=False, dispatch_uid=f"rt-save-{_model.__name__}")
    post_delete.connect(_h, sender=_model, weak=False, dispatch_uid=f"rt-del-{_model.__name__}")


m2m_changed.connect(
    _handler(("passes", "subscriptions", "acs")),
    sender=MobilePass.zones.through, weak=False, dispatch_uid="rt-m2m-mobile-zones",
)

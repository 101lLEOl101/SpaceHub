from rest_framework.response import Response
from rest_framework.views import APIView

from core.admin_api import StaffStealthMixin

from . import tickets


class ManageWsTicketView(StaffStealthMixin, APIView):
    def post(self, request):
        return Response({
            "ticket": tickets.issue(request.user.pk),
            "ttl": tickets.TTL_SECONDS,
        })

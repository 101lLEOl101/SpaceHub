from django.urls import path

from .views import ManageWsTicketView

urlpatterns = [
    path("manage/ticket/", ManageWsTicketView.as_view(), name="realtime-ticket"),
]

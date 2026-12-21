from django.http import Http404
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response


class StaffStealthMixin:
    permission_classes = [IsAdminUser]

    def permission_denied(self, request, message=None, code=None):
        raise Http404


class ReorderMixin:
    @action(detail=False, methods=["post"])
    def reorder(self, request):
        raw = request.data.get("ids") or []
        if not isinstance(raw, list):
            return Response({"detail": "ids — список."}, status=400)

        ids = [i for i in raw if isinstance(i, int) and not isinstance(i, bool)]
        model = self.get_queryset().model
        by_id = {o.id: o for o in model.objects.filter(id__in=ids)}
        to_update = []
        for idx, pk in enumerate(ids):
            obj = by_id.get(pk)
            if obj is not None and obj.order != idx:
                obj.order = idx
                to_update.append(obj)
        if to_update:
            model.objects.bulk_update(to_update, ["order"])
        return Response({"updated": len(to_update)})


class AdminPagination(PageNumberPagination):
    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 100


def ordering_field(param: str | None, allowed: dict[str, str], *, default: str) -> str:
    ordering = (param or "").strip()
    desc = ordering.startswith("-")
    field = allowed.get(ordering.lstrip("-"))
    if field is None:
        return default
    return f"-{field}" if desc else field


BULK_MAX = 500


class BulkError(Exception):
    pass


def parse_bulk(request, actions):
    data = request.data
    act = data.get("action")
    if act not in actions:
        return Response(
            {"detail": f"action: одно из {', '.join(sorted(actions))}."}, status=400,
        )
    raw = data.get("ids")
    if not isinstance(raw, list) or not raw:
        return Response({"detail": "ids — непустой список."}, status=400)
    if len(raw) > BULK_MAX:
        return Response({"detail": f"Не больше {BULK_MAX} за раз."}, status=400)
    ids = []
    for i in raw:
        if not isinstance(i, int) or isinstance(i, bool):
            return Response({"detail": "ids — целые числа."}, status=400)
        if i not in ids:
            ids.append(i)
    return act, ids, data


def run_bulk(objects, ids, fn, *, label=str):
    from apps.passes.adapters import PanelError
    from apps.passes.services import PassServiceError

    by_id = {o.pk: o for o in objects}
    done, failed = [], []
    for pk in ids:
        obj = by_id.get(pk)
        if obj is None:
            failed.append({"id": pk, "name": str(pk), "error": "Не найдено."})
            continue
        try:
            fn(obj)
        except (BulkError, PassServiceError, PanelError) as e:
            failed.append({"id": pk, "name": label(obj), "error": str(e)})
        else:
            done.append(pk)
    return Response({"done": done, "failed": failed})

from django.contrib.auth import get_user_model
from rest_framework.test import APIClient, APITestCase

from apps.news.models import News

User = get_user_model()


class AdminNewsApiTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.staff = User.objects.create_user(username="boss", password="x", is_staff=True)
        cls.plain = User.objects.create_user(username="pleb", password="x")

    def staff_client(self):
        c = APIClient()
        c.force_authenticate(self.staff)
        return c

    def test_stealth(self):
        self.assertEqual(APIClient().get("/api/news/manage/news/").status_code, 404)
        c = APIClient()
        c.force_authenticate(self.plain)
        self.assertEqual(c.get("/api/news/manage/news/").status_code, 404)

    def test_public_routes_still_work(self):
        News.objects.create(title="Т", slug="t", content="x", is_published=True)
        self.assertEqual(APIClient().get("/api/news/").status_code, 200)
        self.assertEqual(APIClient().get("/api/news/t/").status_code, 200)

    def test_crud(self):
        c = self.staff_client()
        res = c.post("/api/news/manage/news/", {
            "title": "Новая филиал", "slug": "new-room", "content": "**Markdown**",
            "is_published": False,
        })
        self.assertEqual(res.status_code, 201)
        nid = res.json()["id"]


        pub = APIClient().get("/api/news/").json()
        items = pub.get("results", []) if isinstance(pub, dict) else pub
        self.assertFalse(any(n.get("slug") == "new-room" for n in items))
        res = c.patch(f"/api/news/manage/news/{nid}/", {"is_published": True})
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["is_published"])
        res = c.delete(f"/api/news/manage/news/{nid}/")
        self.assertEqual(res.status_code, 204)

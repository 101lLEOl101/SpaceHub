from django.test import TestCase
from django.urls import reverse

from apps.news.models import News, NewsImage


class NewsModelTests(TestCase):
    def test_str(self):
        n = News.objects.create(title="Запуск", slug="launch", content="x")
        self.assertEqual(str(n), "Запуск")

    def test_image_str_includes_news_title(self):
        n = News.objects.create(title="Запуск", slug="launch", content="x")
        img = NewsImage.objects.create(news=n, order=1)
        self.assertIn("Запуск", str(img))

    def test_ordering_by_order_then_date(self):
        News.objects.create(title="B", slug="b", content="x", order=2)
        News.objects.create(title="A", slug="a", content="x", order=1)
        self.assertEqual([n.title for n in News.objects.all()], ["A", "B"])


class NewsListViewTests(TestCase):
    def setUp(self):
        self.url = reverse("news-list")
        News.objects.create(title="Published", slug="pub", content="x", is_published=True)
        News.objects.create(title="Hidden", slug="hid", content="x", is_published=False)

    def test_lists_only_published(self):
        resp = self.client.get(self.url)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]["slug"], "pub")


class NewsDetailViewTests(TestCase):
    def test_detail_by_slug(self):
        News.objects.create(title="Pub", slug="pub", content="body", is_published=True)
        resp = self.client.get(reverse("news-detail", args=["pub"]))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["content"], "body")

    def test_unpublished_detail_404(self):
        News.objects.create(title="Hidden", slug="hid", content="x", is_published=False)
        resp = self.client.get(reverse("news-detail", args=["hid"]))
        self.assertEqual(resp.status_code, 404)

    def test_unknown_slug_404(self):
        resp = self.client.get(reverse("news-detail", args=["ghost"]))
        self.assertEqual(resp.status_code, 404)

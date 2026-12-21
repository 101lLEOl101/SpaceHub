import tempfile

from django.core.management import call_command
from django.test import TestCase, override_settings
from django.urls import reverse
from PIL import Image

from apps.help.models import HelpArticle
from apps.news.models import News


@override_settings(DEBUG=True, DEMO_MODE=True)
class DemoPhotoTests(TestCase):
    def test_existing_content_and_covers_are_preserved(self):
        with tempfile.TemporaryDirectory() as media, self.settings(MEDIA_ROOT=media):
            post = News.objects.create(slug="rooms", title="Переговорные", content="Текст")
            custom = News.objects.create(slug="community", title="Встреча", cover_image="news/custom.jpg")
            article = HelpArticle.objects.create(slug="weekend", title="Выходные")
            call_command("seed_demo", photos_only=True)
            post.refresh_from_db()
            cover = post.cover_image.name
            call_command("seed_demo", photos_only=True)
            post.refresh_from_db()
            custom.refresh_from_db()
            self.assertEqual(custom.cover_image.name, "news/custom.jpg")
            self.assertEqual(post.cover_image.name, cover)
            self.assertEqual(post.content, "Текст")
            self.assertEqual(article.images.count(), 1)
            for photo in [post.cover_image, article.images.get().image]:
                with photo.open("rb") as file, Image.open(file) as image:
                    self.assertEqual(image.format, "JPEG")
                    image.verify()
            news = self.client.get(reverse("news-list")).json()
            self.assertTrue(any(row["cover_image"].endswith(cover) for row in news))
            cards = self.client.get(reverse("help-articles")).json()
            self.assertTrue(cards[0]["preview_image"]["image"].endswith(article.images.get().image.name))

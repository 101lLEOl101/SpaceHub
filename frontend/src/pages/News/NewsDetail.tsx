import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import { fetchNewsItem } from "../../api/news";
import { Loader } from "../../components/Loader";
import type { News } from "../../types";
import "./style.css";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export default function NewsDetail() {
  const { slug } = useParams<{ slug: string }>();
  const [item, setItem] = useState<News | null>(null);

  const [failed, setFailed] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
    let current = true;
    setFailed(false);
    setItem(null);
    if (slug) fetchNewsItem(slug)
      .then(data => { if (current) setItem(data); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [slug]);

  if (failed) return <p role="alert">Новость недоступна. <Link to="/news">Все новости</Link></p>;
  if (!item) return <div className="page-loading"><Loader label="Загрузка" /></div>;

  return (
    <div className="news-detail__main">
      <Link to="/news" className="news-detail__back">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="15 18 9 12 15 6" />
        </svg>
        Все новости
      </Link>

      <div className="news-detail__meta">
        <span className="tag tag--accent">новость</span>
        <span className="news-detail__meta-dot" />
        <span>{formatDate(item.created_at)}</span>
      </div>

      <h1 className="news-detail__title">{item.title}</h1>

      {item.cover_image && (
        <img
          src={item.cover_image}
          alt={item.title}
          className="news-detail__cover"
        />
      )}

      <div className="news-detail__body">
        <ReactMarkdown>{item.content}</ReactMarkdown>
      </div>

      {item.images.length > 0 && (
        <div className="news-detail__images">
          {item.images.map((img) => (
            <figure key={img.id}>
              <img src={img.image} alt={img.caption} />
              {img.caption && <figcaption>{img.caption}</figcaption>}
            </figure>
          ))}
        </div>
      )}

      <div className="news-detail__cta">
        <Link to="/" className="btn">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="23 4 23 10 17 10" />
            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
          </svg>
          Мои пропуска
        </Link>
        <Link to="/instructions" className="btn btn--ghost">
          Библиотека
        </Link>
      </div>
    </div>
  );
}

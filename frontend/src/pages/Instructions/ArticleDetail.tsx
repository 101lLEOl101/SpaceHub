import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import { fetchArticle } from "../../api/help";
import { Loader } from "../../components/Loader";
import type { HelpArticle } from "../../types";
import { categoryLabel } from "./categories";
import "./style.css";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

export default function ArticleDetail() {
  const { slug } = useParams<{ slug: string }>();
  const [article, setArticle] = useState<HelpArticle | null>(null);

  const [failed, setFailed] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
    let current = true;
    setFailed(false);
    setArticle(null);
    if (slug) fetchArticle(slug)
      .then(data => { if (current) setArticle(data); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [slug]);

  if (failed) return <p role="alert">Статья недоступна. <Link to="/">Проверить абонемент</Link></p>;
  if (!article) return <div className="page-loading"><Loader label="Загрузка" /></div>;

  return (
    <div className="article-main">
      <Link to="/instructions" className="article__back">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="15 18 9 12 15 6" />
        </svg>
        В библиотеку
      </Link>

      <div className="article__meta">
        <span className="tag tag--accent">статья</span>
        {article.platforms.map((p) => (
          <span key={p} className="tag">{categoryLabel(p)}</span>
        ))}
        {article.created_at && (
          <>
            <span className="article__meta-dot" />
            <span>обновлено {formatDate(article.created_at)}</span>
          </>
        )}
      </div>

      <h1 className="article__title">{article.title}</h1>

      <div className="article__body">
        <ReactMarkdown>{article.content}</ReactMarkdown>
      </div>

      {article.images.length > 0 && (
        <div className="article__images">
          {article.images.map((img) => (
            <figure key={img.id}>
              <img src={img.image} alt={img.caption} />
              {img.caption && <figcaption>{img.caption}</figcaption>}
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}

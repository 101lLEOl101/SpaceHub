import { useState } from "react";
import { Link } from "react-router-dom";
import type { NewsPreview } from "../../types";
import "./style.css";

const formatDate = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "long", year: "numeric",
});

export default function NewsCard({ item, compact = false }: { item: NewsPreview; compact?: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const cover = item.cover_image;
  return (
    <Link to={"/news/" + item.slug} className={compact ? "news-item resident__entry" : "news-item"}>
      {cover && cover !== failedUrl && (
        <img
          className="news-item__cover"
          src={cover}
          alt=""
          loading="lazy"
          onError={() => setFailedUrl(cover)}
        />
      )}
      <div className="news-item__body">
        <time dateTime={item.created_at}>{formatDate.format(new Date(item.created_at))}</time>
        <h3>{item.title}</h3>
      </div>
      <svg className="news-item__arrow" aria-hidden="true" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 12h16M13 5l7 7-7 7" />
      </svg>
    </Link>
  );
}

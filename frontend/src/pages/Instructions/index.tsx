import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import { fetchArticles, fetchVideos } from "../../api/help";
import type {
  HelpArticlePreview,
  HelpVideo,
  HelpVideoSnippet,
  InstructionsItem,
} from "../../types";
import "./style.css";
import { PLATFORMS, categoryLabel } from "./categories";

function toEmbedUrl(url: string): string {
  let id = "";
  try {
    const u = new URL(url);
    if (u.hostname.includes("youtu.be")) id = u.pathname.slice(1);
    else if (u.searchParams.has("v")) id = u.searchParams.get("v")!;
    else if (u.pathname.includes("/embed/")) return url;
  } catch {
    return url;
  }
  return id ? `https://www.youtube.com/embed/${id}` : url;
}

function SnippetBlock({ snippet }: { snippet: HelpVideoSnippet }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(snippet.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="snippet">
      <div className="snippet__label">{snippet.label}</div>
      <div className="snippet__row">
        {snippet.url ? (
          <a
            href={snippet.url}
            target="_blank"
            rel="noreferrer"
            className="snippet__text snippet__text--link"
          >
            {snippet.text}
          </a>
        ) : (
          <code className="snippet__text">{snippet.text}</code>
        )}
        <button type="button" className="snippet__copy" onClick={handleCopy}>
          {copied ? "Скопировано" : "Копировать"}
        </button>
      </div>
    </div>
  );
}

function PlatformTags({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="instr-card__tags">
      {items.map((p) => (
        <span key={p} className="tag">{categoryLabel(p)}</span>
      ))}
    </div>
  );
}

function ArticleCard({ article }: { article: HelpArticlePreview }) {
  return (
    <Link to={`/instructions/articles/${article.slug}`} className="instr-card">
      {article.preview_image ? (
        <div className="instr-card__cover">
          <img
            src={article.preview_image.image}
            alt={article.preview_image.caption || article.title}
          />
        </div>
      ) : (
        <div className="instr-card__cover instr-card__cover--stripes">
          <div className="instr-card__cover-label">SpaceHub</div>
        </div>
      )}
      <div className="instr-card__body">
        <span className="instr-card__kind">📄 Статья</span>
        <h3 className="instr-card__title">{article.title}</h3>
        <PlatformTags items={article.platforms} />
      </div>
    </Link>
  );
}

function VideoCard({ video }: { video: HelpVideo }) {
  const hasEmbed = !!video.video_file || !!video.video_url;
  return (
    <div className="instr-card">
      {hasEmbed ? (
        <div className="instr-card__embed">
          {video.video_file ? (
            <video controls preload="metadata">
              <source src={video.video_file} type="video/mp4" />
            </video>
          ) : video.video_url ? (
            <iframe
              src={toEmbedUrl(video.video_url)}
              title={video.title}
              allowFullScreen
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            />
          ) : null}
        </div>
      ) : (
        <div className="instr-card__cover instr-card__cover--stripes">
          <div className="instr-card__cover-play">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <polygon points="6 4 20 12 6 20" />
            </svg>
          </div>
        </div>
      )}
      <div className="instr-card__body">
        <span className="instr-card__kind">▶ Видео</span>
        <h3 className="instr-card__title">{video.title}</h3>
        <PlatformTags items={video.platforms} />
        {video.description && (
          <div className="instr-card__description">
            <ReactMarkdown>{video.description}</ReactMarkdown>
          </div>
        )}
        {video.snippets.length > 0 && (
          <div className="instr-card__snippets">
            {video.snippets.map((s) => (
              <SnippetBlock key={s.id} snippet={s} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function Instructions() {
  const [items, setItems] = useState<InstructionsItem[]>([]);
  const [platform, setPlatform] = useState("");
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    setError("");
    setItems([]);
    setLoading(true);
    Promise.all([
      fetchArticles(platform || undefined),
      fetchVideos(platform || undefined),
    ])
      .then(([articles, videos]) => {
        const merged: InstructionsItem[] = [
          ...articles.map<InstructionsItem>((a) => ({ kind: "article", ...a })),
          ...videos.map<InstructionsItem>((v) => ({ kind: "video", ...v })),
        ];
        if (current) setItems(merged);
      })
      .catch(err => {
        if (current) setError(err.response?.status === 403
          ? "Материалы недоступны."
          : "Не удалось загрузить библиотеку.");
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [platform]);

  return (
    <div>
      <div className="page-title">
        <h2>Библиотека</h2>
        <span className="page-title__hint">Как попасть в офис и пользоваться общими зонами</span>
      </div>

      <div className="instr__filters">
        {PLATFORMS.map((p) => (
          <button
            key={p.value}
            type="button"
            className={`chip${platform === p.value ? " chip--active" : ""}`}
            onClick={() => setPlatform(p.value)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="instr__grid">
        {items.map((item) =>
          item.kind === "article" ? (
            <ArticleCard key={`a-${item.id}`} article={item} />
          ) : (
            <VideoCard key={`v-${item.id}`} video={item} />
          )
        )}
        {loading && <p>Загружаем материалы…</p>}
        {error && <p role="alert">{error} <Link to="/">Мои пропуска</Link></p>}
        {!loading && !error && items.length === 0 && (
          <p className="instr__empty">Материалов пока нет</p>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import NewsCard from "./NewsCard";
import { fetchNews } from "../../api/news";
import { Loader } from "../../components/Loader";
import type { NewsPreview } from "../../types";
import "./style.css";

export default function News() {
  const [items, setItems] = useState<NewsPreview[] | null>(null);

  useEffect(() => {
    fetchNews().then(setItems).catch(() => setItems([]));
  }, []);

  if (items === null) return <div className="page-loading"><Loader label="Загрузка" /></div>;

  return (
    <div>
      <div className="page-title">
        <h2>Новости</h2>
        <span className="page-title__hint">
          Встречи резидентов и объявления коворкинга
        </span>
      </div>

      {items.length === 0 ? (
        <p className="news__empty">Новостей пока нет</p>
      ) : (
        <div className="news__list">
          {items.map((item) => <NewsCard key={item.id} item={item} />)}
        </div>
      )}
    </div>
  );
}

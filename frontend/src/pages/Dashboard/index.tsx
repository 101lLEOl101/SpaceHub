import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchSubscriptions } from "../../api/subscriptions";
import PassWallet from "./PassWallet";
import NewsCard from "../News/NewsCard";
import { fetchNews } from "../../api/news";
import { Loader } from "../../components/Loader";
import { useAuth } from "../../store/auth";
import type { NewsPreview, Subscription } from "../../types";
import "./style.css";

export default function Dashboard() {
  const { user } = useAuth();
  const [subs, setSubs] = useState<Subscription[] | null>(null);
  const [news, setNews] = useState<NewsPreview[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const load = () => fetchSubscriptions()
      .then(data => { if (active) { setSubs(data); setFailed(false); } })
      .catch(() => { if (active) setFailed(true); });
    void load();
    const timer = window.setInterval(load, 60000);
    fetchNews().then(items => { if (active) setNews(items.slice(0, 3)); }).catch(() => {});
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  if (failed) return <p role="alert">Не удалось загрузить абонементы. Обновите страницу.</p>;
  if (!subs) return <Loader />;

  return (
    <div className="resident">
      <h1>Мои пропуска</h1>
      {!subs.length && <section className="resident__cover">
        {user?.is_staff ? <><h2>Кабинет администратора</h2><Link className="btn" to="/manage">Управление коворкингом →</Link></> :
          <p>Действующих абонементов нет. Обратитесь к администратору коворкинга.</p>}
      </section>}
      {subs.length > 0 && <PassWallet subscriptions={subs} />}
      {news.length > 0 && (
        <div className="resident__row"><h2>Новости</h2><Link to="/news">Все новости →</Link></div>
      )}
      {news.map(item => <NewsCard key={item.id} item={item} compact />)}
    </div>
  );
}

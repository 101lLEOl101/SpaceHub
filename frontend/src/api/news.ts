import api from "./client";
import type { News, NewsPreview } from "../types";

export async function fetchNews() {
  const { data } = await api.get<NewsPreview[]>("/news/");
  return data;
}

export async function fetchNewsItem(slug: string) {
  const { data } = await api.get<News>(`/news/${slug}/`);
  return data;
}

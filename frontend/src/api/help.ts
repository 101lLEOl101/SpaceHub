import api from "./client";
import type { HelpVideo, HelpArticlePreview, HelpArticle } from "../types";

export async function fetchVideos(platform?: string) {
  const params = platform ? { platform } : {};
  const { data } = await api.get<HelpVideo[]>("/help/videos/", { params });
  return data;
}

export async function fetchArticles(platform?: string) {
  const params = platform ? { platform } : {};
  const { data } = await api.get<HelpArticlePreview[]>("/help/articles/", { params });
  return data;
}

export async function fetchArticle(slug: string) {
  const { data } = await api.get<HelpArticle>(`/help/articles/${slug}/`);
  return data;
}

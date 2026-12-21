export type Platform = "rooms" | "quiet" | "guests" | "exit" | "arrival";

export interface User {
  id: number;
  username: string;
  email: string | null;
  telegram_id: number | null;
  platforms: Platform[];
  date_joined: string;
  has_password: boolean;
  has_google: boolean;
  telegram_link_url: string | null;
  is_staff?: boolean;
}

export interface LinkedArticle {
  id: number;
  title: string;
  slug: string;
}

export interface LinkedVideo {
  id: number;
  title: string;
  video_url: string;
}

interface PassBase {
  sites: string[];
  readers: { name: string; site: string; online: boolean }[];
  enabled: boolean;
  inside: boolean;
  minutes: number | null;
  id: number;
  name: string;
  description: string;
  linked_articles: LinkedArticle[];
  linked_videos: LinkedVideo[];
  is_active: boolean;
  created_at: string;
}

export interface MobilePass extends PassBase {
  type: "mobile";
  zone_names: string[];
}

export interface CardPass extends PassBase {
  type: "rfid";
  zone_name: string | null;
  last_four: string | null;
}

export type Pass = MobilePass | CardPass;

export interface SubscriptionProtocol {
  type: "mobile" | "rfid";
  level: string | null;
}

export interface Subscription {
  hours: number;
  id: number;
  name: string;
  plan: string | null;
  expires_at: string | null;
  is_active: boolean;
  protocols: SubscriptionProtocol[];
  used_minutes: number | null;
  available: boolean;
  passes: Pass[];
}

export interface HelpVideoSnippet {
  id: number;
  label: string;
  text: string;
  url: string;
  order: number;
}

export interface HelpVideo {
  id: number;
  title: string;
  description: string;
  video_url: string;
  video_file: string | null;
  platforms: string[];
  snippets: HelpVideoSnippet[];
}

export interface HelpArticleImage {
  id: number;
  image: string;
  caption: string;
  order: number;
}

export interface HelpArticlePreview {
  id: number;
  title: string;
  slug: string;
  platforms: string[];
  preview_image: HelpArticleImage | null;
}

export interface HelpArticle {
  id: number;
  title: string;
  slug: string;
  content: string;
  platforms: string[];
  images: HelpArticleImage[];
  created_at: string;
}


export type InstructionsItem =
  | ({ kind: "article" } & HelpArticlePreview)
  | ({ kind: "video" } & HelpVideo);

export interface NewsImage {
  id: number;
  image: string;
  caption: string;
  order: number;
}

export interface NewsPreview {
  id: number;
  title: string;
  slug: string;
  cover_image: string | null;
  created_at: string;
}

export interface News {
  id: number;
  title: string;
  slug: string;
  content: string;
  cover_image: string | null;
  images: NewsImage[];
  created_at: string;
}

export type LocalizedText = Record<string, string>;

export type InstallButtonType = "external" | "passes" | "copyButton";

export interface InstallButton {
  link: string;
  text: LocalizedText;
  type: InstallButtonType;
  svgIconKey?: string;
}

export interface InstallBlock {
  title: LocalizedText;
  description: LocalizedText;
  svgIconKey?: string;
  svgIconColor?: string;
  buttons: InstallButton[];
}

export interface InstallApp {
  name: string;
  featured: boolean;
  svgIconKey?: string;
  blocks: InstallBlock[];
}

export interface InstallPlatform {
  displayName: LocalizedText;
  svgIconKey?: string;
  apps: InstallApp[];
}

export interface InstallProtocolConfig {
  name: string;
  order?: number;
  platforms: Record<string, InstallPlatform>;
}

export interface InstallConfig {
  version?: string;
  locales?: string[];
  brandingSettings?: { title?: string; logoUrl?: string; supportUrl?: string };
  baseSettings?: { metaTitle?: string; metaDescription?: string };
  svgLibrary?: Record<string, string>;

  protocols?: Record<string, InstallProtocolConfig>;
}


import api from "../client";

export type RealtimeTopic =
  | "users"
  | "subscriptions"
  | "passes"
  | "invites"
  | "plans"
  | "zones"
  | "acs"
  | "monitoring";


export type RealtimeEvent = RealtimeTopic[] | "*";
export type RealtimeStatus = "off" | "connecting" | "live";

type Listener = (ev: RealtimeEvent) => void;
type StatusListener = (s: RealtimeStatus) => void;

const MAX_DELAY_MS = 30_000;

class ManageRealtime {
  status: RealtimeStatus = "off";
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<StatusListener>();
  private retry = 0;
  private timer: number | undefined;
  private active = false;
  private everConnected = false;

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    if (this.listeners.size === 1) this.start();
    return () => {
      this.listeners.delete(l);
      if (this.listeners.size === 0) this.stop();
    };
  }

  onStatus(l: StatusListener): () => void {
    this.statusListeners.add(l);
    return () => {
      this.statusListeners.delete(l);
    };
  }

  private setStatus(s: RealtimeStatus) {
    if (this.status === s) return;
    this.status = s;
    this.statusListeners.forEach((l) => l(s));
  }

  private emit(ev: RealtimeEvent) {
    this.listeners.forEach((l) => l(ev));
  }

  private start() {

    if (import.meta.env.MODE === "test" || typeof WebSocket === "undefined") return;
    this.active = true;
    void this.connect();
  }

  private stop() {
    this.active = false;
    window.clearTimeout(this.timer);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.setStatus("off");
  }

  private async connect() {
    if (!this.active || this.ws) return;
    this.setStatus("connecting");
    let ticket: string;
    try {
      ticket = (await api.post<{ ticket: string }>("/realtime/manage/ticket/")).data.ticket;
    } catch {
      this.scheduleReconnect();
      return;
    }
    if (!this.active || this.ws) return;
    const proto = window.location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(
      `${proto}://${window.location.host}/api/ws/manage/?ticket=${encodeURIComponent(ticket)}`,
    );
    this.ws = ws;
    ws.onmessage = (e) => {
      let msg: { type?: string; topics?: RealtimeTopic[] };
      try {
        msg = JSON.parse(e.data as string);
      } catch {
        return;
      }
      if (msg.type === "hello") {
        this.retry = 0;
        this.setStatus("live");

        if (this.everConnected) this.emit("*");
        this.everConnected = true;
      } else if (msg.type === "changed" && Array.isArray(msg.topics)) {
        this.emit(msg.topics);
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return; // закрыли сами (stop)
      this.ws = null;
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    if (!this.active) return;
    this.setStatus("off");
    const delay = Math.min(MAX_DELAY_MS, 1000 * 2 ** this.retry) + Math.random() * 500;
    this.retry = Math.min(this.retry + 1, 10);
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.connect(), delay);
  }
}

export const manageRealtime = new ManageRealtime();

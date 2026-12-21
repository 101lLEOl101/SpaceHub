
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader } from "../../../components/Loader";
import { sanitizeSvg } from "../../../utils/sanitize";
import {
  iconsApi, protocolsApi, platformsApi, appsApi, blocksApi, buttonsApi, settingsApi,
  PLATFORM_KEYS, buttonTypes,
  type AdminIcon, type AdminProtocol, type AdminPlatform, type AdminApp, type AdminBlock,
  type AdminButton, type AdminSettings,
} from "../../../api/manage/install";
import { Select } from "../../../components/manage/Select";
import { useConfirm, type ConfirmRequest } from "../../../components/manage/ConfirmDialog";
import { Drawer, Field, Switch } from "../../../components/manage/ui";
import "./style.css";

const byOrder = <T extends { order: number }>(a: T[]) => [...a].sort((x, y) => x.order - y.order);

function mergeById<T extends { id: number }>(all: T[], updated: T[]): T[] {
  const m = new Map(updated.map((u) => [u.id, u]));
  return all.map((x) => m.get(x.id) ?? x);
}


function reorder<T extends { id: number; order: number }>(
  group: T[], id: number, dir: "up" | "down",
): { next: T[]; ids: number[] } | null {
  const ord = byOrder(group);
  const i = ord.findIndex((x) => x.id === id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ord.length) return null;
  [ord[i], ord[j]] = [ord[j], ord[i]];
  const next = ord.map((x, k) => ({ ...x, order: k }));
  return { next, ids: next.map((x) => x.id) };
}

const platformLabel = (key: string) => PLATFORM_KEYS.find((k) => k.key === key)?.label ?? key;


const STEP_COLORS = ["violet", "cyan", "teal", "limegreen", "orange", "crimson"];


function AutoField({ label, value, onSave, textarea, placeholder, mono, wide }: {
  label: string; value: string; onSave: (v: string) => void;
  textarea?: boolean; placeholder?: string; mono?: boolean; wide?: boolean;
}) {
  const last = useRef(value ?? "");
  const commit = (v: string) => {
    if (v !== last.current) { last.current = v; onSave(v); }
  };
  const cls = `input${mono ? " mono" : ""}`;
  return (
    <Field label={label} wide={wide}>
      {(id) =>
        textarea ? (
          <textarea id={id} className={cls} defaultValue={value} placeholder={placeholder} rows={3}
            onBlur={(e) => commit(e.currentTarget.value)} />
        ) : (
          <input id={id} className={cls} defaultValue={value} placeholder={placeholder}
            onBlur={(e) => commit(e.currentTarget.value)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        )
      }
    </Field>
  );
}

function IconGlyph({ icon, color, className = "ie-glyph" }: {
  icon: AdminIcon | undefined; color?: string; className?: string;
}) {
  if (!icon) return <span className={`${className} ${className}--empty`} aria-hidden="true" />;
  return (
    <span className={className} style={color ? { color } : undefined} aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: sanitizeSvg(icon.svg) }} />
  );
}

function IconPick({ icons, value, onChange, label = "Иконка" }: {
  icons: AdminIcon[]; value: number | null; onChange: (v: number | null) => void; label?: string;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <div className="ie-iconpick">
          <Select
            id={id}
            value={value != null ? String(value) : ""}
            onChange={(v) => onChange(v ? Number(v) : null)}
            options={[
              { value: "", label: "— нет —", icon: <span className="sel__icon--empty" /> },
              ...icons.map((ic) => ({
                value: String(ic.id), label: ic.name,
                icon: <IconGlyph icon={ic} className="ie-optglyph" />,
              })),
            ]}
          />
        </div>
      )}
    </Field>
  );
}

const arrow = (d: string) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

function MoveBtns({ onUp, onDown, first, last, what, horizontal }: {
  onUp: () => void; onDown: () => void; first?: boolean; last?: boolean; what: string;
  horizontal?: boolean;
}) {
  return (
    <span className="ie-move">
      <button type="button" className="icon-btn" title={`${what}: ${horizontal ? "левее" : "выше"}`}
        aria-label={`${what}: ${horizontal ? "левее" : "выше"}`} disabled={first}
        onClick={(e) => { e.stopPropagation(); onUp(); }}>
        {arrow(horizontal ? "M10 3 5 8l5 5" : "M3 10l5-5 5 5")}
      </button>
      <button type="button" className="icon-btn" title={`${what}: ${horizontal ? "правее" : "ниже"}`}
        aria-label={`${what}: ${horizontal ? "правее" : "ниже"}`} disabled={last}
        onClick={(e) => { e.stopPropagation(); onDown(); }}>
        {arrow(horizontal ? "M6 3l5 5-5 5" : "M3 6l5 5 5-5")}
      </button>
    </span>
  );
}

function TrashBtn({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" className="icon-btn icon-btn--danger" title={label} aria-label={label}
      onClick={(e) => { e.stopPropagation(); onClick(); }}>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.6 6.5v4.5M9.4 6.5v4.5" />
      </svg>
    </button>
  );
}

type SaveState = "idle" | "saving" | "saved" | "error";


export default function InstallEditor() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [icons, setIcons] = useState<AdminIcon[]>([]);
  const [protocols, setProtocols] = useState<AdminProtocol[]>([]);
  const [platforms, setPlatforms] = useState<AdminPlatform[]>([]);
  const [apps, setApps] = useState<AdminApp[]>([]);
  const [blocks, setBlocks] = useState<AdminBlock[]>([]);
  const [buttons, setButtons] = useState<AdminButton[]>([]);
  const [settings, setSettings] = useState<AdminSettings | null>(null);

  const [selProtocol, setSelProtocol] = useState<number | null>(null);
  const [selPlatform, setSelPlatform] = useState<number | null>(null);
  const [selApp, setSelApp] = useState<number | null>(null);
  const [drawer, setDrawer] = useState<"none" | "settings" | "icons" | "protocol">("none");

  const [save, setSave] = useState<SaveState>("idle");
  const pending = useRef(0);
  const { ask, dialog } = useConfirm();

  useEffect(() => {
    Promise.all([
      iconsApi.list(), protocolsApi.list(), platformsApi.list(), appsApi.list(),
      blocksApi.list(), buttonsApi.list(), settingsApi.get(),
    ])
      .then(([ic, pr, pl, ap, bl, bt, st]) => {
        setIcons(ic); setProtocols(pr); setPlatforms(pl); setApps(ap);
        setBlocks(bl); setButtons(bt); setSettings(st);
        const firstProto = byOrder(pr)[0]?.id ?? null;
        setSelProtocol(firstProto);
        setSelPlatform(byOrder(pl.filter((p) => p.protocol === firstProto))[0]?.id ?? null);
      })
      .catch(() => setLoadError("Не удалось загрузить данные"))
      .finally(() => setLoading(false));
  }, []);


  const run = (p: Promise<unknown>) => {
    pending.current += 1;
    setSave("saving");
    p.then(
      () => {
        pending.current -= 1;
        if (pending.current === 0) setSave((s) => (s === "error" ? s : "saved"));
      },
      () => {
        pending.current -= 1;
        setSave("error");
      },
    );
  };

  if (loading) return <div className="page-loading"><Loader label="Загрузка" /></div>;

  const platformApps = (pid: number) => byOrder(apps.filter((a) => a.platform === pid));
  const appBlocks = (aid: number) => byOrder(blocks.filter((b) => b.app === aid));
  const blockButtons = (bid: number) => byOrder(buttons.filter((b) => b.block === bid));
  const iconById = (id: number | null) => (id == null ? undefined : icons.find((i) => i.id === id));

  const protocol = protocols.find((p) => p.id === selProtocol) ?? null;
  const protoPlatforms = byOrder(platforms.filter((p) => p.protocol === selProtocol));

  const switchProtocol = (id: number) => {
    setSelProtocol(id);
    setSelPlatform(byOrder(platforms.filter((p) => p.protocol === id))[0]?.id ?? null);
    setSelApp(null);
  };
  const addProtocol = (code: string, name: string) =>
    protocolsApi.create({ code, name, order: protocols.length, is_active: true })
      .then((p) => { setProtocols((s) => [...s, p]); switchProtocol(p.id); });

  const usedKeys = new Set(protoPlatforms.map((p) => p.key));
  const freeKeys = PLATFORM_KEYS.filter((k) => !usedKeys.has(k.key));

  const addPlatform = (key: string) => {
    if (!selProtocol) return;
    const label = platformLabel(key);
    run(platformsApi.create({
      protocol: selProtocol, key, display_name_ru: label, display_name_en: label,
      order: protoPlatforms.length, is_active: true,
    }).then((p) => { setPlatforms((s) => [...s, p]); setSelPlatform(p.id); setSelApp(null); }));
  };
  const patchPlatform = (id: number, d: Partial<AdminPlatform>) => {
    setPlatforms((s) => s.map((p) => (p.id === id ? { ...p, ...d } : p)));
    run(platformsApi.update(id, d).then((p) => setPlatforms((s) => mergeById(s, [p]))));
  };
  const delPlatform = (p: AdminPlatform) => {
    const appIds = apps.filter((a) => a.platform === p.id).map((a) => a.id);
    const blkIds = blocks.filter((b) => appIds.includes(b.app)).map((b) => b.id);
    ask({
      title: `Удалить категорию «${p.display_name_ru || platformLabel(p.key)}»?`,
      body: <p>Вместе с ней удалятся инструкции ({appIds.length}), их шаги и кнопки. Отменить нельзя.</p>,
      action: () => platformsApi.remove(p.id).then(() => {
        setButtons((s) => s.filter((b) => !blkIds.includes(b.block)));
        setBlocks((s) => s.filter((b) => !appIds.includes(b.app)));
        setApps((s) => s.filter((a) => a.platform !== p.id));
        setPlatforms((s) => s.filter((x) => x.id !== p.id));
        setSelPlatform((cur) => (cur === p.id ? null : cur));
      }),
    });
  };
  const movePlatform = (id: number, dir: "up" | "down") => {
    const r = reorder(protoPlatforms, id, dir);
    if (!r) return;
    setPlatforms((s) => mergeById(s, r.next));
    run(platformsApi.reorder(r.ids));
  };

  const addApp = (pid: number) => {
    run(appsApi.create({
      platform: pid, name: "Новая инструкция", featured: false,
      order: platformApps(pid).length, is_active: true,
    }).then((a) => { setApps((s) => [...s, a]); setSelApp(a.id); }));
  };
  const patchApp = (id: number, d: Partial<AdminApp>) => {
    setApps((s) => s.map((a) => (a.id === id ? { ...a, ...d } : a)));
    run(appsApi.update(id, d).then((a) => setApps((s) => mergeById(s, [a]))));
  };
  const delApp = (a: AdminApp) => {
    const blkIds = blocks.filter((b) => b.app === a.id).map((b) => b.id);
    ask({
      title: `Удалить инструкцию «${a.name}»?`,
      body: <p>Вместе с ним удалятся его шаги ({blkIds.length}) и кнопки. Отменить нельзя.</p>,
      action: () => appsApi.remove(a.id).then(() => {
        setButtons((s) => s.filter((b) => !blkIds.includes(b.block)));
        setBlocks((s) => s.filter((b) => b.app !== a.id));
        setApps((s) => s.filter((x) => x.id !== a.id));
        setSelApp(null);
      }),
    });
  };
  const moveApp = (pid: number, id: number, dir: "up" | "down") => {
    const r = reorder(platformApps(pid), id, dir);
    if (!r) return;
    setApps((s) => mergeById(s, r.next));
    run(appsApi.reorder(r.ids));
  };

  const addBlock = (aid: number) =>
    blocksApi.create({ app: aid, title_ru: "Новый шаг", order: appBlocks(aid).length })
      .then((b) => { setBlocks((s) => [...s, b]); return b; });
  const patchBlock = (id: number, d: Partial<AdminBlock>) => {
    setBlocks((s) => s.map((b) => (b.id === id ? { ...b, ...d } : b)));
    run(blocksApi.update(id, d).then((b) => setBlocks((s) => mergeById(s, [b]))));
  };
  const delBlock = (b: AdminBlock) =>
    ask({
      title: `Удалить шаг «${b.title_ru || b.title_en || "без названия"}»?`,
      body: <p>Вместе с ним удалятся его кнопки. Отменить нельзя.</p>,
      action: () => blocksApi.remove(b.id).then(() => {
        setButtons((s) => s.filter((x) => x.block !== b.id));
        setBlocks((s) => s.filter((x) => x.id !== b.id));
      }),
    });
  const moveBlock = (aid: number, id: number, dir: "up" | "down") => {
    const r = reorder(appBlocks(aid), id, dir);
    if (!r) return;
    setBlocks((s) => mergeById(s, r.next));
    run(blocksApi.reorder(r.ids));
  };

  const addButton = (bid: number) => {
    run(buttonsApi.create({
      block: bid, text_ru: "Кнопка", type: "external", link: "",
      order: blockButtons(bid).length,
    }).then((b) => setButtons((s) => [...s, b])));
  };
  const patchButton = (id: number, d: Partial<AdminButton>) => {
    setButtons((s) => s.map((b) => (b.id === id ? { ...b, ...d } : b)));
    run(buttonsApi.update(id, d).then((b) => setButtons((s) => mergeById(s, [b]))));
  };
  const delButton = (b: AdminButton) =>
    ask({
      title: `Удалить кнопку «${b.text_ru || b.text_en || "без текста"}»?`,
      action: () => buttonsApi.remove(b.id).then(() =>
        setButtons((s) => s.filter((x) => x.id !== b.id))),
    });
  const moveButton = (bid: number, id: number, dir: "up" | "down") => {
    const r = reorder(blockButtons(bid), id, dir);
    if (!r) return;
    setButtons((s) => mergeById(s, r.next));
    run(buttonsApi.reorder(r.ids));
  };

  const addIcon = (name: string, svg: string) =>
    iconsApi.create({ name, svg }).then((ic) => setIcons((s) => [...s, ic]));
  const delIcon = (ic: AdminIcon): ConfirmRequest => ({
    title: `Удалить иконку «${ic.name}»?`,
    body: <p>Категории, инструкции, шаги и кнопки с этой иконкой останутся без иконки.</p>,
    action: () => iconsApi.remove(ic.id).then(() => {
      setIcons((s) => s.filter((i) => i.id !== ic.id));
      const clr = <T extends { icon: number | null }>(x: T) => (x.icon === ic.id ? { ...x, icon: null } : x);
      setPlatforms((s) => s.map(clr));
      setApps((s) => s.map(clr));
      setBlocks((s) => s.map(clr));
      setButtons((s) => s.map(clr));
    }),
  });

  const patchSettings = (d: Partial<AdminSettings>) =>
    run(settingsApi.save(d).then((st) => setSettings(st)));

  const platform = protoPlatforms.find((p) => p.id === selPlatform) ?? null;
  const pApps = platform ? platformApps(platform.id) : [];
  const app = pApps.find((a) => a.id === selApp) ?? pApps[0] ?? null;

  const saveNote: Record<SaveState, ReactNode> = {
    idle: "правки сохраняются сразу",
    saving: "Сохраняю…",
    saved: "✓ Сохранено",
    error: (
      <button type="button" className="ie-save__err" onClick={() => setSave("idle")}>
        Ошибка сохранения — обновите страницу
      </button>
    ),
  };

  return (
    <div className="ie">
      <div className="admin-title">
        <h2>Инструкции</h2>
        <span className={`admin-title__hint ie-save ie-save--${save}`} role="status">
          {saveNote[save]}
        </span>
        <div className="admin-title__actions">
          <button type="button" className="btn btn--ghost btn--small" onClick={() => setDrawer("icons")}>
            Иконки · {icons.length}
          </button>
          <button type="button" className="btn btn--ghost btn--small" onClick={() => setDrawer("settings")}>
            Настройки
          </button>
          <a href="/" target="_blank" rel="noreferrer" className="btn btn--small">
            Мои пропуска ↗
          </a>
        </div>
      </div>

      {loadError && <div className="msg msg--err">{loadError}</div>}


      <p className="field__hint" style={{marginBottom: 14}}>
        Подсказка появляется в окне пропуска. Для QR используется mobile, для карты RFID — rfid.
        До входа показывается раздел arrival, во время визита — exit.
      </p>
      <div className="ie-protos" role="tablist" aria-label="Способ входа">
        {byOrder(protocols).map((p) => (
          <button key={p.id} type="button" role="tab" aria-selected={p.id === selProtocol}
            className={`ie-proto${p.id === selProtocol ? " ie-proto--active" : ""}`}
            onClick={() => switchProtocol(p.id)}>
            {p.name}
            {!p.is_active && <span className="ie-proto__off">выкл</span>}
          </button>
        ))}
        <button type="button" className="ie-proto ie-proto--add" onClick={() => setDrawer("protocol")}>
          + способ входа
        </button>
      </div>

      {!protocol ? (
        <div className="card ie-empty">Добавьте способ входа, чтобы начать.</div>
      ) : (
        <div className="ie-layout">

          <aside className="card ie-side">
            <div className="ie-side__head">
              <h3>Категории</h3>
              <span className="dim">{protoPlatforms.length}</span>
            </div>
            <nav className="ie-plist" aria-label="Категории">
              {protoPlatforms.map((p, i) => (
                <div key={p.id}
                  className={`ie-plist__row${p.id === selPlatform ? " ie-plist__row--active" : ""}${p.is_active ? "" : " ie-plist__row--off"}`}>
                  <button type="button" className="ie-plist__pick" aria-current={p.id === selPlatform}
                    onClick={() => { setSelPlatform(p.id); setSelApp(null); }}>
                    <IconGlyph icon={iconById(p.icon)} />
                    <span className="ie-plist__name">
                      {p.display_name_ru || platformLabel(p.key)}
                      <small>{platformApps(p.id).length} прил.{p.is_active ? "" : " · скрыта"}</small>
                    </span>
                  </button>
                  <MoveBtns what="Категория" first={i === 0} last={i === protoPlatforms.length - 1}
                    onUp={() => movePlatform(p.id, "up")} onDown={() => movePlatform(p.id, "down")} />
                </div>
              ))}
            </nav>
            {freeKeys.length > 0 && (
              <Select className="input ie-add-select" value="" placeholder="+ добавить категорию"
                aria-label="Добавить категорию"
                onChange={(v) => v && addPlatform(v)}
                options={freeKeys.map((k) => ({ value: k.key, label: k.label }))} />
            )}
          </aside>


          <div className="ie-main">
            {!platform ? (
              <div className="card ie-empty">Добавьте или выберите категорию.</div>
            ) : (
              <>
                <section className="card" key={`pl-${platform.id}`}>
                  <div className="card__head ie-plat-head">
                    <IconGlyph icon={iconById(platform.icon)} className="ie-glyph ie-glyph--lg" />
                    <div className="ie-plat-head__title">
                      <h3>
                        {platform.display_name_ru || platformLabel(platform.key)}
                        <span className="tag mono">{platform.key}</span>
                      </h3>
                      <p className="section__hint dim">Вкладка категории на странице инструкций</p>
                    </div>
                    <Switch checked={platform.is_active}
                      onChange={(v) => patchPlatform(platform.id, { is_active: v })}>
                      Показывать
                    </Switch>
                    <TrashBtn label="Удалить категорию" onClick={() => delPlatform(platform)} />
                  </div>
                  <div className="form-grid ie-grid-3">
                    <AutoField label="Название (RU)" value={platform.display_name_ru}
                      onSave={(v) => patchPlatform(platform.id, { display_name_ru: v })} />
                    <AutoField label="Название (EN)" value={platform.display_name_en}
                      onSave={(v) => patchPlatform(platform.id, { display_name_en: v })} />
                    <IconPick icons={icons} value={platform.icon}
                      onChange={(v) => patchPlatform(platform.id, { icon: v })} />
                  </div>
                </section>

                <section className="card ie-apps">
                  <div className="card__head">
                    <div>
                      <h3>Инструкции</h3>
                      <p className="section__hint dim">Звёздочка отмечает рекомендуемую инструкцию</p>
                    </div>
                  </div>
                  <div className="ie-tabs" role="tablist" aria-label="Инструкции">
                    {pApps.map((a) => (
                      <button key={a.id} type="button" role="tab" aria-selected={app?.id === a.id}
                        className={`ie-tab${app?.id === a.id ? " ie-tab--active" : ""}${a.is_active ? "" : " ie-tab--off"}`}
                        onClick={() => setSelApp(a.id)}>
                        <IconGlyph icon={iconById(a.icon)} className="ie-glyph ie-glyph--sm" />
                        {a.name || "(без названия)"}
                        {a.featured && <span className="ie-star" title="Рекомендуемое">★</span>}
                      </button>
                    ))}
                    <button type="button" className="ie-tab ie-tab--add" onClick={() => addApp(platform.id)}>
                      + инструкция
                    </button>
                  </div>

                  {!app ? (
                    <p className="dim ie-pad">У категории пока нет инструкций.</p>
                  ) : (
                    <AppPanel key={app.id} app={app} icons={icons} protoCode={protocol.code}
                      first={pApps[0]?.id === app.id} last={pApps[pApps.length - 1]?.id === app.id}
                      onPatch={(d) => patchApp(app.id, d)}
                      onDelete={() => delApp(app)}
                      onMove={(dir) => moveApp(platform.id, app.id, dir)}
                      blocks={appBlocks(app.id)}
                      blockButtons={blockButtons}
                      iconById={iconById}
                      onAddBlock={() => addBlock(app.id)}
                      run={run}
                      onPatchBlock={patchBlock}
                      onDeleteBlock={delBlock}
                      onMoveBlock={(id, dir) => moveBlock(app.id, id, dir)}
                      onAddButton={addButton}
                      onPatchButton={patchButton}
                      onDeleteButton={delButton}
                      onMoveButton={moveButton}
                    />
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      )}

      <SettingsDrawer open={drawer === "settings"} settings={settings}
        onClose={() => setDrawer("none")} onSave={patchSettings} />
      <IconsDrawer open={drawer === "icons"} icons={icons} onClose={() => setDrawer("none")}
        onAdd={addIcon} onDelete={(ic) => ask(delIcon(ic))} />
      <ProtocolDrawer open={drawer === "protocol"} onClose={() => setDrawer("none")}
        taken={protocols.map((p) => p.code)} onCreate={addProtocol} />
      {dialog}
    </div>
  );
}


function AppPanel(props: {
  app: AdminApp; icons: AdminIcon[]; protoCode: string; first: boolean; last: boolean;
  onPatch: (d: Partial<AdminApp>) => void; onDelete: () => void; onMove: (dir: "up" | "down") => void;
  blocks: AdminBlock[]; blockButtons: (bid: number) => AdminButton[];
  iconById: (id: number | null) => AdminIcon | undefined;
  onAddBlock: () => Promise<AdminBlock>;
  run: (p: Promise<unknown>) => void;
  onPatchBlock: (id: number, d: Partial<AdminBlock>) => void;
  onDeleteBlock: (b: AdminBlock) => void;
  onMoveBlock: (id: number, dir: "up" | "down") => void;
  onAddButton: (bid: number) => void;
  onPatchButton: (id: number, d: Partial<AdminButton>) => void;
  onDeleteButton: (b: AdminButton) => void;
  onMoveButton: (bid: number, id: number, dir: "up" | "down") => void;
}) {
  const { app, icons, blocks } = props;
  const [openStep, setOpenStep] = useState<number | null>(null);
  return (
    <div className="ie-app">
      <div className="ie-app__bar">
        <div className="form-grid ie-grid-2">
          <AutoField label="Название вкладки" value={app.name} onSave={(v) => props.onPatch({ name: v })} />
          <IconPick icons={icons} value={app.icon} onChange={(v) => props.onPatch({ icon: v })} />
        </div>
        <div className="ie-app__flags">
          <Switch checked={app.featured} onChange={(v) => props.onPatch({ featured: v })}>Рекомендуемое</Switch>
          <Switch checked={app.is_active} onChange={(v) => props.onPatch({ is_active: v })}>Показывать</Switch>
          <span className="ie-spacer" />
          <MoveBtns what="Инструкция" horizontal first={props.first} last={props.last}
            onUp={() => props.onMove("up")} onDown={() => props.onMove("down")} />
          <TrashBtn label="Удалить инструкцию" onClick={props.onDelete} />
        </div>
      </div>

      <div className="ie-steps__head">
        <h4>Шаги</h4>
        <span className="dim">{blocks.length ? `${blocks.length} · клик по шагу — редактировать` : "пока нет"}</span>
      </div>
      <ol className="ie-steps">
        {blocks.map((block, i) => (
          <StepCard key={block.id} n={i + 1} block={block} icons={icons} protoCode={props.protoCode}
            open={openStep === block.id}
            onToggle={() => setOpenStep((s) => (s === block.id ? null : block.id))}
            first={i === 0} last={i === blocks.length - 1}
            buttons={props.blockButtons(block.id)}
            iconById={props.iconById}
            onPatch={(d) => props.onPatchBlock(block.id, d)}
            onDelete={() => props.onDeleteBlock(block)}
            onMove={(dir) => props.onMoveBlock(block.id, dir)}
            onAddButton={() => props.onAddButton(block.id)}
            onPatchButton={props.onPatchButton}
            onDeleteButton={props.onDeleteButton}
            onMoveButton={(id, dir) => props.onMoveButton(block.id, id, dir)} />
        ))}
      </ol>
      <button type="button" className="ie-add"
        onClick={() => props.run(props.onAddBlock().then((b) => setOpenStep(b.id)))}>
        + шаг
      </button>
    </div>
  );
}


const BTN_TYPE_SHORT: Record<string, string> = {
  external: "ссылка", passes: "пропуска", copyButton: "копировать",
};

function StepCard(props: {
  n: number; block: AdminBlock; icons: AdminIcon[]; protoCode: string; buttons: AdminButton[];
  open: boolean; onToggle: () => void; first: boolean; last: boolean;
  iconById: (id: number | null) => AdminIcon | undefined;
  onPatch: (d: Partial<AdminBlock>) => void; onDelete: () => void; onMove: (dir: "up" | "down") => void;
  onAddButton: () => void;
  onPatchButton: (id: number, d: Partial<AdminButton>) => void;
  onDeleteButton: (b: AdminButton) => void;
  onMoveButton: (id: number, dir: "up" | "down") => void;
}) {
  const { block, icons, open } = props;
  const btnTypes = buttonTypes(props.protoCode);
  const icon = props.iconById(block.icon);
  const title = block.title_ru || block.title_en || "Без заголовка";
  return (
    <li className={`ie-step${open ? " ie-step--open" : ""}`}>
      <div className="ie-step__head" role="button" tabIndex={0} aria-expanded={open}
        onClick={props.onToggle}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); props.onToggle(); } }}>
        <span className="ie-step__badge" style={block.icon_color ? { color: block.icon_color } : undefined}>
          {icon ? <IconGlyph icon={icon} color={block.icon_color || undefined} /> : props.n}
        </span>
        <div className="ie-step__summary">
          <b>{props.n}. {title}</b>
          {!open && block.description_ru && <span className="ie-step__desc">{block.description_ru}</span>}
          {!open && props.buttons.length > 0 && (
            <span className="ie-step__btns">
              {props.buttons.map((b) => (
                <span key={b.id} className="ie-btnpill">
                  <IconGlyph icon={props.iconById(b.icon)} className="ie-glyph ie-glyph--xs" />
                  {b.text_ru || b.text_en || "кнопка"}
                  <em>{BTN_TYPE_SHORT[b.type] ?? b.type}</em>
                </span>
              ))}
            </span>
          )}
        </div>
        <span className="ie-step__tools">
          <MoveBtns what="Шаг" first={props.first} last={props.last}
            onUp={() => props.onMove("up")} onDown={() => props.onMove("down")} />
          <TrashBtn label="Удалить шаг" onClick={props.onDelete} />
          <span className="ie-chev" aria-hidden="true" />
        </span>
      </div>

      {open && (
        <div className="ie-step__body">
          <div className="form-grid ie-grid-2">
            <AutoField label="Заголовок (RU)" value={block.title_ru} onSave={(v) => props.onPatch({ title_ru: v })} />
            <AutoField label="Заголовок (EN)" value={block.title_en} onSave={(v) => props.onPatch({ title_en: v })} />
            <AutoField label="Описание (RU)" value={block.description_ru} textarea
              onSave={(v) => props.onPatch({ description_ru: v })} />
            <AutoField label="Описание (EN)" value={block.description_en} textarea
              onSave={(v) => props.onPatch({ description_en: v })} />
            <IconPick icons={icons} value={block.icon} onChange={(v) => props.onPatch({ icon: v })} />
            <ColorField value={block.icon_color} onSave={(v) => props.onPatch({ icon_color: v })} />
          </div>

          <div className="ie-btns">
            <div className="ie-steps__head">
              <h4>Кнопки</h4>
              <span className="dim">{props.buttons.length || "нет"}</span>
            </div>
            {props.buttons.map((btn, i) => (
              <div key={btn.id} className="ie-btn">
                <div className="form-grid ie-grid-btn">
                  <AutoField label="Текст (RU)" value={btn.text_ru}
                    onSave={(v) => props.onPatchButton(btn.id, { text_ru: v })} />
                  <AutoField label="Текст (EN)" value={btn.text_en}
                    onSave={(v) => props.onPatchButton(btn.id, { text_en: v })} />
                  <Field label="Тип">
                    {(id) => (
                      <Select id={id} value={btn.type}
                        onChange={(v) => props.onPatchButton(btn.id, { type: v as AdminButton["type"] })}
                        options={btnTypes} />
                    )}
                  </Field>
                  <IconPick icons={icons} value={btn.icon}
                    onChange={(v) => props.onPatchButton(btn.id, { icon: v })} />
                  <AutoField label="Ссылка / значение" value={btn.link} mono wide
                    placeholder="Ссылка или текст"
                    onSave={(v) => props.onPatchButton(btn.id, { link: v })} />
                </div>
                <span className="ie-btn__tools">
                  <MoveBtns what="Кнопка" first={i === 0} last={i === props.buttons.length - 1}
                    onUp={() => props.onMoveButton(btn.id, "up")} onDown={() => props.onMoveButton(btn.id, "down")} />
                  <TrashBtn label="Удалить кнопку" onClick={() => props.onDeleteButton(btn)} />
                </span>
              </div>
            ))}
            <button type="button" className="ie-add ie-add--sm" onClick={props.onAddButton}>+ кнопка</button>
          </div>
        </div>
      )}
    </li>
  );
}

function ColorField({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value ?? "");
  const commit = (next: string) => {
    setV(next);
    if (next !== (value ?? "")) onSave(next);
  };
  return (
    <Field label="Цвет иконки">
      {(id) => (
        <div className="ie-color">
          <span className="ie-color__swatch" style={{ background: v || "transparent" }} aria-hidden="true" />
          <input id={id} className="input" value={v} placeholder="violet / #8b5cf6"
            onChange={(e) => setV(e.target.value)}
            onBlur={(e) => commit(e.currentTarget.value.trim())}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
          <span className="ie-color__presets">
            {STEP_COLORS.map((c) => (
              <button key={c} type="button" title={c} aria-label={`Цвет ${c}`}
                className={`ie-color__preset${v === c ? " ie-color__preset--on" : ""}`}
                style={{ background: c }} onClick={() => commit(c)} />
            ))}
          </span>
        </div>
      )}
    </Field>
  );
}


function SettingsDrawer({ open, settings, onClose, onSave }: {
  open: boolean; settings: AdminSettings | null; onClose: () => void;
  onSave: (d: Partial<AdminSettings>) => void;
}) {
  return (
    <Drawer open={open} title="Настройки страницы" onClose={onClose}>
      {settings && (
        <div className="form-grid form-grid--one" key={settings.updated_at ?? "s"}>
          <AutoField label="Название бренда" value={settings.brand_title} onSave={(v) => onSave({ brand_title: v })} />
          <AutoField label="Ссылка поддержки" value={settings.brand_support_url}
            onSave={(v) => onSave({ brand_support_url: v })} />
          <AutoField label="Языки (через запятую)" value={settings.locales} onSave={(v) => onSave({ locales: v })} />
          <AutoField label="Заголовок вкладки (meta title)" value={settings.meta_title}
            onSave={(v) => onSave({ meta_title: v })} />
          <AutoField label="Описание (meta description)" value={settings.meta_description} textarea
            onSave={(v) => onSave({ meta_description: v })} />
          <AutoField label="Логотип (URL или data:)" value={settings.brand_logo_url} textarea mono
            onSave={(v) => onSave({ brand_logo_url: v })} />
          <p className="dim ie-note">Сохраняется при выходе из поля.</p>
        </div>
      )}
    </Drawer>
  );
}

function IconsDrawer({ open, icons, onClose, onAdd, onDelete }: {
  open: boolean; icons: AdminIcon[]; onClose: () => void;
  onAdd: (name: string, svg: string) => Promise<unknown>; onDelete: (ic: AdminIcon) => void;
}) {
  const [name, setName] = useState("");
  const [svg, setSvg] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = () => {
    if (!name.trim() || !svg.trim()) return;
    setBusy(true);
    setErr(null);
    onAdd(name.trim(), svg)
      .then(() => { setName(""); setSvg(""); })
      .catch(() => setErr("Не удалось добавить иконку"))
      .finally(() => setBusy(false));
  };
  const preview = svg.trim() ? sanitizeSvg(svg) : "";
  return (
    <Drawer open={open} title={`Иконки · ${icons.length}`} onClose={onClose}>
      <div className="ie-icons">
        {icons.map((ic) => (
          <div key={ic.id} className="ie-icon" title={ic.name}>
            <IconGlyph icon={ic} className="ie-glyph ie-glyph--lg" />
            <span className="ie-icon__name">{ic.name}</span>
            <TrashBtn label={`Удалить иконку ${ic.name}`} onClick={() => onDelete(ic)} />
          </div>
        ))}
        {icons.length === 0 && <p className="dim">Иконок пока нет.</p>}
      </div>
      <div className="acc ie-icon-add">
        <div className="acc__body">
          <h4>Новая иконка</h4>
          <div className="form-grid form-grid--one">
            <Field label="Имя">
              {(id) => <input id={id} className="input" placeholder="Первый визит" value={name}
                onChange={(e) => setName(e.target.value)} />}
            </Field>
            <Field label="SVG">
              {(id) => <textarea id={id} className="input mono" rows={4} placeholder="<svg …>…</svg>"
                value={svg} onChange={(e) => setSvg(e.target.value)} />}
            </Field>
          </div>
          <div className="ie-icon-add__foot">
            <span className="ie-glyph ie-glyph--lg" aria-label="Предпросмотр"
              dangerouslySetInnerHTML={{ __html: preview }} />
            {err && <span className="tone-red">{err}</span>}
            <span className="ie-spacer" />
            <button type="button" className="btn btn--small" disabled={busy || !name.trim() || !svg.trim()}
              onClick={submit}>
              Добавить
            </button>
          </div>
        </div>
      </div>
    </Drawer>
  );
}

function ProtocolDrawer({ open, onClose, onCreate, taken }: {
  open: boolean; onClose: () => void; onCreate: (code: string, name: string) => Promise<unknown>;
  taken: string[];
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const c = code.trim().toLowerCase();
  const invalid = !/^[a-z0-9_-]+$/.test(c);
  const dup = taken.includes(c);
  const submit = () => {
    if (invalid || dup) return;
    setBusy(true);
    setErr(null);
    onCreate(c, name.trim() || c)
      .then(() => { setCode(""); setName(""); onClose(); })
      .catch(() => setErr("Не удалось создать способ входа"))
      .finally(() => setBusy(false));
  };
  return (
    <Drawer open={open} title="Новый способ входа" onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={busy || invalid || dup} onClick={submit}>
            Создать
          </button>
          <button type="button" className="btn btn--ghost" onClick={onClose}>Отмена</button>
        </>
      }>
      {err && <div className="msg msg--err">{err}</div>}
      <div className="form-grid form-grid--one">
        <Field label="Код (латиницей)">
          {(id) => <input id={id} className="input mono" placeholder="напр. guest" value={code}
            onChange={(e) => setCode(e.target.value)} />}
        </Field>
        {c && invalid && <p className="tone-red ie-note">Только латиница, цифры, «-» и «_».</p>}
        {dup && <p className="tone-red ie-note">Такой способ входа уже есть.</p>}
        <Field label="Название">
          {(id) => <input id={id} className="input" placeholder={c || "напр. Гостевой пропуск"} value={name}
            onChange={(e) => setName(e.target.value)} />}
        </Field>
        <p className="dim ie-note">
          Типы кнопок у нового способа входа — общие: ссылка, мои пропуска, копирование.
        </p>
      </div>
    </Drawer>
  );
}

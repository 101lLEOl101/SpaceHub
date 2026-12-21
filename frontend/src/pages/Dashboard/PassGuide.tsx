import { useEffect, useState } from "react";
import { fetchInstallConfig } from "../../api/install";
import type { InstallConfig, Pass } from "../../types";
import { sanitizeSvg } from "../../utils/sanitize";

export default function PassGuide({ pass }: {pass: Pass}) {
  const [config, setConfig] = useState<InstallConfig>();
  useEffect(() => {
    let current = true;
    fetchInstallConfig().then(data => { if (current) setConfig(data); }).catch(() => {});
    return () => { current = false; };
  }, []);

  const step = pass.inside ? "exit" : "arrival";
  const apps = config?.protocols?.[pass.type]?.platforms[step]?.apps ?? [];
  const blocks = apps.flatMap(app => app.blocks);
  if (!blocks.length) {
    return <p>{pass.inside ? "Для выхода используйте тот же пропуск, которым вошли." :
      pass.type === "mobile" ? "Поднесите экран к сканеру на входе." :
        "Приложите физическую карту к считывателю. Карту можно получить на стойке."}</p>;
  }
  return <section className="pass-guide" aria-label={pass.inside ? "Выход" : "Вход"}>
    {blocks.map((block, i) => <article key={i}>
      {block.svgIconKey && <span dangerouslySetInnerHTML={{__html:
        sanitizeSvg(config?.svgLibrary?.[block.svgIconKey])}} />}
      <strong>{block.title.ru}</strong><p>{block.description.ru}</p>
      {block.buttons.map((b, k) => {
        if (b.type === "passes") return null;
        if (b.type === "copyButton") return <button className="btn btn--small" key={k}
          onClick={() => navigator.clipboard.writeText(b.link)}>{b.text.ru}</button>;
        return /^https?:\/\//i.test(b.link) && <a key={k} href={b.link} target="_blank" rel="noreferrer">{b.text.ru}</a>;
      })}
    </article>)}
  </section>;
}

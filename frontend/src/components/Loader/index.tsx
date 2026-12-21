export function Loader({ size = 48, label = "Загрузка", className = "" }: {
  size?: number | string;
  label?: string;
  className?: string;
}) {
  return (
    <div role="status" className={className} style={{ textAlign: "center" }}>
      <img src="/favicon.svg" width={size} height={size} alt="" />
      <div>{label}…</div>
    </div>
  );
}

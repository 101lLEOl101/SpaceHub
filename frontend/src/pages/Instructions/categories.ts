export const PLATFORMS = [
  { value: "", label: "Все" },
  { value: "exit", label: "Выход" },
  { value: "arrival", label: "Вход" },
  { value: "rooms", label: "Переговорные" },
  { value: "quiet", label: "Тихая зона" },
  { value: "guests", label: "Гости" },
];

export function categoryLabel(key: string) {
  return PLATFORMS.find(({ value }) => value === key)?.label ?? key;
}

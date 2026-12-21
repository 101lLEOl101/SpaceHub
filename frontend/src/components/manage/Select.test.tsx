import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Select } from "./Select";

const OPTS = [
  { value: "", label: "все" },
  { value: "1", label: "активные" },
  { value: "0", label: "не активные" },
];

function Harness({ onChange }: { onChange?: (v: string) => void }) {
  const [v, setV] = useState("");
  return (
    <Select
      aria-label="Статус"
      value={v}
      options={OPTS}
      onChange={(x) => {
        setV(x);
        onChange?.(x);
      }}
    />
  );
}

describe("Select", () => {
  it("клик открывает список, выбор меняет значение и закрывает", () => {
    const spy = vi.fn();
    render(<Harness onChange={spy} />);
    const btn = screen.getByRole("combobox", { name: "Статус" });
    expect(btn).toHaveTextContent("все");
    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("option", { name: "активные" }));
    expect(spy).toHaveBeenCalledWith("1");
    expect(btn).toHaveTextContent("активные");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("клавиатура: ↓ открывает, ↓↓ Enter выбирает, Esc закрывает без выбора", () => {
    const spy = vi.fn();
    render(<Harness onChange={spy} />);
    const btn = screen.getByRole("combobox");
    fireEvent.keyDown(btn, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(btn, { key: "ArrowDown" });
    fireEvent.keyDown(btn, { key: "ArrowDown" });
    fireEvent.keyDown(btn, { key: "Enter" });
    expect(spy).toHaveBeenCalledWith("0");

    fireEvent.keyDown(btn, { key: "Enter" });
    fireEvent.keyDown(btn, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("клик мимо закрывает; выбранный вариант помечен", () => {
    render(<Harness />);
    const btn = screen.getByRole("combobox");
    fireEvent.click(btn);
    expect(screen.getByRole("option", { name: "все" })).toHaveAttribute("aria-selected", "true");
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("placeholder, когда значения нет среди вариантов (селект-действие)", () => {
    const spy = vi.fn();
    render(
      <Select value="" placeholder="+ добавить группу…" options={[{ value: "7", label: "DE" }]} onChange={spy} />,
    );
    const btn = screen.getByRole("combobox");
    expect(btn).toHaveTextContent("+ добавить группу…");
    fireEvent.click(btn);
    fireEvent.click(screen.getByRole("option", { name: "DE" }));
    expect(spy).toHaveBeenCalledWith("7");
  });

  it("иконка варианта видна в списке и на кнопке", () => {
    render(
      <Select
        aria-label="Иконка"
        value="tv"
        onChange={() => {}}
        options={[
          { value: "", label: "— нет —" },
          { value: "tv", label: "TV", icon: <svg data-testid="ico-tv" /> },
        ]}
      />,
    );
    const btn = screen.getByRole("combobox", { name: "Иконка" });
    expect(btn.querySelector("[data-testid='ico-tv']")).not.toBeNull();
    fireEvent.click(btn);
    const opt = screen.getByRole("option", { name: "TV" });
    expect(opt.querySelector("[data-testid='ico-tv']")).not.toBeNull();
  });
});

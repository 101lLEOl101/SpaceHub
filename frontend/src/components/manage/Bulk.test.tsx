import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { DataTable } from "./ui";
import { BulkBar, plural, useBulkDialog, useSelection, failedIds, type BulkResult } from "./Bulk";

const ROWS = [
  { id: 1, name: "Альфа" },
  { id: 2, name: "Бета" },
  { id: 3, name: "Гамма" },
];

function Harness({ call }: { call: () => Promise<BulkResult> }) {
  const sel = useSelection<number>();
  const { run, dialog } = useBulkDialog();
  return (
    <div className="admin">
      <DataTable
        columns={[{ key: "name", label: "Имя", render: (r) => r.name }]}
        rows={ROWS}
        rowKey={(r) => r.id}
        selection={sel}
      />
      <BulkBar sel={sel}>
        <button
          type="button"
          onClick={() =>
            run({
              title: "Выключить?",
              confirmLabel: "Выключить",
              call,
              onDone: (r) => sel.keepOnly(failedIds(r) as number[]),
            })
          }
        >
          Выключить
        </button>
      </BulkBar>
      {dialog}
    </div>
  );
}

describe("массовые действия", () => {
  it("галочка в шапке выделяет страницу, панель показывает счётчик", () => {
    render(<Harness call={vi.fn()} />);
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Выбрать все на странице"));
    expect(screen.getByRole("toolbar")).toHaveTextContent("Выбрано 3");
    fireEvent.click(screen.getAllByLabelText("Выбрать строку")[0]);
    expect(screen.getByRole("toolbar")).toHaveTextContent("Выбрано 2");
    expect(
      (screen.getByLabelText("Выбрать все на странице") as HTMLInputElement).indeterminate,
    ).toBe(true);
    fireEvent.click(screen.getByText("Снять выделение"));
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
  });

  it("частичный сбой: окно показывает причины, выбранными остаются неудавшиеся", async () => {
    const call = vi.fn().mockResolvedValue({
      done: [1, 3],
      failed: [{ id: 2, name: "Бета", error: "панель не ответила" }],
    });
    render(<Harness call={call} />);
    fireEvent.click(screen.getByLabelText("Выбрать все на странице"));
    fireEvent.click(screen.getByText("Выключить", { selector: ".bulk-bar button" }));
    const dlg = screen.getByRole("alertdialog");
    fireEvent.click(within(dlg).getByText("Выключить"));
    await waitFor(() => expect(within(dlg).getByText("панель не ответила")).toBeInTheDocument());
    expect(dlg).toHaveTextContent("Сделано: 2");
    expect(screen.getByRole("toolbar")).toHaveTextContent("Выбрано 1");
    fireEvent.click(within(dlg).getByText("Закрыть"));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("полный успех закрывает окно и снимает выделение", async () => {
    const call = vi.fn().mockResolvedValue({ done: [1, 2, 3], failed: [] });
    render(<Harness call={call} />);
    fireEvent.click(screen.getByLabelText("Выбрать все на странице"));
    fireEvent.click(screen.getByText("Выключить", { selector: ".bulk-bar button" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByText("Выключить"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
  });

  it("plural склоняет", () => {
    expect(plural(1, "абонемент", "абонемента", "абонементов")).toBe("1 абонемент");
    expect(plural(3, "абонемент", "абонемента", "абонементов")).toBe("3 абонемента");
    expect(plural(11, "абонемент", "абонемента", "абонементов")).toBe("11 абонементов");
    expect(plural(22, "абонемент", "абонемента", "абонементов")).toBe("22 абонемента");
  });
});

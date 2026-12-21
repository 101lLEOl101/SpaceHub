import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import NewsCard from "./NewsCard";

const post = {
  id: 1, title: "Встреча резидентов", slug: "community",
  created_at: "2026-03-10T12:00:00Z", cover_image: "/media/news/covers/meeting.jpg",
};

it.each([true, false])("показывает обложку и сохраняет ссылку при сбое загрузки, compact=%s", compact => {
  render(<MemoryRouter><NewsCard item={post} compact={compact} /></MemoryRouter>);
  const image = screen.getByAltText("");
  expect(image).toHaveAttribute("src", post.cover_image);
  fireEvent.error(image);
  expect(screen.queryByAltText("")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Встреча резидентов/ })).toHaveAttribute("href", "/news/community");
});

it("у объявления без обложки остаются дата и заголовок", () => {
  render(<MemoryRouter><NewsCard item={{ ...post, cover_image: null }} /></MemoryRouter>);
  expect(screen.queryByAltText("")).not.toBeInTheDocument();
  expect(screen.getByText(post.title)).toBeInTheDocument();
  expect(screen.getByText(/10 марта 2026/)).toBeInTheDocument();
});

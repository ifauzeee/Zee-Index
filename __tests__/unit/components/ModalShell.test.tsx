import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

import ModalShell from "@/components/ui/ModalShell";

afterEach(cleanup);

function Example() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      {open && (
        <ModalShell title="Rename" onClose={() => setOpen(false)}>
          <input aria-label="name" />
        </ModalShell>
      )}
    </>
  );
}

it("is a named dialog that takes the focus, and Escape gives it back", async () => {
  render(<Example />);
  const opener = screen.getByText("open");
  opener.focus();
  fireEvent.click(opener);

  screen.getByRole("dialog", { name: "Rename" });
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByLabelText("name")),
  );

  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(opener));
});

it("closes from its close button", () => {
  const onClose = vi.fn();
  render(
    <ModalShell title="Rename" onClose={onClose}>
      text
    </ModalShell>,
  );
  fireEvent.click(screen.getByRole("button", { name: "close" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

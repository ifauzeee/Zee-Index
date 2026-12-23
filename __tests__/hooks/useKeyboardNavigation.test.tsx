import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useKeyboardNavigation } from "@/hooks/useKeyboardNavigation";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

const onFileOpen = vi.fn();
const onFileDelete = vi.fn();
const files = [{ id: "1", name: "a", mimeType: "text/plain" }];

function Page() {
  useKeyboardNavigation({ files, onFileOpen, onFileDelete });
  return (
    <>
      <button>Button</button>
      <div role="dialog">
        <span data-testid="in-dialog" />
      </div>
    </>
  );
}

it("leaves keys to focused controls and dialogs", () => {
  render(<Page />);
  fireEvent.keyDown(document.body, { key: "ArrowDown" });

  fireEvent.keyDown(screen.getByRole("button"), { key: "Enter" });
  fireEvent.keyDown(screen.getByTestId("in-dialog"), { key: "Enter" });
  fireEvent.keyDown(screen.getByTestId("in-dialog"), { key: "Delete" });
  expect(onFileOpen).not.toHaveBeenCalled();
  expect(onFileDelete).not.toHaveBeenCalled();

  fireEvent.keyDown(document.body, { key: "Enter" });
  expect(onFileOpen).toHaveBeenCalledWith(files[0]);
});

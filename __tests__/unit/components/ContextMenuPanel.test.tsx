import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Eye } from "lucide-react";
import {
  ContextMenuItem,
  ContextMenuPanel,
} from "@/components/file-browser/ContextMenuPanel";

it("can be used with the keyboard", () => {
  const onClose = vi.fn();
  render(
    <ContextMenuPanel x={0} y={0} onClose={onClose} cancelLabel="Cancel">
      <ContextMenuItem icon={Eye} label="First" />
      <ContextMenuItem icon={Eye} label="Off" disabled />
      <ContextMenuItem icon={Eye} label="Last" />
    </ContextMenuPanel>,
  );
  const press = (key: string) => fireEvent.keyDown(document.body, { key });
  const item = (name: string) => screen.getByRole("menuitem", { name });

  press("ArrowDown");
  expect(item("First")).toHaveFocus();
  press("ArrowDown");
  expect(item("Last")).toHaveFocus();
  press("ArrowDown");
  expect(item("First")).toHaveFocus();
  press("Escape");
  expect(onClose).toHaveBeenCalledTimes(1);
});

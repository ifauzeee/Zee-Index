import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import DeleteConfirm from "@/components/modals/DeleteConfirm";
import en from "@/messages/en.json";

it.each([
  [true, "This action cannot be undone."],
  [false, "restore it from the Trash page"],
])(
  "names the item and what happens to it (permanent: %s)",
  (permanent, text) => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <DeleteConfirm
          itemName="report.pdf"
          permanent={permanent}
          onClose={() => {}}
          onConfirm={async () => {}}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("report.pdf")).toBeTruthy();
    expect(document.body.textContent).toContain(text);
  },
);

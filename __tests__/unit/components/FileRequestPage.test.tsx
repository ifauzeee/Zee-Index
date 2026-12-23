import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const t = vi.hoisted(() => (key: string) => key);
vi.mock("next-intl", () => ({ useTranslations: () => t }));
vi.mock("next/navigation", () => ({ useParams: () => ({ token: "tok" }) }));

import PublicUploadPage from "@/app/[locale]/request/[token]/page";

it("sends every file and retries only the ones that failed", async () => {
  const sent: string[] = [];
  let failOnce = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("type=init")) {
        const { name, mimeType } = JSON.parse(init?.body as string);
        expect(mimeType).toBe("application/octet-stream");
        sent.push(name);
        if (name === "bad.xyz" && failOnce) {
          failOnce = false;
          return new Response("", { status: 500 });
        }
        return Response.json({ uploadUrl: "u" });
      }
      if (url.includes("type=chunk")) {
        return Response.json({ status: "completed" });
      }
      return Response.json({ title: "Title", folderName: "Folder" });
    }),
  );

  const { container } = render(<PublicUploadPage />);
  await screen.findByText("Title");
  fireEvent.change(container.querySelector('input[type="file"]')!, {
    target: {
      files: [new File(["x"], "bad.xyz"), new File(["x"], "good.xyz")],
      value: "",
    },
  });

  fireEvent.click(await screen.findByText("startUpload"));
  await screen.findByText("uploadFailed");
  expect(screen.getByText("fileFailed")).toBeInTheDocument();
  expect(sent).toEqual(["bad.xyz", "good.xyz"]);

  fireEvent.click(screen.getByText("startUpload"));
  await waitFor(() =>
    expect(screen.getByText("uploadSuccessTitle")).toBeInTheDocument(),
  );
  expect(sent).toEqual(["bad.xyz", "good.xyz", "bad.xyz"]);
});

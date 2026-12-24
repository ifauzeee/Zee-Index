import { getTranslations } from "next-intl/server";

export async function generateMetadata() {
  const t = await getTranslations("AdminActivityLogPage");
  return { title: t("title") };
}

// The admin layout above already draws the header and sidebar.
export default function LogsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

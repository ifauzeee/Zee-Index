const DEFAULT_KEYWORDS =
  "ktp,password,rahasia,secret,keuangan,finance,invoice,identitas,credential,.env,id_card,confidential,slip_gaji";

/**
 * Whether a file name suggests private content, which may only be shared with
 * signed-in users. SHARE_SENSITIVE_KEYWORDS replaces the list; "none" turns
 * the check off.
 */
export function isSensitiveName(name: string): boolean {
  const configured = process.env.SHARE_SENSITIVE_KEYWORDS?.trim();
  if (configured?.toLowerCase() === "none") return false;
  const lowerName = name.toLowerCase();
  return (configured || DEFAULT_KEYWORDS)
    .toLowerCase()
    .split(",")
    .map((keyword) => keyword.trim())
    .some((keyword) => keyword !== "" && lowerName.includes(keyword));
}

import { useTranslations } from "next-intl";

/** Waarschuwing in de verstuur-dialogen: deze deelnemers krijgen een aanbod met een prijs van €0. */
export function ZeroPriceWarning({ names }: { names: string[] }) {
  const t = useTranslations("planning");
  if (names.length === 0) return null;

  return (
    <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
      <p className="font-semibold">{t("zeroPriceTitle")}</p>
      <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5">
        {names.map((name, i) => (
          <li key={i}>{name}</li>
        ))}
      </ul>
      <p className="mt-1">{t("zeroPriceHint")}</p>
    </div>
  );
}

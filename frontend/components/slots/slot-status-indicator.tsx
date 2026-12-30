import { useTranslations } from "next-intl";
import { SLOT_STATUS_STYLE, type SlotStatus } from "./slot-status";

/** Status van een slot als stip met woord (het woord valt weg in een smalle tegel). */
export function SlotStatusIndicator({ status, showLabel = true }: { status: SlotStatus; showLabel?: boolean }) {
  const t = useTranslations("planning");
  const style = SLOT_STATUS_STYLE[status];
  const label = t(style.labelKey);

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5" title={label}>
      <span className={`h-2 w-2 rounded-full ${style.dot}`} />
      {showLabel && label}
    </span>
  );
}

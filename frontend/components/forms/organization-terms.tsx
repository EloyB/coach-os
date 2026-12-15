"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { RichTextView } from "@/components/forms/rich-text-editor";
import type { PublicTermsDto, TermsType } from "@/lib/api/organizationTerms";

const linkCls = "font-medium text-tennis-green underline underline-offset-2";

/** Opent de voorwaarden: een externe link in een nieuw venster, eigen tekst in een leesvenster. */
export function TermsReader({
  type,
  url,
  content,
  title,
  children,
}: {
  type: TermsType;
  url: string | null;
  content: string | null;
  title: string;
  children: ReactNode;
}) {
  if (type === "link") {
    return (
      <a href={url ?? undefined} target="_blank" rel="noopener noreferrer" className={linkCls}>
        {children}
      </a>
    );
  }
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" className={linkCls}>
          {children}
        </button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <RichTextView html={content ?? ""} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** Verplicht akkoord met de voorwaarden van de club, onder de inschrijfknop. */
export function OrganizationTermsAcceptance({
  terms,
  checked,
  onChange,
  isGroup,
  showError,
}: {
  terms: PublicTermsDto;
  checked: boolean;
  onChange: (checked: boolean) => void;
  isGroup: boolean;
  showError: boolean;
}) {
  const t = useTranslations("organizationTerms");

  return (
    <div className="mt-4">
      <label className="flex items-start gap-2.5 text-sm text-gray-700">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={showError && !checked}
          aria-required
          className="mt-0.5 h-4 w-4 shrink-0 accent-tennis-green"
        />
        <span>
          {t.rich("accept", {
            organization: terms.organizationName,
            terms: (chunks) => (
              <TermsReader {...terms} title={t("readTitle", { organization: terms.organizationName })}>
                {chunks}
              </TermsReader>
            ),
          })}
          {isGroup && <> {t("acceptGroup")}</>}
        </span>
      </label>
      {showError && !checked && (
        <p role="alert" className="mt-1.5 text-xs text-red-500">
          {t("required")}
        </p>
      )}
    </div>
  );
}

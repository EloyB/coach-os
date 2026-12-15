"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { FileText } from "lucide-react";
import {
  deactivateOrganizationTerms,
  getOrganizationTerms,
  saveOrganizationTerms,
  type OrganizationTermsDto,
  type TermsType,
} from "@/lib/api/organizationTerms";
import { RichTextEditor } from "@/components/forms/rich-text-editor";
import { OrganizationTermsAcceptance, TermsReader } from "@/components/forms/organization-terms";
import { getAxiosErrorMessages } from "@/lib/utils/api-errors";
import { btnPrimary, btnSecondary, inputClass } from "@/lib/styles";

export function TermsSection() {
  const t = useTranslations("organizationTerms");
  const { data, isError } = useQuery({ queryKey: ["organizationTerms"], queryFn: getOrganizationTerms });

  return (
    <div className="bg-white rounded-xl shadow-sm shadow-gray-100 overflow-hidden mb-6">
      <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-2.5">
        <div className="w-7 h-7 rounded-lg bg-tennis-green/10 flex items-center justify-center">
          <FileText size={14} className="text-tennis-green" />
        </div>
        <div>
          <h2 className="text-sm font-semibold text-gray-800">{t("sectionTitle")}</h2>
          <p className="text-xs text-gray-400">{t("sectionSubtitle")}</p>
        </div>
      </div>
      {isError && <p className="p-5 text-xs text-red-500">{t("loadError")}</p>}
      {data && <TermsForm terms={data} />}
    </div>
  );
}

/** Apart component zodat de velden pas starten als de bewaarde voorwaarden geladen zijn. */
function TermsForm({ terms }: { terms: OrganizationTermsDto }) {
  const t = useTranslations("organizationTerms");
  const queryClient = useQueryClient();
  const active = terms.versions.find((v) => v.id === terms.activeVersionId);
  const lastOf = (type: TermsType) => terms.versions.find((v) => v.type === type);

  const [type, setType] = useState<TermsType>(active?.type ?? "link");
  const [url, setUrl] = useState(lastOf("link")?.url ?? "");
  const [content, setContent] = useState(lastOf("text")?.content ?? "");
  const [previewChecked, setPreviewChecked] = useState(false);

  const mutation = useMutation({
    mutationFn: (save: boolean) =>
      save
        ? saveOrganizationTerms(type === "link" ? { type, url: url.trim() } : { type, content })
        : deactivateOrganizationTerms(),
    onSuccess: (data, save) => {
      queryClient.setQueryData(["organizationTerms"], data);
      toast.success(save ? t("saved") : t("deactivated"));
    },
    onError: (error) => {
      toast.error(getAxiosErrorMessages(error, t("saveError")).join(" "));
    },
  });

  const value = type === "link" ? url.trim() : content;

  return (
    <div className="p-5 space-y-4">
      <p className="text-xs text-gray-500">{active ? t("statusOn", { version: active.version }) : t("statusOff")}</p>

      <fieldset className="flex gap-5 text-sm text-gray-700">
        <legend className="sr-only">{t("typeLabel")}</legend>
        {(["link", "text"] as const).map((option) => (
          <label key={option} className="flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="terms-type"
              checked={type === option}
              onChange={() => setType(option)}
              className="accent-tennis-green"
            />
            {t(option === "link" ? "typeLink" : "typeText")}
          </label>
        ))}
      </fieldset>

      {type === "link" ? (
        <div>
          <label htmlFor="terms-url" className="block text-xs font-medium text-gray-600 mb-1">
            {t("urlLabel")}
          </label>
          <input
            id="terms-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://"
            className={inputClass}
          />
          <p className="text-xs text-gray-400 mt-1.5">{t("linkNotice")}</p>
        </div>
      ) : (
        <RichTextEditor initialValue={content} onChange={setContent} label={t("textLabel")} />
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={!value || mutation.isPending} onClick={() => mutation.mutate(true)}>
          {t("save")}
        </button>
        {active && (
          <button type="button" className={btnSecondary} disabled={mutation.isPending} onClick={() => mutation.mutate(false)}>
            {t("deactivate")}
          </button>
        )}
      </div>

      {value && (
        <div className="rounded-lg border border-dashed border-gray-200 bg-[#FAFAF8] px-4 pb-4">
          <p className="pt-3 text-[11px] font-semibold uppercase tracking-wide text-gray-400">{t("preview")}</p>
          <OrganizationTermsAcceptance
            terms={{ versionId: "preview", organizationName: terms.organizationName, type, url: value, content: value }}
            checked={previewChecked}
            onChange={setPreviewChecked}
            isGroup={false}
            showError={false}
          />
        </div>
      )}

      {terms.versions.length > 0 && (
        <div>
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-2">{t("history")}</h3>
          <ul className="divide-y divide-gray-100">
            {terms.versions.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 py-2 text-sm text-gray-700">
                <span className="min-w-0">
                  {t("versionLine", { version: v.version, date: new Date(v.createdAt).toLocaleDateString("nl-BE", {
                    timeZone: "Europe/Brussels",
                    day: "2-digit",
                    month: "2-digit",
                    year: "numeric",
                  }) })}
                  {v.id === terms.activeVersionId && (
                    <span className="ml-2 rounded bg-tennis-green/10 px-1.5 py-0.5 text-[11px] font-semibold text-tennis-green">
                      {t("activeBadge")}
                    </span>
                  )}
                  {v.type === "link" && <span className="block truncate text-xs text-gray-400">{v.url}</span>}
                </span>
                <TermsReader {...v} title={t("versionTitle", { version: v.version })}>
                  {t("view")}
                </TermsReader>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

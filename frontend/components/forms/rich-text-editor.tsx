"use client";

import { useState } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Italic, Link2, List, ListOrdered } from "lucide-react";
import { useTranslations } from "next-intl";
import { btnSecondary, inputClass } from "@/lib/styles";

// Enkel de opmaak die de server-sanitizer overlaat: alinea's, vet, cursief, lijsten en links.
const extensions = (openLinks: boolean) => [
  StarterKit.configure({
    blockquote: false,
    code: false,
    codeBlock: false,
    heading: false,
    horizontalRule: false,
    strike: false,
    underline: false,
    link: { openOnClick: openLinks, defaultProtocol: "https" },
  }),
];

const proseBase =
  "leading-relaxed break-words [&_p]:mb-2 [&_p]:min-h-[1em] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:underline [&_a]:text-tennis-green focus:outline-none";
const proseCls = `text-sm text-gray-700 ${proseBase}`;
const compactCls = `text-xs text-gray-500 [&_p:last-child]:mb-0 ${proseBase}`;

/**
 * Voor omschrijvingen: platte tekst van vóór de editor wordt per regel een alinea.
 * Zelfde regel als RichTextDescription in de backend.
 */
function toRichHtml(text: string) {
  if (!text || /<(p|br|strong|em|ul|ol|li|a)(?=[\s/>])[^>]*>/i.test(text)) return text;
  return text
    .split(/\r?\n/)
    .map((line) => `<p>${line.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`)
    .join("");
}

/** Voor DialogContent: Radix sluit anders de hele dialoog (en de invoer) bij Escape in het linkveld. */
export function keepDialogForLinkField(event: KeyboardEvent) {
  if ((event.target as HTMLElement).closest("[data-link-input]")) event.preventDefault();
}

/** Omschrijving zonder opmaak, voor een compacte preview (bv. binnen een knop). */
export function descriptionText(text: string) {
  const html = toRichHtml(text).replace(/<\/(p|li)>|<br\s*\/?>/g, "$& ");
  return new DOMParser().parseFromString(html, "text/html").body.textContent?.replace(/\s+/g, " ").trim();
}

/** Omschrijving van een reeks, kamp of prijsoptie; ook oude platte tekst. */
export function DescriptionView({ text, compact }: { text: string; compact?: boolean }) {
  return <RichTextView html={toRichHtml(text)} compact={compact} />;
}

export function DescriptionEditor({
  initialValue,
  onChange,
  label,
  compact,
}: {
  initialValue: string;
  onChange: (html: string) => void;
  label: string;
  compact?: boolean;
}) {
  return (
    <RichTextEditor
      initialValue={toRichHtml(initialValue)}
      // Tiptap zet na een lijst een lege alinea; die hoort niet in de omschrijving.
      onChange={(html) => onChange(html.replace(/(<p><\/p>)+$/, ""))}
      label={label}
      compact={compact}
    />
  );
}

/**
 * Toont opgemaakte tekst. Loopt bewust via Tiptap en niet via dangerouslySetInnerHTML:
 * wat niet in het schema past (scripts, event handlers) wordt niet gerenderd.
 */
export function RichTextView({ html, compact }: { html: string; compact?: boolean }) {
  const editor = useEditor(
    {
      extensions: extensions(false),
      content: html,
      editable: false,
      immediatelyRender: false,
      // Tiptap zet standaard role="textbox", ook op alleen-lezen tekst.
      editorProps: { attributes: { class: compact ? compactCls : proseCls, role: "presentation" } },
    },
    [html],
  );
  return <EditorContent editor={editor} />;
}

export function RichTextEditor({
  initialValue,
  onChange,
  label,
  compact,
}: {
  initialValue: string;
  onChange: (html: string) => void;
  label: string;
  compact?: boolean;
}) {
  const editor = useEditor({
    extensions: extensions(false),
    content: initialValue,
    immediatelyRender: false,
    editorProps: {
      attributes: { class: `${proseCls} ${compact ? "min-h-16" : "min-h-40"} px-3 py-2`, "aria-label": label, role: "textbox" },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
  });

  if (!editor) return null;

  return (
    <div className="rounded-lg border border-gray-200 bg-white focus-within:border-tennis-green">
      <Toolbar editor={editor} />
      <EditorContent editor={editor} className="max-h-96 overflow-y-auto" />
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const t = useTranslations("richText");
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      bulletList: editor.isActive("bulletList"),
      orderedList: editor.isActive("orderedList"),
      link: editor.isActive("link"),
    }),
  });

  const buttons = [
    { key: "bold", icon: Bold, run: () => editor.chain().focus().toggleBold().run() },
    { key: "italic", icon: Italic, run: () => editor.chain().focus().toggleItalic().run() },
    { key: "bulletList", icon: List, run: () => editor.chain().focus().toggleBulletList().run() },
    { key: "orderedList", icon: ListOrdered, run: () => editor.chain().focus().toggleOrderedList().run() },
    { key: "link", icon: Link2, run: () => setLinkUrl(editor.getAttributes("link").href ?? "") },
  ] as const;

  function applyLink() {
    const href = linkUrl?.trim();
    const chain = editor.chain().focus().extendMarkRange("link");
    if (!href) chain.unsetLink().run();
    else {
      const isEmail = /^[^@\s/:]+@[^@\s/]+\.[^@\s/]+$/.test(href);
      const url = /^(https?:|mailto:)/i.test(href) ? href : `${isEmail ? "mailto:" : "https://"}${href}`;
      // Zonder selectie is er niets om te linken: voeg het adres zelf in.
      if (editor.state.selection.empty && !editor.isActive("link"))
        chain.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href: url } }] }).run();
      else chain.setLink({ href: url }).run();
    }
    setLinkUrl(null);
  }

  return (
    <div className="border-b border-gray-100 p-1.5">
      <div className="flex gap-1">
        {buttons.map(({ key, icon: Icon, run }) => (
          <button
            key={key}
            type="button"
            // De selectie en focus blijven in de editor: anders gaat de eerste toetsaanslag verloren.
            onMouseDown={(e) => e.preventDefault()}
            onClick={run}
            aria-label={t(key)}
            aria-pressed={active[key]}
            title={t(key)}
            className={`flex h-7 w-7 items-center justify-center rounded ${
              active[key] ? "bg-tennis-green text-white" : "text-gray-500 hover:bg-gray-100"
            }`}
          >
            <Icon size={14} />
          </button>
        ))}
      </div>
      {linkUrl !== null && (
        <div className="mt-1.5 flex gap-2">
          <input
            autoFocus
            type="text"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setLinkUrl(null);
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              }
            }}
            aria-label={t("linkUrl")}
            data-link-input
            placeholder="https://"
            className={inputClass}
          />
          <button type="button" onClick={applyLink} className={btnSecondary}>
            {t("applyLink")}
          </button>
        </div>
      )}
    </div>
  );
}

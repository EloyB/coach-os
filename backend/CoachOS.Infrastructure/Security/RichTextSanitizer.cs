using CoachOS.Application.Abstractions;
using Ganss.Xss;

namespace CoachOS.Infrastructure.Security;

public class RichTextSanitizer : IRichTextSanitizer
{
    private readonly HtmlSanitizer _sanitizer = Create();

    public string Sanitize(string html) => _sanitizer.Sanitize(html);

    private static HtmlSanitizer Create()
    {
        HtmlSanitizer sanitizer = new(new HtmlSanitizerOptions
        {
            AllowedTags = new HashSet<string> { "p", "br", "strong", "em", "ul", "ol", "li", "a" },
            // start: een genummerde lijst die niet bij 1 begint moet zo blijven (verwijzingen naar artikelnummers).
            AllowedAttributes = new HashSet<string> { "href", "start" },
            AllowedSchemes = new HashSet<string> { "http", "https", "mailto" },
            UriAttributes = new HashSet<string> { "href" },
        })
        {
            // Geplakte opmaak (<h1>, <span>, …) verliest zijn tag, niet zijn tekst.
            KeepChildNodes = true,
        };
        // Code is geen tekst: de inhoud van <script> en <style> mag niet leesbaar achterblijven.
        sanitizer.RemovingTag += (_, e) =>
        {
            if (e.Tag.LocalName is "script" or "style") e.Tag.TextContent = string.Empty;
        };
        return sanitizer;
    }
}

using System.Net;
using System.Text.RegularExpressions;
using CoachOS.Application.Abstractions;
using CoachOS.Domain.Models;

namespace CoachOS.Application.Common;

/// <summary>Opgemaakte omschrijvingen van lessenreeksen, kampen en prijsopties.</summary>
public static class RichTextDescription
{
    // Gelijk aan de kolomlengtes in de EF-configuraties.
    public const int MaxLength = 5000;
    public const int MaxPriceLength = 2000;

    public static readonly Error TooLong = new(ErrorCodes.Validation, "De omschrijving is te lang.");

    public static string? CleanDescription(this IRichTextSanitizer sanitizer, string? description)
    {
        if (string.IsNullOrWhiteSpace(description))
            return null;

        // Platte tekst (API-clients, oude omschrijvingen die ongewijzigd terugkomen) wordt eerst HTML,
        // anders zou de sanitizer "&" als "&amp;" bewaren in iets wat de frontend als platte tekst toont.
        var html = Regex.IsMatch(description, @"<(p|br|strong|em|ul|ol|li|a)(?=[\s/>])[^>]*>", RegexOptions.IgnoreCase)
            ? description
            : string.Concat(description.Trim().ReplaceLineEndings("\n").Split('\n')
                .Select(line => $"<p>{WebUtility.HtmlEncode(line)}</p>"));

        var clean = sanitizer.Sanitize(html).Trim();
        // Lege alinea's of enkel spaties tellen niet als omschrijving.
        return string.IsNullOrWhiteSpace(Regex.Replace(clean, "<[^>]*>|&nbsp;", " ")) ? null : clean;
    }
}

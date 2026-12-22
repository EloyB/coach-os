using CoachOS.Domain.Models;

namespace CoachOS.Domain.Common;

/// <summary>
/// Leeftijdsgrenzen van een weekslot (<c>WeeklyTemplateEntry.MinAge/MaxAge</c>, beide optioneel). Eén regel voor de
/// automatische planning, het handmatig inplannen en de publieke inschrijving. De leeftijd wordt bepaald op de
/// startdatum van de reeks, zodat de indeling voor de hele reeks stabiel blijft.
/// </summary>
public static class SlotAgeRules
{
    /// <summary>Past deze leeftijd binnen de grenzen? Een ontbrekende grens is open; een onbekende leeftijd past altijd.</summary>
    public static bool Fits(int? minAge, int? maxAge, int? age)
        => age is null || ((minAge is null || age >= minAge) && (maxAge is null || age <= maxAge));

    /// <summary>Past iedereen? Voor een groep moet het slot voor elk lid passen.</summary>
    public static bool FitsAll(int? minAge, int? maxAge, IEnumerable<int?> ages)
        => ages.All(a => Fits(minAge, maxAge, a));

    /// <summary>Tekst voor de grenzen, bv. "3 tot 6 jaar", "vanaf 16 jaar", "tot en met 12 jaar". Null zonder grenzen.</summary>
    public static string? Describe(int? minAge, int? maxAge) => (minAge, maxAge) switch
    {
        (null, null) => null,
        (int min, int max) => $"{min} tot {max} jaar",
        (int min, null) => $"vanaf {min} jaar",
        (null, int max) => $"tot en met {max} jaar",
    };

    /// <summary>
    /// Controleert de grenzen van een slot: niet negatief, minimum hoogstens maximum, en binnen de leeftijdsgrens van de reeks
    /// (een slot kan niet ruimer zijn dan de reeks zelf).
    /// </summary>
    public static Error? Validate(int? minAge, int? maxAge, int seriesMinAge, int seriesMaxAge)
    {
        if (minAge is < 0 || maxAge is < 0)
            return new Error(ErrorCodes.Validation, "De leeftijdsgrenzen van een tijdslot kunnen niet negatief zijn.");

        if (minAge is not null && maxAge is not null && minAge > maxAge)
            return new Error(ErrorCodes.Validation, "De minimumleeftijd van een tijdslot kan niet hoger zijn dan de maximumleeftijd.");

        if (minAge is not null && minAge < seriesMinAge)
            return new Error(ErrorCodes.Validation,
                $"De minimumleeftijd van het tijdslot ({minAge}) ligt onder de grens van de reeks ({seriesMinAge}).");

        if (maxAge is not null && maxAge > seriesMaxAge)
            return new Error(ErrorCodes.Validation,
                $"De maximumleeftijd van het tijdslot ({maxAge}) ligt boven de grens van de reeks ({seriesMaxAge}).");

        return null;
    }
}

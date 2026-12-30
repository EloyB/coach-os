using CoachOS.Domain.Common;

namespace CoachOS.Domain.Entities;

/// <summary>
/// Een leeftijdsgroep van een organisatie (#418): een naam, een leeftijdsbereik en een kleur. Het is enkel
/// een sjabloon: een weekslot bewaart zijn eigen <c>MinAge</c>/<c>MaxAge</c> en verwijst niet naar een groep.
/// De kleur van een slot volgt uit de groep met precies dezelfde grenzen.
/// </summary>
public class AgeGroup : BaseEntity
{
    public Guid OrganizationId { get; set; }

    public string Name { get; set; } = string.Empty;

    /// <summary>Inclusief. Null = geen ondergrens.</summary>
    public int? MinAge { get; set; }

    /// <summary>Inclusief. Null = geen bovengrens.</summary>
    public int? MaxAge { get; set; }

    /// <summary>Een waarde uit <see cref="AgeGroupColors.All"/>.</summary>
    public string Color { get; set; } = AgeGroupColors.Green;

    /// <summary>Volgorde in de lijst: oplopend op minimumleeftijd, gezet bij het opslaan.</summary>
    public int SortOrder { get; set; }

    public Organization Organization { get; set; } = null!;
}

/// <summary>
/// De kleuren die een leeftijdsgroep kan hebben: de kleuren van de tennisladder voor jeugd (wit, blauw, rood,
/// oranje, groen, geel) en een paar extra.
/// </summary>
public static class AgeGroupColors
{
    public const string White = "white";
    public const string Blue = "blue";
    public const string Red = "red";
    public const string Orange = "orange";
    public const string Green = "green";
    public const string Yellow = "yellow";
    public const string Pink = "pink";
    public const string Violet = "violet";
    public const string Teal = "teal";
    public const string Fuchsia = "fuchsia";

    public static readonly IReadOnlyList<string> All =
        [White, Blue, Red, Orange, Green, Yellow, Pink, Violet, Teal, Fuchsia];
}

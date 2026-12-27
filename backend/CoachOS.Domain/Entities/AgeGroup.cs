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
    public string Color { get; set; } = AgeGroupColors.Emerald;

    /// <summary>Volgorde in de lijst: oplopend op minimumleeftijd, gezet bij het opslaan.</summary>
    public int SortOrder { get; set; }

    public Organization Organization { get; set; } = null!;
}

/// <summary>De kleuren die een leeftijdsgroep kan hebben. Bewust geen oranje of blauw: die horen bij de status van een slot.</summary>
public static class AgeGroupColors
{
    public const string Emerald = "emerald";
    public const string Teal = "teal";
    public const string Lime = "lime";
    public const string Pink = "pink";
    public const string Fuchsia = "fuchsia";
    public const string Violet = "violet";
    public const string Indigo = "indigo";
    public const string Cyan = "cyan";

    public static readonly IReadOnlyList<string> All =
        [Emerald, Teal, Lime, Pink, Fuchsia, Violet, Indigo, Cyan];
}

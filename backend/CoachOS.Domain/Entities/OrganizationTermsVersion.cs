using CoachOS.Domain.Common;
using CoachOS.Domain.Enums;

namespace CoachOS.Domain.Entities;

/// <summary>
/// Eén versie van de algemene voorwaarden van een organisatie (niet te verwarren met
/// <see cref="TermsAcceptance"/>: dat zijn de CoachOS-documenten). Wordt nooit gewijzigd of
/// verwijderd zolang de organisatie bestaat: inschrijvingen verwijzen ernaar als bewijs.
/// </summary>
public class OrganizationTermsVersion : BaseEntity
{
    public Guid OrganizationId { get; set; }

    /// <summary>Volgnummer binnen de organisatie, vanaf 1.</summary>
    public int Version { get; set; }

    public OrganizationTermsType Type { get; set; }

    /// <summary>Enkel bij <see cref="OrganizationTermsType.Link"/>.</summary>
    public string? Url { get; set; }

    /// <summary>Gesaneerde HTML, enkel bij <see cref="OrganizationTermsType.Text"/>.</summary>
    public string? Content { get; set; }

    /// <summary>Auteur. Plain Guid: ApplicationUser leeft in Infrastructure.</summary>
    public Guid CreatedByUserId { get; set; }

    public Organization Organization { get; set; } = null!;
}

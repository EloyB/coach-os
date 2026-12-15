namespace CoachOS.Application.Enrollments.DTOs;

public record UpdateBasicEnrollmentRequest
{
    public string StudentName { get; init; } = string.Empty;

    /// <summary>Adres waar communicatie voor deze inschrijving heen gaat.</summary>
    public string ContactEmail { get; init; } = string.Empty;

    /// <summary>Eigen adres van de deelnemer. Null wanneer communicatie via de contactpersoon loopt.</summary>
    public string? StudentEmail { get; init; }

    public string? StudentPhone { get; init; }

    /// <summary>Geboortedatum in formaat yyyy-MM-dd.</summary>
    public string DateOfBirth { get; init; } = string.Empty;

    /// <summary>
    /// Nieuw maximum aantal personen per tijdslot (1 tot 4). Bij een groep geldt het voor alle leden.
    /// Null laat het ongemoeid.
    /// </summary>
    public int? MaxGroupSize { get; init; }

    /// <summary>Nieuwe prijsoptie. Null wist de optie.</summary>
    public Guid? SelectedPriceOptionId { get; init; }

    /// <summary>
    /// Enkel relevant in een groep. False: alleen deze deelnemer. True: alle leden, ook als deze deelnemer de optie
    /// al had (gemengde groep). Null (oude clients): alle leden, maar enkel wanneer de optie van deze deelnemer wijzigt.
    /// </summary>
    public bool? ApplyPriceToGroup { get; init; }
}

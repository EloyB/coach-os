namespace CoachOS.Application.Camps.DTOs;

public record SubmitCampEnrollmentRequest
{
    public string ParticipantName { get; init; } = string.Empty;
    public string ParticipantEmail { get; init; } = string.Empty;
    public string? ParticipantPhone { get; init; }

    /// <summary>Geboortedatum, formaat yyyy-MM-dd (verplicht).</summary>
    public string DateOfBirth { get; init; } = string.Empty;
    public List<CampFormResponseValueDto> Responses { get; init; } = new();
    /// <summary>Gekozen dagdelen per kampdag; geldt voor de leider en alle groepsleden.</summary>
    public List<CampDaySelectionDto> Days { get; init; } = new();
    public string EnrollmentType { get; init; } = "solo"; // "solo" | "group"
    public List<CampGroupMemberDto>? GroupMembers { get; init; }

    /// <summary>De versie van de algemene voorwaarden waarmee de indiener akkoord ging; geldt voor de hele groep.</summary>
    public Guid? AcceptedTermsVersionId { get; init; }
}

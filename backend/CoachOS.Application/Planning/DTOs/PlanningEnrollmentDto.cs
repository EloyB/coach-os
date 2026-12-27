namespace CoachOS.Application.Planning.DTOs;

public record PlanningEnrollmentDto
{
    public Guid Id { get; init; }
    public string StudentName { get; init; } = string.Empty;
    public string StudentEmail { get; init; } = string.Empty;
    public string? StudentPhone { get; init; }
    /// <summary>Maximum aantal personen waarmee deze deelnemer (of groep) in één tijdslot wil zitten.</summary>
    public int MaxGroupSize { get; init; }
    public Guid? GroupId { get; init; }
    /// <summary>Leeftijd op de startdatum van de reeks, voor de leeftijdsgrenzen van tijdslots. Null zonder geboortedatum.</summary>
    public int? Age { get; init; }
    /// <summary>Map of WeeklyTemplateEntryId → "Preferred" | "Available" | "Unavailable". Slots not in the map have no stated preference.</summary>
    public Dictionary<Guid, string> Preferences { get; init; } = new();
}

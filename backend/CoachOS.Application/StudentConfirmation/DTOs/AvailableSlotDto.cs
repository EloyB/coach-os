namespace CoachOS.Application.StudentConfirmation.DTOs;

public record AvailableSlotDto
{
    public Guid WeeklyTemplateEntryId { get; init; }
    public int DayOfWeek { get; init; }
    public string StartTime { get; init; } = string.Empty;
    public string EndTime { get; init; } = string.Empty;
    public string? CourtName { get; init; }
    public int RemainingCapacity { get; init; }

    /// <summary>Aantal spelers dat nu al in dit slot zit (zonder geweigerde toewijzingen).</summary>
    public int CurrentCount { get; init; }
}

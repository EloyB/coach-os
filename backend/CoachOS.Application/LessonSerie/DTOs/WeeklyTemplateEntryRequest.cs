namespace CoachOS.Application.LessonSerie.DTOs;

public record WeeklyTemplateEntryRequest
{
    public int DayOfWeek { get; init; }
    public string StartTime { get; init; } = string.Empty;
    public string EndTime { get; init; } = string.Empty;
    public Guid? TrainerId { get; init; }
    public string? CourtName { get; init; }
    public int MaxStudents { get; init; }

    /// <summary>Optionele minimumleeftijd (inclusief) voor dit slot, op de startdatum van de reeks.</summary>
    public int? MinAge { get; init; }

    /// <summary>Optionele maximumleeftijd (inclusief) voor dit slot, op de startdatum van de reeks.</summary>
    public int? MaxAge { get; init; }
}

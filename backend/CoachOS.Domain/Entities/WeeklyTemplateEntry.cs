using CoachOS.Domain.Common;

namespace CoachOS.Domain.Entities;

public class WeeklyTemplateEntry : LessonSlotBase
{
    public Guid LessonSerieId { get; set; }
    public int DayOfWeek { get; set; }

    /// <summary>Minimumleeftijd (inclusief) op de startdatum van de reeks. Null = geen ondergrens.</summary>
    public int? MinAge { get; set; }

    /// <summary>Maximumleeftijd (inclusief) op de startdatum van de reeks. Null = geen bovengrens.</summary>
    public int? MaxAge { get; set; }

    // Navigation properties
    public LessonSerie LessonSerie { get; set; } = null!;
    public ICollection<TimeSlotPreference> Preferences { get; set; } = new List<TimeSlotPreference>();
    public ICollection<ScheduleAssignment> Assignments { get; set; } = new List<ScheduleAssignment>();
}

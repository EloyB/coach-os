using CoachOS.Application.LessonSerie.DTOs;
using CoachOS.Application.OrganizationTerms.DTOs;

namespace CoachOS.Application.Enrollments.DTOs;

public class PublicLessonSerieDto
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int? Level { get; set; }
    public decimal Price { get; set; }
    public string StartDate { get; set; } = string.Empty;
    public string EndDate { get; set; } = string.Empty;
    public DateTime RegistrationDeadline { get; set; }
    public string TennisClubName { get; set; } = string.Empty;
    /// <summary>Null = geen maximum, of de club verbergt het aantal (zie <see cref="EnrollmentCount"/>).</summary>
    public int? MaxRegistrations { get; set; }
    public int MinAge { get; set; }
    public int MaxAge { get; set; }
    /// <summary>Null = de club verbergt het aantal; <see cref="IsFull"/> is dan het enige dat over de bezetting meegaat.</summary>
    public int? EnrollmentCount { get; set; }
    public bool IsFull { get; set; }
    /// <summary>Hoogste maximum aantal personen per tijdslot dat een deelnemer voor deze reeks kan kiezen (1 tot 4).</summary>
    public int MaxGroupSize { get; init; }

    /// <summary>De reeks heeft een slot groter dan 4: de hoogste keuze betekent dan "4 of meer" (geen persoonlijke limiet).</summary>
    public bool MaxGroupSizeIsOpenEnded { get; init; }

    public int MinimumAvailableSlots { get; set; }
    public bool AllowSoloEnrollment { get; set; }
    public bool AllowGroupEnrollment { get; set; }
    public List<LessonSeriePriceDto> PriceOptions { get; set; } = [];
    public List<WeeklyTemplateEntryDto> WeeklyTemplate { get; set; } = [];
    public List<LessonDto> Lessons { get; set; } = [];
    public PublicTermsDto? Terms { get; set; }
}

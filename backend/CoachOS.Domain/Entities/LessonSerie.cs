using CoachOS.Domain.Common;
using CoachOS.Domain.Enums;

namespace CoachOS.Domain.Entities;

/// <summary>
/// Reeks van lessen (bijv. "Voorjaarslessen 2026").
/// Lesmomenten worden handmatig toegevoegd.
/// </summary>
public class LessonSerie : BaseEntity
{
    public Guid OrganizationId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public LessonLevel? Level { get; set; }

    /// <summary>
    /// Legacy prijs PER DEELNEMER in EUR. Blijft de fallback voor reeksen zonder
    /// prijsmatrix (<see cref="Prices"/>): het totaal is dan Price × groepsgrootte.
    /// Staat er een matrix, dan wint die en wordt dit veld genegeerd.
    /// </summary>
    public decimal Price { get; set; }

    public DateOnly StartDate { get; set; }
    public DateOnly EndDate { get; set; }
    public DateTime RegistrationDeadline { get; set; }
    public bool IsActive { get; set; } = true;
    public int? MaxRegistrations { get; set; }

    /// <summary>Minimumleeftijd (inclusief) op de startdatum van de reeks.</summary>
    public int MinAge { get; set; } = 3;

    /// <summary>Maximumleeftijd (inclusief) op de startdatum van de reeks.</summary>
    public int MaxAge { get; set; } = 99;

    public PlanningStatus PlanningStatus { get; set; } = PlanningStatus.Enrollment;

    /// <summary>
    /// Wanneer de leerling moet betalen voor deze reeks. <see cref="PaymentMode.Immediate"/>
    /// stuurt direct door naar Mollie checkout; <see cref="PaymentMode.Deferred"/> verstuurt
    /// een betaal-link per mail.
    /// </summary>
    public PaymentMode PaymentMode { get; set; } = PaymentMode.Immediate;

    /// <summary>Leerling mag zich solo inschrijven op deze reeks.</summary>
    public bool AllowSoloEnrollment { get; set; } = true;

    /// <summary>Leerling mag zich als groep inschrijven op deze reeks.</summary>
    public bool AllowGroupEnrollment { get; set; } = true;

    /// <summary>
    /// False = de publieke inschrijfpagina krijgt geen aantal, maximum of vrije plekken, enkel of de reeks volzet is.
    /// Het beheer ziet het aantal altijd.
    /// </summary>
    public bool ShowEnrollmentCount { get; set; } = true;

    /// <summary>Online betalen via Mollie toegestaan. Enkel true wanneer de org een MollieConnection heeft.</summary>
    public bool AcceptOnlinePayment { get; set; } = true;

    /// <summary>Handmatig betalen (overschrijving/cash) toegestaan; bevestigd door de admin.</summary>
    public bool AcceptManualPayment { get; set; }

    /// <summary>
    /// Minimum aantal tijdvakken (weekslots) waarop een deelnemer "Beschikbaar" of "Voorkeur"
    /// moet aanduiden bij een publieke inschrijving. Standaard 1. Mag niet hoger zijn dan het
    /// aantal weekslots van de reeks. Geldt niet voor handmatige inschrijvingen door de admin.
    /// </summary>
    public int MinimumAvailableSlots { get; set; } = 1;

    public Guid TennisClubId { get; set; }

    // Navigation properties
    public Organization Organization { get; set; } = null!;
    public TennisClub TennisClub { get; set; } = null!;
    public ICollection<Lesson> Lessons { get; set; } = new List<Lesson>();
    public ICollection<Enrollment> Enrollments { get; set; } = new List<Enrollment>();
    public ICollection<WeeklyTemplateEntry> WeeklyTemplate { get; set; } = new List<WeeklyTemplateEntry>();
    public ICollection<EnrollmentGroup> EnrollmentGroups { get; set; } = new List<EnrollmentGroup>();
    public ICollection<ScheduleAssignment> ScheduleAssignments { get; set; } = new List<ScheduleAssignment>();
    public ICollection<LessonSeriePrice> Prices { get; set; } = new List<LessonSeriePrice>();
    public EnrollmentForm? EnrollmentForm { get; set; }
}

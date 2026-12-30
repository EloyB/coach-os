using CoachOS.Domain.Common;
using CoachOS.Domain.Enums;

namespace CoachOS.Domain.Entities;

/// <summary>Anonieme inschrijving voor een kamp (mirror van Enrollment).</summary>
public class CampEnrollment : BaseEntity
{
    public Guid OrganizationId { get; set; }
    public Guid CampId { get; set; }

    public string ParticipantName { get; set; } = string.Empty;
    public string ParticipantEmail { get; set; } = string.Empty;
    public string? ParticipantPhone { get; set; }

    /// <summary>Geboortedatum; null bij inschrijvingen van voor deze verplichting (en na anonimisering).</summary>
    public DateOnly? DateOfBirth { get; set; }

    public EnrollmentStatus Status { get; set; }
    public DateTime EnrolledAt { get; set; }

    /// <summary>
    /// Vanaf wanneer deze persoon meetelt als actieve leerling: het moment waarop de leerling zelf bevestigde
    /// (via de link in de mail), of bij een directe inschrijving (kamp, handmatig bevestigd) het inschrijfmoment.
    /// Bewust niet gekoppeld aan betaling/Confirmed, zodat een beheerder de teller niet kan omzeilen door cash niet als betaald te markeren.
    /// </summary>
    public DateTime? ActiveSince { get; set; }
    public string? Notes { get; set; }

    public Guid? CampEnrollmentGroupId { get; set; }

    /// <summary>Bedrag van deze deelnemer, vastgelegd bij inschrijving (EUR).</summary>
    public decimal TotalAmount { get; set; }

    /// <summary>Zie <see cref="Enrollment.AnonymizedAt"/>.</summary>
    public DateTime? AnonymizedAt { get; set; }

    /// <summary>
    /// Aanvaarde algemene voorwaarden van de organisatie. Null wanneer er geen golden of de
    /// beheerder de inschrijving zelf toevoegde. Bij een groep aanvaardt de leider voor iedereen.
    /// </summary>
    public Guid? AcceptedTermsVersionId { get; set; }
    public DateTime? TermsAcceptedAt { get; set; }

    // Navigation
    public Camp Camp { get; set; } = null!;
    public ICollection<CampEnrollmentDay> Days { get; set; } = new List<CampEnrollmentDay>();
    public CampEnrollmentGroup? Group { get; set; }
    public ICollection<CampFormResponse> FormResponses { get; set; } = new List<CampFormResponse>();
    public OrganizationTermsVersion? AcceptedTermsVersion { get; set; }
    public ICollection<Payment> Payments { get; set; } = new List<Payment>();
}

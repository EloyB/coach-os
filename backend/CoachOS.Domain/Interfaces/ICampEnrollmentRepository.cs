using CoachOS.Domain.Entities;
using CoachOS.Domain.Models;

namespace CoachOS.Domain.Interfaces;

public interface ICampEnrollmentRepository
{
    Task<CampEnrollment?> GetByIdAsync(Guid id, Guid organizationId, CancellationToken ct = default);

    /// <summary>Inclusief Group + Members (voor betaling: deelnemers tellen).</summary>
    Task<CampEnrollment?> GetByIdWithGroupAsync(Guid id, CancellationToken ct = default);

    /// <summary>Deelnemers (rijen) met actieve status (Pending/Confirmed/PendingPayment) voor capaciteit.</summary>
    Task<int> CountActiveByCampAsync(Guid campId, CancellationToken ct = default);

    /// <summary>Actieve deelnemertellingen per kamp in één query (vermijdt N+1 in lijst-overzicht).</summary>
    /// <summary>
    /// Actieve deelnemers per dagdeel van elke kampdag (hele dag telt in beide dagdelen; geannuleerde
    /// inschrijvingen tellen niet mee). Dagdelen zonder deelnemers ontbreken in het resultaat.
    /// </summary>
    Task<Dictionary<(Guid CampDayId, CoachOS.Domain.Enums.CampDayPart Part), int>> CountActivePerDayPartAsync(
        Guid campId, CancellationToken ct = default);

    Task<Dictionary<Guid, int>> CountActiveByCampsAsync(IEnumerable<Guid> campIds, CancellationToken ct = default);

    /// <summary>Per kamp het aantal deelnemers in het drukste dagdeel (elke voor- of namiddag apart geteld).</summary>
    Task<Dictionary<Guid, int>> PeakPartCountByCampsAsync(IEnumerable<Guid> campIds, CancellationToken ct = default);

    Task<bool> IsDuplicateAsync(Guid campId, string participantEmail, CancellationToken ct = default);

    /// <summary>Zoals <see cref="IsDuplicateAsync"/>, maar de opgegeven inschrijving telt niet mee (bewerken).</summary>
    Task<bool> IsDuplicateExceptAsync(
        Guid campId, string participantEmail, Guid exceptEnrollmentId, CancellationToken ct = default);

    /// <summary>Tracked inschrijving incl. formulierantwoorden (voor bewerken); org-gescoped.</summary>
    Task<CampEnrollment?> GetByIdWithResponsesAsync(
        Guid id, Guid organizationId, CancellationToken ct = default);

    void RemoveFormResponse(CampFormResponse response);

    /// <summary>Verwijdert gekozen dagdelen van een inschrijving (Restrict FK: geen auto-cascade).</summary>
    void RemoveEnrollmentDays(IEnumerable<CampEnrollmentDay> days);

    Task<int> CountActiveByCampGroupsAsync(Guid campId, Guid organizationId, CancellationToken ct = default);

    /// <summary>Alle inschrijvingen van een kamp incl. FormResponses (admin-overzicht).</summary>
    Task<List<CampEnrollment>> GetByCampWithResponsesAsync(Guid campId, Guid organizationId, CancellationToken ct = default);

    /// <summary>Tracked, niet-geannuleerde inschrijvingen van een kamp (voor kamp annuleren); org-gescoped.</summary>
    Task<List<CampEnrollment>> GetActiveByCampAsync(Guid campId, Guid organizationId, CancellationToken ct = default);

    /// <summary>Tracked groep incl. leden (voor annuleren); org-gescoped.</summary>
    Task<CampEnrollmentGroup?> GetGroupWithMembersAsync(Guid groupId, Guid organizationId, CancellationToken ct = default);

    /// <summary>
    /// Zoals <see cref="IEnrollmentRepository.GetConfirmedStudentKeysAsync"/>, voor kampinschrijvingen
    /// (geen geboortedatum; e-mail = <c>ParticipantEmail</c>).
    /// </summary>
    Task<IReadOnlyList<StudentIdentityKey>> GetConfirmedStudentKeysAsync(
        Guid organizationId, DateTime fromUtc, DateTime toUtcExclusive, CancellationToken ct = default);

    Task AddAsync(CampEnrollment enrollment, CancellationToken ct = default);
    Task AddGroupAsync(CampEnrollmentGroup group, CancellationToken ct = default);
    Task AddFormResponseAsync(CampFormResponse response, CancellationToken ct = default);
}

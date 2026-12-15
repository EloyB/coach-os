using CoachOS.Domain.Entities;

namespace CoachOS.Domain.Interfaces;

public interface IOrganizationTermsRepository
{
    /// <summary>De geldende versie met <c>Organization</c> geladen, of null.</summary>
    Task<OrganizationTermsVersion?> GetActiveAsync(Guid organizationId, CancellationToken ct = default);

    /// <summary>Alle versies, nieuwste eerst.</summary>
    Task<List<OrganizationTermsVersion>> GetByOrganizationAsync(Guid organizationId, CancellationToken ct = default);

    Task AddAsync(OrganizationTermsVersion version, CancellationToken ct = default);
}

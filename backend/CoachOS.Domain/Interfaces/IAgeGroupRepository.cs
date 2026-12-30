using CoachOS.Domain.Entities;

namespace CoachOS.Domain.Interfaces;

public interface IAgeGroupRepository
{
    /// <summary>De groepen van de organisatie in lijstvolgorde, met tracking (voor vervangen).</summary>
    Task<List<AgeGroup>> GetByOrganizationAsync(Guid organizationId, CancellationToken ct = default);

    Task<List<AgeGroup>> GetByOrganizationReadOnlyAsync(Guid organizationId, CancellationToken ct = default);

    Task AddRangeAsync(IEnumerable<AgeGroup> groups, CancellationToken ct = default);

    void RemoveRange(IEnumerable<AgeGroup> groups);
}

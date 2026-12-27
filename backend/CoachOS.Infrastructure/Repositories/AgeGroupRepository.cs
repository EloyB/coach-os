using CoachOS.Domain.Entities;
using CoachOS.Domain.Interfaces;
using CoachOS.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CoachOS.Infrastructure.Repositories;

public class AgeGroupRepository(ApplicationDbContext db) : IAgeGroupRepository
{
    public Task<List<AgeGroup>> GetByOrganizationAsync(Guid organizationId, CancellationToken ct = default) =>
        db.AgeGroups.Where(g => g.OrganizationId == organizationId)
            .OrderBy(g => g.SortOrder).ThenBy(g => g.Name).ToListAsync(ct);

    public Task<List<AgeGroup>> GetByOrganizationReadOnlyAsync(Guid organizationId, CancellationToken ct = default) =>
        db.AgeGroups.AsNoTracking().Where(g => g.OrganizationId == organizationId)
            .OrderBy(g => g.SortOrder).ThenBy(g => g.Name).ToListAsync(ct);

    public async Task AddRangeAsync(IEnumerable<AgeGroup> groups, CancellationToken ct = default) =>
        await db.AgeGroups.AddRangeAsync(groups, ct);

    public void RemoveRange(IEnumerable<AgeGroup> groups) => db.AgeGroups.RemoveRange(groups);
}

using CoachOS.Domain.Entities;
using CoachOS.Domain.Interfaces;
using CoachOS.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CoachOS.Infrastructure.Repositories;

public class OrganizationTermsRepository(ApplicationDbContext context) : IOrganizationTermsRepository
{
    public async Task<OrganizationTermsVersion?> GetActiveAsync(Guid organizationId, CancellationToken ct = default)
    {
        return await context.OrganizationTermsVersions
            .AsNoTracking()
            .Include(v => v.Organization)
            .FirstOrDefaultAsync(v => v.OrganizationId == organizationId && context.OrganizationSettings
                .Any(s => s.OrganizationId == organizationId && s.ActiveTermsVersionId == v.Id), ct);
    }

    public async Task<List<OrganizationTermsVersion>> GetByOrganizationAsync(Guid organizationId, CancellationToken ct = default)
    {
        return await context.OrganizationTermsVersions
            .AsNoTracking()
            .Where(v => v.OrganizationId == organizationId)
            .OrderByDescending(v => v.Version)
            .ToListAsync(ct);
    }

    public async Task AddAsync(OrganizationTermsVersion version, CancellationToken ct = default)
    {
        await context.OrganizationTermsVersions.AddAsync(version, ct);
    }
}

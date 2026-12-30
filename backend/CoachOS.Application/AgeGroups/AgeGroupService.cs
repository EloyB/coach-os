using CoachOS.Application.AgeGroups.DTOs;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Interfaces;
using CoachOS.Domain.Models;

namespace CoachOS.Application.AgeGroups;

public class AgeGroupService(IAgeGroupRepository repo, IUnitOfWork unitOfWork) : IAgeGroupService
{
    public async Task<Result<AgeGroupsDto>> GetAsync(Guid organizationId, CancellationToken ct = default)
    {
        List<AgeGroup> groups = await repo.GetByOrganizationReadOnlyAsync(organizationId, ct);
        return Result<AgeGroupsDto>.Ok(ToDto(groups));
    }

    public async Task<Result<AgeGroupsDto>> ReplaceAsync(
        Guid organizationId, SaveAgeGroupsRequest request, CancellationToken ct = default)
    {
        List<AgeGroup> existing = await repo.GetByOrganizationAsync(organizationId, ct);
        repo.RemoveRange(existing);

        // Jongste groep eerst; een groep zonder ondergrens staat vooraan, zonder bovengrens achteraan.
        List<AgeGroup> created = request.Groups
            .OrderBy(g => g.MinAge ?? -1).ThenBy(g => g.MaxAge ?? int.MaxValue).ThenBy(g => g.Name)
            .Select((g, i) => new AgeGroup
            {
                Id = Guid.NewGuid(),
                OrganizationId = organizationId,
                Name = g.Name.Trim(),
                MinAge = g.MinAge,
                MaxAge = g.MaxAge,
                Color = g.Color,
                SortOrder = i,
            })
            .ToList();
        await repo.AddRangeAsync(created, ct);
        await unitOfWork.SaveChangesAsync(ct);

        return Result<AgeGroupsDto>.Ok(ToDto(created));
    }

    private static AgeGroupsDto ToDto(IEnumerable<AgeGroup> groups) =>
        new(groups.Select(g => new AgeGroupDto(g.Name, g.MinAge, g.MaxAge, g.Color)).ToList());
}

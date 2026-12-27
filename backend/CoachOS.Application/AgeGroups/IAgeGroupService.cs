using CoachOS.Application.AgeGroups.DTOs;
using CoachOS.Domain.Models;

namespace CoachOS.Application.AgeGroups;

public interface IAgeGroupService
{
    Task<Result<AgeGroupsDto>> GetAsync(Guid organizationId, CancellationToken ct = default);

    /// <summary>Vervangt alle groepen van de organisatie. De lijst wordt gesorteerd op minimumleeftijd.</summary>
    Task<Result<AgeGroupsDto>> ReplaceAsync(Guid organizationId, SaveAgeGroupsRequest request, CancellationToken ct = default);
}

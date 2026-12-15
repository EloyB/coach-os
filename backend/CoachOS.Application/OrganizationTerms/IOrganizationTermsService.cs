using CoachOS.Application.OrganizationTerms.DTOs;
using CoachOS.Domain.Models;

namespace CoachOS.Application.OrganizationTerms;

public interface IOrganizationTermsService
{
    Task<Result<OrganizationTermsDto>> GetAsync(Guid organizationId, CancellationToken ct = default);

    Task<Result<OrganizationTermsDto>> SaveAsync(
        Guid organizationId, Guid userId, SaveOrganizationTermsRequest request, CancellationToken ct = default);

    /// <summary>Zet de voorwaarden uit. De versies blijven bewaard.</summary>
    Task<Result<OrganizationTermsDto>> DeactivateAsync(Guid organizationId, CancellationToken ct = default);
}

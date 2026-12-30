using System.Text.RegularExpressions;
using CoachOS.Application.Abstractions;
using CoachOS.Application.Common;
using CoachOS.Application.OrganizationTerms.DTOs;
using CoachOS.Domain.Common;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Interfaces;
using CoachOS.Domain.Models;

namespace CoachOS.Application.OrganizationTerms;

public class OrganizationTermsService(
    IOrganizationTermsRepository termsRepo,
    IOrganizationSettingsRepository settingsRepo,
    IOrganizationRepository organizations,
    IRichTextSanitizer sanitizer,
    IUnitOfWork unitOfWork) : IOrganizationTermsService
{
    public async Task<Result<OrganizationTermsDto>> GetAsync(Guid organizationId, CancellationToken ct = default)
    {
        var organization = await organizations.GetByIdAsync(organizationId, ct: ct);
        if (organization is null)
            return Result<OrganizationTermsDto>.Fail(new Error(ErrorCodes.NotFound, "Organisatie niet gevonden."));

        var settings = await settingsRepo.GetByOrganizationReadOnlyAsync(organizationId, ct);
        var versions = await termsRepo.GetByOrganizationAsync(organizationId, ct);

        return Result<OrganizationTermsDto>.Ok(new OrganizationTermsDto(
            organization.Name, settings?.ActiveTermsVersionId, versions.Select(TermsVersionDto.From).ToList()));
    }

    public async Task<Result<OrganizationTermsDto>> SaveAsync(
        Guid organizationId, Guid userId, SaveOrganizationTermsRequest request, CancellationToken ct = default)
    {
        var type = request.Type == "link" ? OrganizationTermsType.Link : OrganizationTermsType.Text;
        var url = type == OrganizationTermsType.Link ? request.Url!.Trim() : null;
        var content = type == OrganizationTermsType.Text ? sanitizer.Sanitize(request.Content!).Trim() : null;

        // Na het saneren kan er niets leesbaars overblijven (lege alinea's, enkel een script).
        if (content is not null && string.IsNullOrWhiteSpace(Regex.Replace(content, "<[^>]*>|&nbsp;", " ")))
            return Result<OrganizationTermsDto>.Fail(
                new Error(ErrorCodes.Validation, "Schrijf de tekst van de voorwaarden."));

        var settings = await settingsRepo.GetByOrganizationAsync(organizationId, ct);
        if (settings is null)
        {
            settings = new Domain.Entities.OrganizationSettings { OrganizationId = organizationId };
            await settingsRepo.AddAsync(settings, ct);
        }

        var versions = await termsRepo.GetByOrganizationAsync(organizationId, ct);
        var active = versions.FirstOrDefault(v => v.Id == settings.ActiveTermsVersionId);

        // Ongewijzigd opslaan mag spelers met een open formulier niet opnieuw laten aanvinken.
        if (active is null || active.Type != type || active.Url != url || active.Content != content)
        {
            OrganizationTermsVersion version = new()
            {
                Id = Guid.NewGuid(),
                OrganizationId = organizationId,
                Version = versions.Select(v => v.Version).DefaultIfEmpty().Max() + 1,
                Type = type,
                Url = url,
                Content = content,
                CreatedByUserId = userId,
            };
            await termsRepo.AddAsync(version, ct);
            settings.ActiveTermsVersionId = version.Id;
            try
            {
                await unitOfWork.SaveChangesAsync(ct);
            }
            catch (Exception ex) when (DatabaseErrors.IsUniqueViolation(ex))
            {
                // Twee beheerders tegelijk: hetzelfde versienummer.
                return Result<OrganizationTermsDto>.Fail(new Error(
                    ErrorCodes.Conflict, "De voorwaarden zijn net door iemand anders gewijzigd. Herlaad de pagina."));
            }
        }

        return await GetAsync(organizationId, ct);
    }

    public async Task<Result<OrganizationTermsDto>> DeactivateAsync(Guid organizationId, CancellationToken ct = default)
    {
        var settings = await settingsRepo.GetByOrganizationAsync(organizationId, ct);
        if (settings?.ActiveTermsVersionId is not null)
        {
            settings.ActiveTermsVersionId = null;
            await unitOfWork.SaveChangesAsync(ct);
        }

        return await GetAsync(organizationId, ct);
    }
}

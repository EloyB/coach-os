using CoachOS.Domain.Entities;

namespace CoachOS.Application.OrganizationTerms.DTOs;

/// <param name="Type">"link" of "text".</param>
public record SaveOrganizationTermsRequest(string Type, string? Url, string? Content);

public record TermsVersionDto(Guid Id, int Version, string Type, string? Url, string? Content, DateTime CreatedAt)
{
    public static TermsVersionDto From(OrganizationTermsVersion v) =>
        new(v.Id, v.Version, v.Type.ToString().ToLowerInvariant(), v.Url, v.Content, v.CreatedAt);
}

public record OrganizationTermsDto(string OrganizationName, Guid? ActiveVersionId, List<TermsVersionDto> Versions);

/// <summary>Wat het publieke inschrijfformulier nodig heeft om akkoord te vragen.</summary>
public record PublicTermsDto(Guid VersionId, string OrganizationName, string Type, string? Url, string? Content)
{
    public static PublicTermsDto? From(OrganizationTermsVersion? v) => v is null
        ? null
        : new(v.Id, v.Organization.Name, v.Type.ToString().ToLowerInvariant(), v.Url, v.Content);
}

/// <summary>Wat bij een inschrijving aanvaard werd, voor de beheerder.</summary>
public record AcceptedTermsDto(int Version, string Type, string? Url, DateTime AcceptedAt)
{
    public static AcceptedTermsDto? From(OrganizationTermsVersion? v, DateTime? acceptedAt) =>
        v is null || acceptedAt is null
            ? null
            : new(v.Version, v.Type.ToString().ToLowerInvariant(), v.Url, acceptedAt.Value);
}

namespace CoachOS.Application.AgeGroups.DTOs;

/// <param name="Color">Een waarde uit <c>AgeGroupColors.All</c>, bv. "emerald".</param>
public record AgeGroupDto(string Name, int? MinAge, int? MaxAge, string Color);

/// <summary>De groepen van de organisatie. Leeg = de organisatie gebruikt de standaardgroepen van CoachOS.</summary>
public record AgeGroupsDto(List<AgeGroupDto> Groups);

/// <summary>Vervangt de hele lijst. Een lege lijst zet de organisatie terug op de standaardgroepen.</summary>
public record SaveAgeGroupsRequest(List<AgeGroupDto> Groups);

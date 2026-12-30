using CoachOS.Application.OrganizationTerms.DTOs;

namespace CoachOS.Application.Camps.DTOs;

/// <param name="MaxParticipants">Null = geen maximum, of de club verbergt het aantal.</param>
/// <param name="ParticipantCount">Null = de club verbergt het aantal; <paramref name="IsFull"/> is dan het enige dat over de bezetting meegaat.</param>
public record PublicCampDto(
    Guid Id, string Name, string? Description, int? Level, decimal Price,
    string StartDate, string EndDate, DateTime RegistrationDeadline,
    string TennisClubName, int? MaxParticipants, int? ParticipantCount, bool IsFull, List<CampDayDto> Days,
    List<CampPriceDto> Prices, PublicTermsDto? Terms = null, bool IsCancelled = false);

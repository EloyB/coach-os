namespace CoachOS.Application.Camps.DTOs;

public record CampDetailDto(
    Guid Id, string Name, string? Description, Guid TennisClubId, string TennisClubName,
    int? Level, decimal Price, string StartDate, string EndDate, DateTime RegistrationDeadline,
    int? MaxParticipants, int ParticipantCount, bool IsActive, List<CampDayDto> Days,
    List<CampPriceDto> Prices, bool IsCancelled, string? CancellationReason,
    bool AcceptOnlinePayment = true, bool AcceptManualPayment = true,
    bool ShowParticipantCount = true);

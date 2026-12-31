namespace CoachOS.Application.Camps.DTOs;

public record CampDetailDto(
    Guid Id, string Name, string? Description, Guid TennisClubId, string TennisClubName,
    int? Level, decimal DayPrice, decimal HalfDayPrice, bool AllowHalfDays,
    string StartDate, string EndDate, DateTime RegistrationDeadline,
    int? MaxParticipants, int ParticipantCount, bool IsActive, List<CampDayDto> Days,
    bool IsCancelled, string? CancellationReason,
    bool AcceptOnlinePayment = true, bool AcceptManualPayment = true,
    int PeakPartCount = 0);

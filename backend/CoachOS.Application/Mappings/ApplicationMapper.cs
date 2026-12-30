using CoachOS.Domain.Common;
using CoachOS.Application.Enrollments.DTOs;
using CoachOS.Application.LessonSerie.DTOs;
using CoachOS.Application.OrganizationSettings.DTOs;
using CoachOS.Application.StandaloneLessons.DTOs;
using CoachOS.Application.TennisClubs.DTOs;
using CoachOS.Application.TrainerAvailabilities.DTOs;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using Riok.Mapperly.Abstractions;

namespace CoachOS.Application.Mappings;

[Mapper]
public partial class ApplicationMapper
{
    public Domain.Entities.LessonSerie ToLessonSerie(CreateLessonSerieRequest request, Guid organizationId)
    {
        return new Domain.Entities.LessonSerie
        {
            OrganizationId = organizationId,
            Name = request.Name,
            Description = request.Description,
            Level = request.Level.HasValue ? (LessonLevel)request.Level.Value : null,
            Price = request.Price,
            StartDate = DateOnly.ParseExact(request.StartDate, "yyyy-MM-dd"),
            EndDate = DateOnly.ParseExact(request.EndDate, "yyyy-MM-dd"),
            RegistrationDeadline = DateTime.SpecifyKind(request.RegistrationDeadline, DateTimeKind.Utc),
            TennisClubId = request.TennisClubId,
            MaxRegistrations = request.MaxRegistrations,
            MinAge = request.MinAge,
            MaxAge = request.MaxAge,
            MinimumAvailableSlots = request.MinimumAvailableSlots,
            IsActive = true,
            AllowSoloEnrollment = request.AllowSoloEnrollment,
            AllowGroupEnrollment = request.AllowGroupEnrollment,
            ShowEnrollmentCount = request.ShowEnrollmentCount,
            AcceptOnlinePayment = request.AcceptOnlinePayment,
            AcceptManualPayment = request.AcceptManualPayment,
        };
    }

    public LessonSerieDto ToLessonSerieDto(Domain.Entities.LessonSerie ls, int lessonCount, int enrolledCount = 0)
    {
        int totalCapacity = ls.MaxRegistrations ?? 0;
        return new LessonSerieDto
        {
            Id = ls.Id,
            OrganizationId = ls.OrganizationId,
            Name = ls.Name,
            Description = ls.Description,
            Level = ls.Level.HasValue ? (int)ls.Level.Value : null,
            Price = ls.Price,
            StartDate = ls.StartDate.ToString("yyyy-MM-dd"),
            EndDate = ls.EndDate.ToString("yyyy-MM-dd"),
            RegistrationDeadline = ls.RegistrationDeadline,
            IsActive = ls.IsActive,
            MaxRegistrations = ls.MaxRegistrations,
            MinAge = ls.MinAge,
            MaxAge = ls.MaxAge,
            MinimumAvailableSlots = ls.MinimumAvailableSlots,
            MaxGroupSize = GroupSizeRules.SeriesMax(ls.WeeklyTemplate.Select(w => w.MaxStudents)),
            MaxGroupSizeIsOpenEnded = GroupSizeRules.HasLargeSlots(ls.WeeklyTemplate.Select(w => w.MaxStudents)),
            LessonCount = lessonCount,
            EnrolledCount = enrolledCount,
            TotalCapacity = totalCapacity,
            CreatedAt = ls.CreatedAt,
            TennisClubId = ls.TennisClubId,
            TennisClubName = ls.TennisClub?.Name ?? string.Empty,
            TennisClubAddress = ls.TennisClub?.Address ?? string.Empty,
            AllowSoloEnrollment = ls.AllowSoloEnrollment,
            AllowGroupEnrollment = ls.AllowGroupEnrollment,
            ShowEnrollmentCount = ls.ShowEnrollmentCount,
            AcceptOnlinePayment = ls.AcceptOnlinePayment,
            AcceptManualPayment = ls.AcceptManualPayment,
        };
    }

    public LessonDto ToLessonDto(Lesson lesson, Guid seriesId)
    {
        return new LessonDto
        {
            Id = lesson.Id,
            LessonSerieId = seriesId,
            TrainerId = lesson.TrainerId,
            Date = lesson.Date.ToString("yyyy-MM-dd"),
            StartTime = lesson.StartTime.ToString("HH:mm"),
            EndTime = lesson.EndTime.ToString("HH:mm"),
            CourtName = lesson.CourtName,
            Level = lesson.Level.HasValue ? (int)lesson.Level.Value : null,
            MaxStudents = lesson.MaxStudents,
            Notes = lesson.Notes,
            IsCancelled = lesson.IsCancelled,
            CancellationReason = lesson.CancellationReason,
            WeeklyTemplateEntryId = lesson.WeeklyTemplateEntryId,
        };
    }

    public Lesson ToLesson(CreateLessonRequest request, Domain.Entities.LessonSerie series)
    {
        var date = DateOnly.ParseExact(request.Date, "yyyy-MM-dd");
        var startTime = TimeOnly.ParseExact(request.StartTime, "HH:mm");
        var endTime = TimeOnly.ParseExact(request.EndTime, "HH:mm");

        return new Lesson
        {
            OrganizationId = series.OrganizationId,
            LessonSerieId = series.Id,
            TrainerId = request.TrainerId,
            CourtName = request.CourtName,
            Date = date,
            StartTime = startTime,
            EndTime = endTime,
            Level = request.Level.HasValue ? (LessonLevel)request.Level.Value : null,
            MaxStudents = request.MaxStudents,
            Notes = request.Notes,
            IsCancelled = false,
        };
    }

    public WeeklyTemplateEntry ToWeeklyTemplateEntry(WeeklyTemplateEntryRequest request, Domain.Entities.LessonSerie series)
    {
        return new WeeklyTemplateEntry
        {
            LessonSerieId = series.Id,
            DayOfWeek = request.DayOfWeek,
            StartTime = TimeOnly.ParseExact(request.StartTime, "HH:mm"),
            EndTime = TimeOnly.ParseExact(request.EndTime, "HH:mm"),
            TrainerId = request.TrainerId,
            CourtName = request.CourtName,
            MaxStudents = request.MaxStudents,
            MinAge = request.MinAge,
            MaxAge = request.MaxAge,
        };
    }

    public WeeklyTemplateEntryDto ToWeeklyTemplateEntryDto(WeeklyTemplateEntry entry)
    {
        return new WeeklyTemplateEntryDto
        {
            Id = entry.Id,
            DayOfWeek = entry.DayOfWeek,
            StartTime = entry.StartTime.ToString("HH:mm"),
            EndTime = entry.EndTime.ToString("HH:mm"),
            TrainerId = entry.TrainerId,
            CourtName = entry.CourtName,
            MaxStudents = entry.MaxStudents,
            MinAge = entry.MinAge,
            MaxAge = entry.MaxAge,
        };
    }

    public PublicTimeSlotDto ToPublicTimeSlotDto(WeeklyTemplateEntry entry)
    {
        return new PublicTimeSlotDto
        {
            Id = entry.Id,
            DayOfWeek = entry.DayOfWeek,
            StartTime = entry.StartTime.ToString("HH:mm"),
            EndTime = entry.EndTime.ToString("HH:mm"),
            CourtName = entry.CourtName,
            MaxStudents = entry.MaxStudents,
            MinAge = entry.MinAge,
            MaxAge = entry.MaxAge,
        };
    }

    public TennisClubDto ToTennisClubDto(TennisClub club)
    {
        return new TennisClubDto
        {
            Id = club.Id,
            Name = club.Name,
            Address = club.Address,
        };
    }

    public OrganizationSettingsDto ToOrganizationSettingsDto(
        Domain.Entities.OrganizationSettings settings,
        int currentUserUpcomingLessonsAsTrainer)
    {
        return new OrganizationSettingsDto(
            settings.AdminsActAsTrainers,
            currentUserUpcomingLessonsAsTrainer);
    }

    public InvitationDto ToInvitationDto(LessonInvitation invitation)
    {
        return new InvitationDto
        {
            Id = invitation.Id,
            Email = invitation.Email,
            FirstName = invitation.FirstName,
            Status = (int)invitation.Status,
            InvitationSentAt = invitation.InvitationSentAt,
            RespondedAt = invitation.RespondedAt,
        };
    }

    public TrainerAvailability ToTrainerAvailability(CreateTrainerAvailabilityRequest request, Guid organizationId)
        => new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = organizationId,
            TrainerId = request.TrainerId,
            TennisClubId = request.TennisClubId,
            DayOfWeek = request.DayOfWeek,
            StartTime = TimeOnly.ParseExact(request.StartTime, "HH:mm"),
            EndTime = TimeOnly.ParseExact(request.EndTime, "HH:mm"),
            IsActive = true,
        };

    public TrainerAvailabilityDto ToTrainerAvailabilityDto(TrainerAvailability availability)
        => new(
            availability.Id,
            availability.TrainerId,
            availability.TennisClubId,
            availability.TennisClub?.Name,
            availability.DayOfWeek,
            availability.StartTime.ToString("HH\\:mm"),
            availability.EndTime.ToString("HH\\:mm"));
}

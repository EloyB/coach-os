using CoachOS.Infrastructure.Security;
using CoachOS.Application.Abstractions;
using CoachOS.Application.LessonSerie;
using CoachOS.Application.LessonSerie.DTOs;
using CoachOS.Application.Mappings;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Interfaces;
using CoachOS.Domain.Models;
using AwesomeAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using NUnit.Framework;

namespace CoachOS.Tests.Services;

/// <summary>
/// Reikwijdte van een lesmoment-wijziging: "slot" past tijd/trainer/baan/capaciteit toe op
/// het hele weekslot (WeeklyTemplateEntry + alle niet-geannuleerde lessen), zodat de planning
/// — die de template leest — meegaat. "lesson" raakt enkel die ene les.
/// </summary>
[TestFixture]
public class LessonSlotScopeUpdateTests
{
    private Mock<ILessonSerieRepository> _serieRepo = null!;
    private Mock<ILessonRepository> _lessonRepo = null!;
    private Mock<IEnrollmentRepository> _enrollmentRepo = null!;
    private Mock<ITennisClubRepository> _tennisClubRepo = null!;
    private Mock<IUserLookupService> _userLookup = null!;
    private Mock<IEmailService> _emailService = null!;
    private Mock<IMollieConnectionRepository> _mollieConnectionRepo = null!;
    private Mock<IScheduleAssignmentRepository> _scheduleAssignmentRepo = null!;
    private Mock<ITimeSlotPreferenceRepository> _timeSlotPreferenceRepo = null!;
    private Mock<ILessonInvitationRepository> _invitationRepo = null!;
    private Mock<IUnitOfWork> _unitOfWork = null!;
    private ApplicationMapper _mapper = null!;
    private LessonSerieService _service = null!;

    private static readonly Guid OrgId = Guid.NewGuid();

    [SetUp]
    public void SetUp()
    {
        _serieRepo = new Mock<ILessonSerieRepository>();
        _lessonRepo = new Mock<ILessonRepository>();
        _enrollmentRepo = new Mock<IEnrollmentRepository>();
        _tennisClubRepo = new Mock<ITennisClubRepository>();
        _userLookup = new Mock<IUserLookupService>();
        _emailService = new Mock<IEmailService>();
        _mollieConnectionRepo = new Mock<IMollieConnectionRepository>();
        _scheduleAssignmentRepo = new Mock<IScheduleAssignmentRepository>();
        _timeSlotPreferenceRepo = new Mock<ITimeSlotPreferenceRepository>();
        _invitationRepo = new Mock<ILessonInvitationRepository>();
        _unitOfWork = new Mock<IUnitOfWork>();
        _mapper = new ApplicationMapper();

        _service = new LessonSerieService(
            _serieRepo.Object, _lessonRepo.Object, _enrollmentRepo.Object,
            _tennisClubRepo.Object, _userLookup.Object, _emailService.Object,
            _mollieConnectionRepo.Object, _scheduleAssignmentRepo.Object,
            _timeSlotPreferenceRepo.Object, _invitationRepo.Object,
            _unitOfWork.Object, TimeProvider.System, _mapper,
            new RichTextSanitizer(),
            NullLogger<LessonSerieService>.Instance);

        _userLookup
            .Setup(u => u.IsActiveTrainerAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        // Geen trainer-/baan-conflicten.
        _lessonRepo
            .Setup(r => r.FindTrainerConflictAsync(
                It.IsAny<Guid>(), It.IsAny<DateOnly>(), It.IsAny<TimeOnly>(), It.IsAny<TimeOnly>(),
                It.IsAny<Guid?>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((Lesson?)null);
        _lessonRepo
            .Setup(r => r.FindCourtConflictAsync(
                It.IsAny<Guid>(), It.IsAny<string>(), It.IsAny<DateOnly>(), It.IsAny<TimeOnly>(),
                It.IsAny<TimeOnly>(), It.IsAny<Guid?>(), It.IsAny<Guid?>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((Lesson?)null);
    }

    private (LessonSerie Series, Lesson Edited, Lesson Sibling, Lesson CancelledSibling, WeeklyTemplateEntry Entry)
        BuildSlotScenario()
    {
        Guid seriesId = Guid.NewGuid();
        WeeklyTemplateEntry entry = new()
        {
            Id = Guid.NewGuid(), LessonSerieId = seriesId, DayOfWeek = 0,
            StartTime = new TimeOnly(18, 0), EndTime = new TimeOnly(19, 0), MaxStudents = 4,
        };
        Lesson edited = new()
        {
            Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = seriesId,
            Date = new DateOnly(2026, 12, 7), StartTime = new TimeOnly(18, 0), EndTime = new TimeOnly(19, 0),
            MaxStudents = 4, WeeklyTemplateEntryId = entry.Id,
        };
        Lesson sibling = new()
        {
            Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = seriesId,
            Date = new DateOnly(2026, 12, 14), StartTime = new TimeOnly(18, 0), EndTime = new TimeOnly(19, 0),
            MaxStudents = 4, WeeklyTemplateEntryId = entry.Id,
        };
        Lesson cancelledSibling = new()
        {
            Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = seriesId,
            Date = new DateOnly(2026, 12, 21), StartTime = new TimeOnly(18, 0), EndTime = new TimeOnly(19, 0),
            MaxStudents = 4, WeeklyTemplateEntryId = entry.Id, IsCancelled = true,
        };
        LessonSerie series = new()
        {
            Id = seriesId, OrganizationId = OrgId, Name = "Reeks", TennisClubId = Guid.NewGuid(),
            WeeklyTemplate = new List<WeeklyTemplateEntry> { entry },
            Lessons = new List<Lesson> { edited, sibling, cancelledSibling },
        };
        _serieRepo
            .Setup(r => r.GetByIdAsync(seriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _lessonRepo
            .Setup(r => r.GetByIdAsync(edited.Id, seriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(edited);
        return (series, edited, sibling, cancelledSibling, entry);
    }

    private static UpdateLessonRequest ChangeEndTo1930(string applyTo) => new()
    {
        StartTime = "18:00", EndTime = "19:30", MaxStudents = 4, ApplyTo = applyTo,
    };

    [Test]
    public async Task UpdateLessonAsync_SlotScope_UpdatesTemplateAndActiveSiblings()
    {
        (LessonSerie series, Lesson edited, Lesson sibling, Lesson cancelledSibling, WeeklyTemplateEntry entry) =
            BuildSlotScenario();

        Result<LessonDto> result = await _service.UpdateLessonAsync(
            series.Id, edited.Id, OrgId, ChangeEndTo1930("slot"), CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        // Template mee → de planning (die de template leest) toont voortaan 1,5u.
        entry.EndTime.Should().Be(new TimeOnly(19, 30));
        edited.EndTime.Should().Be(new TimeOnly(19, 30));
        sibling.EndTime.Should().Be(new TimeOnly(19, 30));
        // Geannuleerde les blijft ongemoeid.
        cancelledSibling.EndTime.Should().Be(new TimeOnly(19, 0));
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task UpdateLessonAsync_LessonScope_LeavesTemplateAndSiblingsUnchanged()
    {
        (LessonSerie series, Lesson edited, Lesson sibling, Lesson _, WeeklyTemplateEntry entry) =
            BuildSlotScenario();

        Result<LessonDto> result = await _service.UpdateLessonAsync(
            series.Id, edited.Id, OrgId, ChangeEndTo1930("lesson"), CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        edited.EndTime.Should().Be(new TimeOnly(19, 30));
        // Enkel deze les → template + zusjes ongemoeid; planning blijft 1u tonen (verwacht bij deze scope).
        entry.EndTime.Should().Be(new TimeOnly(19, 0));
        sibling.EndTime.Should().Be(new TimeOnly(19, 0));
    }

    [Test]
    public async Task UpdateLessonAsync_SlotScope_WithSlotAge_SetsTheAgeOnTheTemplate()
    {
        (LessonSerie series, Lesson edited, _, _, WeeklyTemplateEntry entry) = BuildSlotScenario();
        UpdateLessonRequest request = new() { ApplyTo = "slot", SlotAge = new LessonSlotAgeDto(5, 7) };

        Result<LessonDto> result = await _service.UpdateLessonAsync(series.Id, edited.Id, OrgId, request, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        entry.MinAge.Should().Be(5);
        entry.MaxAge.Should().Be(7);
    }

    [Test]
    public async Task UpdateLessonAsync_SlotScope_WithEmptySlotAge_ClearsTheLimits()
    {
        (LessonSerie series, Lesson edited, _, _, WeeklyTemplateEntry entry) = BuildSlotScenario();
        entry.MinAge = 5;
        entry.MaxAge = 7;
        UpdateLessonRequest request = new() { ApplyTo = "slot", SlotAge = new LessonSlotAgeDto(null, null) };

        Result<LessonDto> result = await _service.UpdateLessonAsync(series.Id, edited.Id, OrgId, request, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        entry.MinAge.Should().BeNull();
        entry.MaxAge.Should().BeNull();
    }

    [Test]
    public async Task UpdateLessonAsync_LessonScope_WithSlotAge_IsRefused()
    {
        (LessonSerie series, Lesson edited, _, _, WeeklyTemplateEntry entry) = BuildSlotScenario();
        UpdateLessonRequest request = new() { ApplyTo = "lesson", SlotAge = new LessonSlotAgeDto(5, 7) };

        Result<LessonDto> result = await _service.UpdateLessonAsync(series.Id, edited.Id, OrgId, request, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        entry.MinAge.Should().BeNull();
    }

    [Test]
    public async Task UpdateLessonAsync_SlotAge_BySomeoneElseThanAnAdmin_IsRefused()
    {
        (LessonSerie series, Lesson edited, _, _, WeeklyTemplateEntry entry) = BuildSlotScenario();
        Guid trainerId = Guid.NewGuid();
        edited.TrainerId = trainerId;
        UpdateLessonRequest request = new() { ApplyTo = "slot", SlotAge = new LessonSlotAgeDto(5, 7) };

        Result<LessonDto> result = await _service.UpdateLessonAsync(
            series.Id, edited.Id, OrgId, request, CancellationToken.None, actingTrainerId: trainerId);

        result.IsSuccess.Should().BeFalse();
        entry.MinAge.Should().BeNull();
    }

    // ── UpdateWeekSlotAsync (vanuit planning-view) ────────────────────────────

    [Test]
    public async Task UpdateWeekSlotAsync_UpdatesTemplateAndActiveLessons()
    {
        (LessonSerie series, Lesson edited, Lesson sibling, Lesson cancelledSibling, WeeklyTemplateEntry entry) =
            BuildSlotScenario();
        UpdateWeekSlotRequest request = new() { StartTime = "18:00", EndTime = "19:30", MaxStudents = 6 };

        Result result = await _service.UpdateWeekSlotAsync(series.Id, entry.Id, OrgId, request, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        entry.EndTime.Should().Be(new TimeOnly(19, 30));
        entry.MaxStudents.Should().Be(6);
        edited.EndTime.Should().Be(new TimeOnly(19, 30));
        sibling.EndTime.Should().Be(new TimeOnly(19, 30));
        cancelledSibling.EndTime.Should().Be(new TimeOnly(19, 0));
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task UpdateWeekSlotAsync_ScopesCourtConflictCheckToSeriesClub()
    {
        // Regressie: het wijzigen van een weekslot-baan mag alleen botsen met lessen van dezelfde
        // club. Zonder deze scoping flipt "Baan 2" om 19u bij club A onterecht tegen een gelijknamige
        // baan bij club B binnen dezelfde organisatie.
        (LessonSerie series, _, _, _, WeeklyTemplateEntry entry) = BuildSlotScenario();
        UpdateWeekSlotRequest request = new() { StartTime = "18:00", EndTime = "19:30", MaxStudents = 6, CourtName = "Baan 2" };

        await _service.UpdateWeekSlotAsync(series.Id, entry.Id, OrgId, request, CancellationToken.None);

        _lessonRepo.Verify(r => r.FindCourtConflictAsync(
            OrgId, "Baan 2", It.IsAny<DateOnly>(), It.IsAny<TimeOnly>(), It.IsAny<TimeOnly>(),
            It.IsAny<Guid?>(), series.TennisClubId, It.IsAny<CancellationToken>()), Times.AtLeastOnce);
    }

    // ── DeleteLessonAsync (wholeSlot) ─────────────────────────────────────────

    private (Guid SeriesId, Lesson Lesson, WeeklyTemplateEntry Entry) SetupSlotForDelete(
        ScheduleAssignmentStatus? assignmentStatus)
    {
        Guid seriesId = Guid.NewGuid();
        WeeklyTemplateEntry entry = new()
        {
            Id = Guid.NewGuid(), LessonSerieId = seriesId, DayOfWeek = 0,
            StartTime = new TimeOnly(18, 0), EndTime = new TimeOnly(19, 0),
        };
        Lesson l1 = new() { Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = seriesId, WeeklyTemplateEntryId = entry.Id };
        Lesson l2 = new() { Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = seriesId, WeeklyTemplateEntryId = entry.Id };
        LessonSerie series = new()
        {
            Id = seriesId, OrganizationId = OrgId, Name = "R", TennisClubId = Guid.NewGuid(),
            WeeklyTemplate = new List<WeeklyTemplateEntry> { entry },
            Lessons = new List<Lesson> { l1, l2 },
        };
        // De les die de gebruiker verwijdert (met leeg Enrollments) — aparte instance, zoals in productie.
        Lesson deleteTarget = new() { Id = l1.Id, OrganizationId = OrgId, LessonSerieId = seriesId, WeeklyTemplateEntryId = entry.Id };
        _lessonRepo
            .Setup(r => r.GetByIdWithEnrollmentsAsync(l1.Id, seriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(deleteTarget);
        _serieRepo
            .Setup(r => r.GetByIdAsync(seriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        List<ScheduleAssignment> assignments = assignmentStatus is ScheduleAssignmentStatus st
            ? new List<ScheduleAssignment> { new() { Id = Guid.NewGuid(), WeeklyTemplateEntryId = entry.Id, Status = st } }
            : new List<ScheduleAssignment>();
        _scheduleAssignmentRepo
            .Setup(r => r.GetBySeriesAsync(seriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(assignments);
        _timeSlotPreferenceRepo
            .Setup(r => r.GetBySeriesAsync(seriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TimeSlotPreference>
            {
                new() { Id = Guid.NewGuid(), WeeklyTemplateEntryId = entry.Id },
            });
        return (seriesId, l1, entry);
    }

    [Test]
    public async Task DeleteLessonAsync_WholeSlot_NoConfirmed_RemovesSlotWithChildrenInOneSave()
    {
        (Guid seriesId, Lesson lesson, WeeklyTemplateEntry entry) = SetupSlotForDelete(ScheduleAssignmentStatus.Proposed);

        Result result = await _service.DeleteLessonAsync(seriesId, lesson.Id, OrgId, wholeSlot: true, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        _scheduleAssignmentRepo.Verify(r => r.RemoveRange(It.IsAny<IEnumerable<ScheduleAssignment>>()), Times.Once);
        _timeSlotPreferenceRepo.Verify(r => r.RemoveRange(It.IsAny<IEnumerable<TimeSlotPreference>>()), Times.Once);
        _lessonRepo.Verify(r => r.DeleteRangeAsync(
            It.Is<IEnumerable<Lesson>>(ls => ls.Count() == 2), It.IsAny<CancellationToken>()), Times.Once);
        _serieRepo.Verify(r => r.DeleteWeeklyTemplateRangeAsync(
            It.Is<IEnumerable<WeeklyTemplateEntry>>(e => e.Contains(entry)), It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task DeleteLessonAsync_WholeSlot_ConfirmedAssignment_ReturnsConflictAndDeletesNothing()
    {
        (Guid seriesId, Lesson lesson, WeeklyTemplateEntry _) = SetupSlotForDelete(ScheduleAssignmentStatus.Confirmed);

        Result result = await _service.DeleteLessonAsync(seriesId, lesson.Id, OrgId, wholeSlot: true, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Conflict);
        _serieRepo.Verify(r => r.DeleteWeeklyTemplateRangeAsync(
            It.IsAny<IEnumerable<WeeklyTemplateEntry>>(), It.IsAny<CancellationToken>()), Times.Never);
        _lessonRepo.Verify(r => r.DeleteRangeAsync(
            It.IsAny<IEnumerable<Lesson>>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task DeleteLessonAsync_WholeSlot_LinkedEnrollment_ReturnsConflictAndDeletesNothing()
    {
        (Guid seriesId, Lesson lesson, WeeklyTemplateEntry _) = SetupSlotForDelete(ScheduleAssignmentStatus.Proposed);
        // Een les van het slot heeft nog een rechtstreeks gekoppelde inschrijving (Enrollment.LessonId, Restrict).
        _enrollmentRepo
            .Setup(r => r.AnyByLessonIdsAsync(It.IsAny<IReadOnlyCollection<Guid>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        Result result = await _service.DeleteLessonAsync(seriesId, lesson.Id, OrgId, wholeSlot: true, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Conflict);
        _lessonRepo.Verify(r => r.DeleteRangeAsync(
            It.IsAny<IEnumerable<Lesson>>(), It.IsAny<CancellationToken>()), Times.Never);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task DeleteLessonAsync_WholeSlot_LinkedInvitation_ReturnsConflictAndDeletesNothing()
    {
        (Guid seriesId, Lesson lesson, WeeklyTemplateEntry _) = SetupSlotForDelete(ScheduleAssignmentStatus.Proposed);
        // Een les van het slot heeft nog een uitnodiging (LessonInvitation.LessonId, Restrict).
        _invitationRepo
            .Setup(r => r.AnyByLessonIdsAsync(It.IsAny<IReadOnlyCollection<Guid>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        Result result = await _service.DeleteLessonAsync(seriesId, lesson.Id, OrgId, wholeSlot: true, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Conflict);
        _lessonRepo.Verify(r => r.DeleteRangeAsync(
            It.IsAny<IEnumerable<Lesson>>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    // ── Conflictchecks bij slot-wijziging (fix: whole-slot updates sloegen ze over) ──

    [Test]
    public async Task UpdateWeekSlotAsync_TrainerConflict_ReturnsConflictAndDoesNotSave()
    {
        (LessonSerie series, _, _, _, WeeklyTemplateEntry entry) = BuildSlotScenario();
        Guid trainerId = Guid.NewGuid();
        // Eén van de geraakte lessen botst met een bestaande les van dezelfde trainer.
        _lessonRepo
            .Setup(r => r.FindTrainerConflictAsync(trainerId, It.IsAny<DateOnly>(), It.IsAny<TimeOnly>(),
                It.IsAny<TimeOnly>(), It.IsAny<Guid?>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Lesson
            {
                Id = Guid.NewGuid(), Date = new DateOnly(2026, 12, 14),
                StartTime = new TimeOnly(18, 0), EndTime = new TimeOnly(19, 30),
            });
        UpdateWeekSlotRequest request = new()
        {
            StartTime = "18:00", EndTime = "19:30", MaxStudents = 6, TrainerId = trainerId,
        };

        Result result = await _service.UpdateWeekSlotAsync(series.Id, entry.Id, OrgId, request, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Conflict);
        entry.EndTime.Should().Be(new TimeOnly(19, 0)); // niets gemuteerd
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task UpdateWeekSlotAsync_MalformedTime_ReturnsValidationNotUnhandled()
    {
        (LessonSerie series, _, _, _, WeeklyTemplateEntry entry) = BuildSlotScenario();
        // "25:00" matcht wel HH:mm-vorm maar is geen geldige tijd → mag geen FormatException/500 geven.
        UpdateWeekSlotRequest request = new() { StartTime = "25:00", EndTime = "26:00", MaxStudents = 4 };

        Result result = await _service.UpdateWeekSlotAsync(series.Id, entry.Id, OrgId, request, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Validation);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task UpdateLessonAsync_SlotScope_SiblingCourtConflict_ReturnsConflict()
    {
        (LessonSerie series, Lesson edited, Lesson sibling, _, WeeklyTemplateEntry entry) = BuildSlotScenario();
        // Bewerkte les (7 dec) is baanvrij, maar de zusterles (14 dec) botst op dezelfde baan.
        _lessonRepo
            .Setup(r => r.FindCourtConflictAsync(OrgId, "Baan 1", new DateOnly(2026, 12, 14),
                It.IsAny<TimeOnly>(), It.IsAny<TimeOnly>(), It.IsAny<Guid?>(), It.IsAny<Guid?>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Lesson
            {
                Id = Guid.NewGuid(), Date = new DateOnly(2026, 12, 14),
                StartTime = new TimeOnly(18, 0), EndTime = new TimeOnly(19, 30),
            });
        UpdateLessonRequest request = new()
        {
            StartTime = "18:00", EndTime = "19:30", MaxStudents = 4, CourtName = "Baan 1", ApplyTo = "slot",
        };

        Result<LessonDto> result = await _service.UpdateLessonAsync(
            series.Id, edited.Id, OrgId, request, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Conflict);
        // Propagatie afgebroken vóór mutatie: template + zusje ongemoeid, niets opgeslagen.
        entry.EndTime.Should().Be(new TimeOnly(19, 0));
        sibling.EndTime.Should().Be(new TimeOnly(19, 0));
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    // ── Rechten: een trainer past enkel zijn eigen les aan ────────────────────

    private static readonly Guid MyTrainerId = Guid.NewGuid();

    private (LessonSerie Series, Lesson Edited) BuildOwnLesson()
    {
        (LessonSerie series, Lesson edited, _, _, _) = BuildSlotScenario();
        edited.TrainerId = MyTrainerId;
        return (series, edited);
    }

    [Test]
    public async Task UpdateLessonAsync_TrainerEditsOwnLesson_Succeeds()
    {
        (LessonSerie series, Lesson edited) = BuildOwnLesson();
        UpdateLessonRequest request = new()
        {
            TrainerId = MyTrainerId, StartTime = "18:00", EndTime = "19:00", Notes = "Neem extra ballen mee",
        };

        Result<LessonDto> result = await _service.UpdateLessonAsync(
            series.Id, edited.Id, OrgId, request, CancellationToken.None, actingTrainerId: MyTrainerId);

        result.IsSuccess.Should().BeTrue();
        edited.Notes.Should().Be("Neem extra ballen mee");
    }

    [Test]
    public async Task UpdateLessonAsync_TrainerEditsLessonOfAnotherTrainer_IsForbidden()
    {
        (LessonSerie series, Lesson edited) = BuildOwnLesson();
        UpdateLessonRequest request = new() { TrainerId = MyTrainerId, Notes = "kaapt de les" };

        Result<LessonDto> result = await _service.UpdateLessonAsync(
            series.Id, edited.Id, OrgId, request, CancellationToken.None, actingTrainerId: Guid.NewGuid());

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Forbidden);
        edited.Notes.Should().BeNull();
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task UpdateLessonAsync_TrainerReassignsOwnLessonToAnotherTrainer_IsForbidden()
    {
        (LessonSerie series, Lesson edited) = BuildOwnLesson();
        UpdateLessonRequest request = new() { TrainerId = Guid.NewGuid() };

        Result<LessonDto> result = await _service.UpdateLessonAsync(
            series.Id, edited.Id, OrgId, request, CancellationToken.None, actingTrainerId: MyTrainerId);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Forbidden);
        edited.TrainerId.Should().Be(MyTrainerId);
    }

    [Test]
    public async Task UpdateLessonAsync_TrainerCancelsOwnLessonWithoutTrainerInRequest_KeepsAssignment()
    {
        (LessonSerie series, Lesson edited) = BuildOwnLesson();
        _scheduleAssignmentRepo
            .Setup(r => r.GetBySeriesAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ScheduleAssignment>());

        // De UI stuurt bij annuleren enkel isCancelled + reden, zonder trainerId.
        Result<LessonDto> result = await _service.UpdateLessonAsync(
            series.Id, edited.Id, OrgId,
            new UpdateLessonRequest { IsCancelled = true, CancellationReason = "Ziek" },
            CancellationToken.None, actingTrainerId: MyTrainerId);

        result.IsSuccess.Should().BeTrue();
        edited.IsCancelled.Should().BeTrue();
        // Een trainer kan zichzelf niet ontkoppelen, ook niet per ongeluk via een lege trainerId.
        edited.TrainerId.Should().Be(MyTrainerId);
    }

    [Test]
    public async Task UpdateLessonAsync_AdminCancelWithoutTrainerInRequest_KeepsExistingBehaviour()
    {
        (LessonSerie series, Lesson edited) = BuildOwnLesson();
        _scheduleAssignmentRepo
            .Setup(r => r.GetBySeriesAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ScheduleAssignment>());

        Result<LessonDto> result = await _service.UpdateLessonAsync(
            series.Id, edited.Id, OrgId,
            new UpdateLessonRequest { IsCancelled = true }, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        edited.IsCancelled.Should().BeTrue();
    }

    [Test]
    public async Task UpdateLessonAsync_TrainerChangesWholeWeeklySlot_IsForbidden()
    {
        (LessonSerie series, Lesson edited) = BuildOwnLesson();
        UpdateLessonRequest request = new()
        {
            TrainerId = MyTrainerId, StartTime = "18:00", EndTime = "19:30", ApplyTo = "slot",
        };

        Result<LessonDto> result = await _service.UpdateLessonAsync(
            series.Id, edited.Id, OrgId, request, CancellationToken.None, actingTrainerId: MyTrainerId);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Forbidden);
        edited.EndTime.Should().Be(new TimeOnly(19, 0));
    }

    [Test]
    public async Task UpdateLessonAsync_AdminCanReassignAndChangeWholeSlot()
    {
        (LessonSerie series, Lesson edited) = BuildOwnLesson();
        Guid newTrainer = Guid.NewGuid();
        UpdateLessonRequest request = new()
        {
            TrainerId = newTrainer, StartTime = "18:00", EndTime = "19:30", ApplyTo = "slot",
        };

        Result<LessonDto> result = await _service.UpdateLessonAsync(
            series.Id, edited.Id, OrgId, request, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        edited.TrainerId.Should().Be(newTrainer);
    }
}

using AwesomeAssertions;
using CoachOS.Application.Abstractions;
using CoachOS.Application.Enrollments.DTOs;
using CoachOS.Application.Enrollments.Submit;
using CoachOS.Application.Planning;
using CoachOS.Application.Planning.DTOs;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Interfaces;
using CoachOS.Domain.Models;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using NUnit.Framework;

namespace CoachOS.Tests.Services;

/// <summary>
/// Leeftijdsgrenzen per weekslot (#418): planner, handmatig inplannen, markering en publieke inschrijving.
/// Leeftijd geldt op de startdatum van de reeks (1 mei 2026).
/// </summary>
[TestFixture]
public class SlotAgeLimitTests
{
    private static readonly Guid OrgId = Guid.NewGuid();
    private static readonly Guid SeriesId = Guid.NewGuid();
    private static readonly Guid KidsSlot = Guid.NewGuid();   // 3 tot 6 jaar
    private static readonly Guid AdultSlot = Guid.NewGuid();  // vanaf 16
    private static readonly Guid OpenSlot = Guid.NewGuid();   // geen grenzen

    private static readonly DateOnly Kid = new(2022, 3, 1);     // 4 jaar op 2026-05-01
    private static readonly DateOnly Adult = new(1990, 6, 1);   // 35 jaar

    private LessonSerie _series = null!;

    [SetUp]
    public void SetUp()
    {
        _series = new LessonSerie
        {
            Id = SeriesId, OrganizationId = OrgId, Name = "Mix", MinAge = 3, MaxAge = 99,
            StartDate = new DateOnly(2026, 5, 1), EndDate = new DateOnly(2026, 7, 31),
            PlanningStatus = PlanningStatus.Enrollment, MinimumAvailableSlots = 2,
            WeeklyTemplate =
            [
                new WeeklyTemplateEntry { Id = KidsSlot, LessonSerieId = SeriesId, DayOfWeek = 1, MaxStudents = 4, MinAge = 3, MaxAge = 6 },
                new WeeklyTemplateEntry { Id = AdultSlot, LessonSerieId = SeriesId, DayOfWeek = 2, MaxStudents = 4, MinAge = 16 },
            ],
        };
    }

    private static Enrollment Person(string name, DateOnly? dob, int max = 4, Guid? groupId = null) => new()
    {
        Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId, StudentName = name,
        DateOfBirth = dob, Status = EnrollmentStatus.Confirmed, MaxGroupSize = max, EnrollmentGroupId = groupId,
    };

    private static TimeSlotPreference Pref(Enrollment e, Guid slot, SlotPreference p = SlotPreference.Available)
        => new() { EnrollmentId = e.Id, WeeklyTemplateEntryId = slot, Preference = p };

    // ── Planner ──────────────────────────────────────────────────────────────

    private async Task<List<ScheduleAssignment>> Plan(
        List<Enrollment> enrollments, List<EnrollmentGroup> groups, List<TimeSlotPreference> prefs)
    {
        Mock<ILessonSerieRepository> seriesRepo = new();
        Mock<IEnrollmentRepository> enrollmentRepo = new();
        Mock<IEnrollmentGroupRepository> groupRepo = new();
        Mock<ITimeSlotPreferenceRepository> prefRepo = new();
        Mock<IScheduleAssignmentRepository> assignmentRepo = new();
        List<ScheduleAssignment> added = [];
        assignmentRepo.Setup(r => r.AddRangeAsync(It.IsAny<IEnumerable<ScheduleAssignment>>(), It.IsAny<CancellationToken>()))
            .Callback<IEnumerable<ScheduleAssignment>, CancellationToken>((a, _) => added = a.ToList())
            .Returns(Task.CompletedTask);
        assignmentRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ScheduleAssignment>());
        seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(_series);
        enrollmentRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(enrollments);
        groupRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(groups);
        prefRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(prefs);

        PlanningService service = new(
            seriesRepo.Object, enrollmentRepo.Object, groupRepo.Object, prefRepo.Object, assignmentRepo.Object,
            new Mock<IUnitOfWork>().Object, new Mock<IUserLookupService>().Object);
        await service.GenerateProposalAsync(SeriesId, OrgId);
        return added;
    }

    [Test]
    public async Task Planner_PutsKidAndAdultInTheirOwnSlots_EvenWhenBothAcceptEverything()
    {
        Enrollment kid = Person("Kind", Kid);
        Enrollment adult = Person("Volwassene", Adult);
        List<TimeSlotPreference> prefs =
        [
            Pref(kid, KidsSlot), Pref(kid, AdultSlot, SlotPreference.Preferred),
            Pref(adult, KidsSlot, SlotPreference.Preferred), Pref(adult, AdultSlot),
        ];

        List<ScheduleAssignment> added = await Plan([kid, adult], [], prefs);

        added.Should().HaveCount(2);
        added.Single(a => a.EnrollmentId == kid.Id).WeeklyTemplateEntryId.Should().Be(KidsSlot);
        added.Single(a => a.EnrollmentId == adult.Id).WeeklyTemplateEntryId.Should().Be(AdultSlot);
    }

    [Test]
    public async Task Planner_GroupIsOnlyPlacedWhereEveryMemberFits()
    {
        // Ouder (35) met kind (4): geen enkel slot past voor allebei, dus de groep blijft onverplaatst.
        Guid groupId = Guid.NewGuid();
        Enrollment parent = Person("Ouder", Adult, 2, groupId);
        Enrollment child = Person("Kind", Kid, 2, groupId);
        EnrollmentGroup group = new()
        {
            Id = groupId, OrganizationId = OrgId, LessonSerieId = SeriesId, Name = "Gezin",
            LeaderEnrollmentId = parent.Id, Members = [parent, child],
        };
        List<TimeSlotPreference> prefs =
        [
            Pref(parent, KidsSlot), Pref(parent, AdultSlot), Pref(child, KidsSlot), Pref(child, AdultSlot),
        ];

        List<ScheduleAssignment> added = await Plan([parent, child], [group], prefs);

        added.Should().BeEmpty("het slot moet voor elk lid passen");
    }

    [Test]
    public async Task Planner_SlotsWithoutLimits_AndPeopleWithoutBirthDate_BehaveAsBefore()
    {
        _series.WeeklyTemplate = [new WeeklyTemplateEntry { Id = OpenSlot, LessonSerieId = SeriesId, DayOfWeek = 1, MaxStudents = 4 }];
        Enrollment unknown = Person("Onbekend", null);
        Enrollment kid = Person("Kind", Kid);

        List<ScheduleAssignment> added = await Plan([unknown, kid], [], [Pref(unknown, OpenSlot), Pref(kid, OpenSlot)]);

        added.Select(a => a.WeeklyTemplateEntryId).Should().OnlyContain(id => id == OpenSlot).And.HaveCount(2);
    }

    // ── Handmatig inplannen ──────────────────────────────────────────────────

    private (AssignmentService Service, List<ScheduleAssignment> Existing, Mock<IEnrollmentRepository> EnrollmentRepo,
        Mock<IScheduleAssignmentRepository> AssignmentRepo) BuildAssignmentService()
    {
        Mock<ILessonSerieRepository> seriesRepo = new();
        Mock<IEnrollmentRepository> enrollmentRepo = new();
        Mock<IScheduleAssignmentRepository> assignmentRepo = new();
        List<ScheduleAssignment> existing = [];
        seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(_series);
        assignmentRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(() => existing);
        AssignmentService service = new(
            seriesRepo.Object, enrollmentRepo.Object, new Mock<IEnrollmentGroupRepository>().Object, assignmentRepo.Object,
            new Mock<IUnitOfWork>().Object, new Mock<IEmailService>().Object, NullLogger<AssignmentService>.Instance);
        return (service, existing, enrollmentRepo, assignmentRepo);
    }

    [Test]
    public async Task Manual_AdultOnKidsSlot_IsBlockedHard_EvenWhenTheMaxWarningIsAcknowledged()
    {
        var (service, _, enrollmentRepo, assignmentRepo) = BuildAssignmentService();
        Enrollment adult = Person("Volwassene", Adult);
        enrollmentRepo.Setup(r => r.GetByIdAsync(adult.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(adult);

        Result<Guid> result = await service.CreateAssignmentAsync(
            SeriesId,
            new CreateAssignmentRequest { EnrollmentId = adult.Id, WeeklyTemplateEntryId = KidsSlot, AcknowledgeExceedsMaxGroupSize = true },
            OrgId);

        result.IsSuccess.Should().BeFalse();
        result.Errors[0].Code.Should().Be(ErrorCodes.Validation, "een harde blokkade is een 400, geen bevestigbare 409");
        result.Errors[0].Message.Should().Contain("Volwassene (35 jaar)").And.Contain("3 tot 6 jaar");
        assignmentRepo.Verify(r => r.AddRangeAsync(It.IsAny<IEnumerable<ScheduleAssignment>>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task Manual_KidOnKidsSlot_AndPersonWithoutBirthDate_AreAllowed()
    {
        var (service, _, enrollmentRepo, _) = BuildAssignmentService();
        Enrollment kid = Person("Kind", Kid);
        Enrollment unknown = Person("Onbekend", null);
        enrollmentRepo.Setup(r => r.GetByIdAsync(kid.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(kid);
        enrollmentRepo.Setup(r => r.GetByIdAsync(unknown.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(unknown);

        (await service.CreateAssignmentAsync(SeriesId,
            new CreateAssignmentRequest { EnrollmentId = kid.Id, WeeklyTemplateEntryId = KidsSlot }, OrgId)).IsSuccess.Should().BeTrue();
        (await service.CreateAssignmentAsync(SeriesId,
            new CreateAssignmentRequest { EnrollmentId = unknown.Id, WeeklyTemplateEntryId = KidsSlot }, OrgId)).IsSuccess.Should().BeTrue();
    }

    [Test]
    public async Task Manual_MovingAnAssignmentToASlotThatDoesNotFit_IsBlocked()
    {
        var (service, existing, _, assignmentRepo) = BuildAssignmentService();
        Enrollment adult = Person("Volwassene", Adult);
        ScheduleAssignment assignment = new()
        {
            Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId, WeeklyTemplateEntryId = AdultSlot,
            EnrollmentId = adult.Id, Enrollment = adult, Status = ScheduleAssignmentStatus.Proposed,
        };
        existing.Add(assignment);
        assignmentRepo.Setup(r => r.GetByIdAsync(assignment.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(assignment);

        Result<bool> result = await service.UpdateAssignmentAsync(
            SeriesId, assignment.Id, new UpdateAssignmentRequest { WeeklyTemplateEntryId = KidsSlot }, OrgId);

        result.IsSuccess.Should().BeFalse();
        result.Errors[0].Code.Should().Be(ErrorCodes.Validation);
        assignment.WeeklyTemplateEntryId.Should().Be(AdultSlot, "er is niets verplaatst");
    }

    // ── Markering ────────────────────────────────────────────────────────────

    [Test]
    public void Conflicts_FlagsSomeoneWhoSitsInASlotOutsideTheirAge()
    {
        Enrollment adult = Person("Volwassene", Adult);
        Enrollment kid = Person("Kind", Kid);
        List<ScheduleAssignment> assignments =
        [
            new() { WeeklyTemplateEntryId = KidsSlot, EnrollmentId = adult.Id, Enrollment = adult, Status = ScheduleAssignmentStatus.Confirmed },
            new() { WeeklyTemplateEntryId = KidsSlot, EnrollmentId = kid.Id, Enrollment = kid, Status = ScheduleAssignmentStatus.Confirmed },
        ];

        List<PlanningConflictDto> conflicts = PlanningProposalBuilder.BuildConflicts(
            [adult, kid], assignments, _series.WeeklyTemplate.ToList(), new(), _series.StartDate);

        PlanningConflictDto flagged = conflicts.Should().ContainSingle(c => c.Type == "age_outside_slot").Subject;
        flagged.EnrollmentId.Should().Be(adult.Id);
        flagged.Message.Should().Contain("Volwassene (35 jaar)").And.Contain("3 tot 6 jaar");
    }

    // ── Publieke inschrijving ────────────────────────────────────────────────

    private static SubmitEnrollmentRequest Request(DateOnly dob, params (Guid Slot, SlotPreference Pref)[] prefs) => new()
    {
        StudentName = "Deelnemer", StudentEmail = "d@test.be", DateOfBirth = dob.ToString("yyyy-MM-dd"),
        TimeSlotPreferences = prefs.Select(p => new TimeSlotPreferenceDto
        {
            WeeklyTemplateEntryId = p.Slot, Preference = (int)p.Pref,
        }).ToList(),
    };

    [Test]
    public void Submit_ChoosingASlotOutsideYourAge_IsRejected()
    {
        Error? error = SubmissionRules.FirstViolation(Submission.From(
            _series, null, Request(Adult, (KidsSlot, SlotPreference.Available), (AdultSlot, SlotPreference.Available))));

        error.Should().NotBeNull();
        error!.Message.Should().Contain("35 jaar").And.Contain("3 tot 6 jaar");
    }

    [Test]
    public void Submit_MinimumAvailableSlots_OnlyCountsSlotsThatFitYou()
    {
        // De reeks eist 2 tijdvakken, maar een kind heeft er maar 1 te kiezen: dat volstaat.
        Error? error = SubmissionRules.FirstViolation(Submission.From(
            _series, null, Request(Kid, (KidsSlot, SlotPreference.Available), (AdultSlot, SlotPreference.Unavailable))));

        error.Should().BeNull();
    }

    [Test]
    public void Submit_GroupMustFitEverySlotItChooses()
    {
        SubmitEnrollmentRequest request = Request(Adult, (AdultSlot, SlotPreference.Available)) with
        {
            EnrollmentType = "group",
            GroupMembers = [new GroupMemberDto { StudentName = "Kind", DateOfBirth = "2022-03-01" }],
        };

        Error? error = SubmissionRules.FirstViolation(Submission.From(_series, null, request));

        error.Should().NotBeNull("het kind past niet in het volwassenenslot");
        error!.Message.Should().Contain("Kind (4 jaar)").And.Contain("vanaf 16 jaar");
    }
}

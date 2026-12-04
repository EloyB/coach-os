using CoachOS.Application.Abstractions;
using CoachOS.Application.Enrollments;
using CoachOS.Application.Enrollments.DTOs;
using CoachOS.Application.Mappings;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Interfaces;
using CoachOS.Domain.Models;
using AwesomeAssertions;
using Microsoft.Extensions.Logging;
using Moq;
using NUnit.Framework;

namespace CoachOS.Tests.Services;

[TestFixture]
public class EnrollmentPriceOptionTests
{
    private Mock<IEnrollmentRepository> _enrollmentRepo = null!;
    private Mock<IEnrollmentFormRepository> _enrollmentFormRepo = null!;
    private Mock<ILessonSerieRepository> _lessonSeriesRepo = null!;
    private Mock<IEnrollmentGroupRepository> _enrollmentGroupRepo = null!;
    private Mock<IPaymentRepository> _paymentRepo = null!;
    private Mock<ITimeSlotPreferenceRepository> _timeSlotPreferenceRepo = null!;
    private Mock<IOrganizationSettingsRepository> _orgSettingsRepo = null!;
    private Mock<IEmailOutboxRepository> _emailOutboxRepository = null!;
    private Mock<ILessonSeriePriceRepository> _priceRepo = null!;
    private Mock<ILogger<EnrollmentService>> _logger = null!;
    private Mock<IUnitOfWork> _unitOfWork = null!;
    private ApplicationMapper _mapper = null!;
    private EnrollmentService _service = null!;

    private static readonly Guid OrgId = Guid.NewGuid();
    private static readonly Guid SeriesId = Guid.NewGuid();
    private static readonly Guid OptionA = Guid.NewGuid();
    private static readonly Guid OptionB = Guid.NewGuid();

    [SetUp]
    public void SetUp()
    {
        _enrollmentRepo = new Mock<IEnrollmentRepository>();
        _enrollmentFormRepo = new Mock<IEnrollmentFormRepository>();
        _lessonSeriesRepo = new Mock<ILessonSerieRepository>();
        _enrollmentGroupRepo = new Mock<IEnrollmentGroupRepository>();
        _paymentRepo = new Mock<IPaymentRepository>();
        _paymentRepo
            .Setup(r => r.GetLatestByEnrollmentIdsAsync(
                It.IsAny<IEnumerable<Guid>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Dictionary<Guid, Payment>());
        _paymentRepo
            .Setup(r => r.GetLatestStatusByEnrollmentIdsAsync(
                It.IsAny<IEnumerable<Guid>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Dictionary<Guid, PaymentStatus>());
        _timeSlotPreferenceRepo = new Mock<ITimeSlotPreferenceRepository>();
        _orgSettingsRepo = new Mock<IOrganizationSettingsRepository>();
        _emailOutboxRepository = new Mock<IEmailOutboxRepository>();
        _priceRepo = new Mock<ILessonSeriePriceRepository>();
        _logger = new Mock<ILogger<EnrollmentService>>();
        _unitOfWork = new Mock<IUnitOfWork>();
        _mapper = new ApplicationMapper();

        _service = new EnrollmentService(
            _enrollmentRepo.Object, _enrollmentFormRepo.Object, _lessonSeriesRepo.Object,
            _enrollmentGroupRepo.Object, _paymentRepo.Object, _timeSlotPreferenceRepo.Object,
            _orgSettingsRepo.Object,
            new Mock<IOrganizationTermsRepository>().Object,
            _emailOutboxRepository.Object, _priceRepo.Object,
            CoachOS.Tests.TestHelpers.ScheduleAssignmentRepositoryStub.NoneAwaitingConfirmation(),
            _unitOfWork.Object, _mapper, _logger.Object,
            TimeProvider.System);

        // Geen duplicaat; reeks bevat OptionA en OptionB.
        _enrollmentRepo
            .Setup(r => r.IsDuplicateParticipantExceptAsync(
                It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<string>(), It.IsAny<string>(),
                It.IsAny<DateOnly?>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        _priceRepo
            .Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<LessonSeriePrice>
            {
                new() { Id = OptionA, LessonSerieId = SeriesId, Label = "Groep van 3", TotalPrice = 100 },
                new() { Id = OptionB, LessonSerieId = SeriesId, Label = "Groep van 4", TotalPrice = 90 },
            });
    }

    private static Enrollment SoloEnrollment(EnrollmentStatus status, Guid? option) => new()
    {
        Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId,
        StudentName = "Lars Peeters", ContactEmail = "lars@test.local", DateOfBirth = new DateOnly(2000, 1, 1),
        Status = status, SelectedPriceOptionId = option,
    };

    private static UpdateBasicEnrollmentRequest Request(Guid? option) => new()
    {
        StudentName = "Lars Peeters", ContactEmail = "lars@test.local",
        DateOfBirth = "2000-01-01", IsOpenToGrouping = false, SelectedPriceOptionId = option,
    };

    [Test]
    public async Task Solo_Pending_ChangeOption_Persists()
    {
        Enrollment e = SoloEnrollment(EnrollmentStatus.Pending, OptionA);
        _enrollmentRepo.Setup(r => r.GetByIdAsync(e.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(e);

        Result<LessonSerieEnrollmentDto> result =
            await _service.UpdateBasicEnrollmentAsync(SeriesId, e.Id, OrgId, Request(OptionB), CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        e.SelectedPriceOptionId.Should().Be(OptionB);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task Group_Pending_ChangeOption_AppliesToAllMembers()
    {
        Guid groupId = Guid.NewGuid();
        Enrollment leader = SoloEnrollment(EnrollmentStatus.Pending, OptionA);
        leader.EnrollmentGroupId = groupId;
        Enrollment member = SoloEnrollment(EnrollmentStatus.Pending, OptionA);
        member.EnrollmentGroupId = groupId;
        EnrollmentGroup group = new() { Id = groupId, Members = new List<Enrollment> { leader, member } };
        leader.EnrollmentGroup = group; member.EnrollmentGroup = group;

        _enrollmentRepo.Setup(r => r.GetByIdAsync(leader.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(leader);
        _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(leader.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(leader);

        Result<LessonSerieEnrollmentDto> result =
            await _service.UpdateBasicEnrollmentAsync(SeriesId, leader.Id, OrgId, Request(OptionB), CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        leader.SelectedPriceOptionId.Should().Be(OptionB);
        member.SelectedPriceOptionId.Should().Be(OptionB);
    }

    [Test]
    public async Task Confirmed_WithoutPayment_ChangeOption_Persists()
    {
        // Handmatige inschrijving: meteen Confirmed, nog niets te betalen aangemaakt.
        Enrollment e = SoloEnrollment(EnrollmentStatus.Confirmed, null);
        _enrollmentRepo.Setup(r => r.GetByIdAsync(e.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(e);

        Result<LessonSerieEnrollmentDto> result =
            await _service.UpdateBasicEnrollmentAsync(SeriesId, e.Id, OrgId, Request(OptionB), CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        e.SelectedPriceOptionId.Should().Be(OptionB);
    }

    [TestCase(PaymentStatus.Paid)]
    [TestCase(PaymentStatus.Pending)]
    public async Task Confirmed_WithPayment_ChangeOption_ReturnsConflict(PaymentStatus payment)
    {
        Enrollment e = SoloEnrollment(EnrollmentStatus.Confirmed, OptionA);
        _paymentRepo
            .Setup(r => r.GetLatestStatusByEnrollmentIdsAsync(
                It.IsAny<IEnumerable<Guid>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Dictionary<Guid, PaymentStatus> { [e.Id] = payment });
        _enrollmentRepo.Setup(r => r.GetByIdAsync(e.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(e);

        Result<LessonSerieEnrollmentDto> result =
            await _service.UpdateBasicEnrollmentAsync(SeriesId, e.Id, OrgId, Request(OptionB), CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(x => x.Code == ErrorCodes.Conflict);
        e.SelectedPriceOptionId.Should().Be(OptionA);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task Cancelled_ChangeOption_ReturnsConflict()
    {
        // Frontend maakt geannuleerde inschrijvingen read-only; de backend-gate moet ze ook
        // blokkeren zodat een directe API-call de prijsoptie niet stil wijzigt.
        Enrollment e = SoloEnrollment(EnrollmentStatus.Cancelled, OptionA);
        _enrollmentRepo.Setup(r => r.GetByIdAsync(e.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(e);

        Result<LessonSerieEnrollmentDto> result =
            await _service.UpdateBasicEnrollmentAsync(SeriesId, e.Id, OrgId, Request(OptionB), CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(x => x.Code == ErrorCodes.Conflict);
        e.SelectedPriceOptionId.Should().Be(OptionA);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task PendingPayment_ChangeOption_ReturnsConflict()
    {
        Enrollment e = SoloEnrollment(EnrollmentStatus.PendingPayment, OptionA);
        _enrollmentRepo.Setup(r => r.GetByIdAsync(e.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(e);

        Result<LessonSerieEnrollmentDto> result =
            await _service.UpdateBasicEnrollmentAsync(SeriesId, e.Id, OrgId, Request(OptionB), CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(x => x.Code == ErrorCodes.Conflict);
    }

    [Test]
    public async Task InvalidOption_ReturnsValidation()
    {
        Enrollment e = SoloEnrollment(EnrollmentStatus.Pending, OptionA);
        _enrollmentRepo.Setup(r => r.GetByIdAsync(e.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(e);
        Guid unknown = Guid.NewGuid();

        Result<LessonSerieEnrollmentDto> result =
            await _service.UpdateBasicEnrollmentAsync(SeriesId, e.Id, OrgId, Request(unknown), CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(x => x.Code == ErrorCodes.Validation);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task Confirmed_UnchangedOption_StillUpdatesBasicFields()
    {
        // Optie ongewijzigd → geen gate; basis-update (bv. telefoon) mag gewoon door, ook bij Confirmed.
        Enrollment e = SoloEnrollment(EnrollmentStatus.Confirmed, OptionA);
        _enrollmentRepo.Setup(r => r.GetByIdAsync(e.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(e);
        UpdateBasicEnrollmentRequest req = Request(OptionA) with { StudentPhone = "+32470000000" };

        Result<LessonSerieEnrollmentDto> result =
            await _service.UpdateBasicEnrollmentAsync(SeriesId, e.Id, OrgId, req, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        e.StudentPhone.Should().Be("+32470000000");
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    private (Enrollment Leader, Enrollment Member) ArrangeGroup(Guid? leaderOption, Guid? memberOption)
    {
        var leader = SoloEnrollment(EnrollmentStatus.Pending, leaderOption);
        var member = SoloEnrollment(EnrollmentStatus.Pending, memberOption);
        var group = new EnrollmentGroup { Id = Guid.NewGuid(), Members = new List<Enrollment> { leader, member } };
        foreach (var e in group.Members)
        {
            e.EnrollmentGroupId = group.Id;
            e.EnrollmentGroup = group;
            _enrollmentRepo.Setup(r => r.GetByIdAsync(e.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(e);
            _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(e.Id, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(e);
        }
        return (leader, member);
    }

    private Task<Result<LessonSerieEnrollmentDto>> Update(Enrollment e, Guid? option, bool? toGroup) =>
        _service.UpdateBasicEnrollmentAsync(
            SeriesId, e.Id, OrgId, Request(option) with { ApplyPriceToGroup = toGroup }, CancellationToken.None);

    [Test]
    public async Task Group_MemberScope_ChangesOnlyThatMember()
    {
        var (leader, member) = ArrangeGroup(OptionA, OptionA);

        (await Update(member, OptionB, toGroup: false)).IsSuccess.Should().BeTrue();

        member.SelectedPriceOptionId.Should().Be(OptionB);
        leader.SelectedPriceOptionId.Should().Be(OptionA);
    }

    [Test]
    public async Task Group_MemberScope_ClearingOption_ReturnsValidation()
    {
        var (_, member) = ArrangeGroup(OptionA, OptionA);

        (await Update(member, null, toGroup: false)).IsSuccess.Should().BeFalse();

        member.SelectedPriceOptionId.Should().Be(OptionA);
    }

    [Test]
    public async Task Group_GroupScope_AppliesEvenWhenLeaderAlreadyHasOption()
    {
        var (leader, member) = ArrangeGroup(OptionA, OptionB);

        (await Update(leader, OptionA, toGroup: true)).IsSuccess.Should().BeTrue();

        member.SelectedPriceOptionId.Should().Be(OptionA);
    }

    [Test]
    public async Task Group_UnspecifiedScope_UnchangedOption_KeepsMixedGroup()
    {
        var (leader, member) = ArrangeGroup(OptionA, OptionB);

        (await Update(leader, OptionA, toGroup: null)).IsSuccess.Should().BeTrue();

        member.SelectedPriceOptionId.Should().Be(OptionB);
    }

    // De betaling van een groep staat bij de leider, dus ze zet ook de prijs van elk lid vast.
    [TestCase(true)]
    [TestCase(false)]
    public async Task Group_PaymentOnAnotherMember_LocksBothScopes(bool toGroup)
    {
        var (leader, member) = ArrangeGroup(OptionA, OptionA);
        _paymentRepo
            .Setup(r => r.GetLatestStatusByEnrollmentIdsAsync(
                It.IsAny<IEnumerable<Guid>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Dictionary<Guid, PaymentStatus> { [leader.Id] = PaymentStatus.Paid });

        var result = await Update(member, OptionB, toGroup);

        result.Errors.Should().Contain(x => x.Code == ErrorCodes.Conflict);
        leader.SelectedPriceOptionId.Should().Be(OptionA);
        member.SelectedPriceOptionId.Should().Be(OptionA);
    }

    [Test]
    public async Task Group_MemberScope_FirstOptionInOptionlessGroup_ReturnsValidation()
    {
        var (leader, member) = ArrangeGroup(null, null);

        (await Update(member, OptionA, toGroup: false)).IsSuccess.Should().BeFalse();

        member.SelectedPriceOptionId.Should().BeNull();
        leader.SelectedPriceOptionId.Should().BeNull();
    }

    [Test]
    public async Task Group_GroupScope_CancelledMemberFollows()
    {
        var (leader, member) = ArrangeGroup(null, null);
        member.Status = EnrollmentStatus.Cancelled;

        (await Update(leader, OptionA, toGroup: true)).IsSuccess.Should().BeTrue();

        member.SelectedPriceOptionId.Should().Be(OptionA);
    }
}

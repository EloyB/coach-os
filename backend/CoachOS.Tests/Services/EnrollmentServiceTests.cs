using CoachOS.Application.Abstractions;
using CoachOS.Application.Enrollments;
using CoachOS.Application.Enrollments.DTOs;
using CoachOS.Application.Enrollments.Submit;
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
public class EnrollmentServiceTests
{
    private Mock<IEnrollmentRepository> _enrollmentRepo = null!;
    private Mock<IEnrollmentFormRepository> _enrollmentFormRepo = null!;
    private Mock<ILessonSerieRepository> _lessonSeriesRepo = null!;
    private Mock<IEnrollmentGroupRepository> _enrollmentGroupRepo = null!;
    private Mock<IPaymentRepository> _paymentRepo = null!;
    private Mock<ITimeSlotPreferenceRepository> _timeSlotPreferenceRepo = null!;
    private Mock<IOrganizationSettingsRepository> _orgSettingsRepo = null!;
    private Mock<IUserLookupService> _userLookup = null!;
    private Mock<IEmailService> _emailService = null!;
    private Mock<IEmailOutboxRepository> _emailOutboxRepository = null!;
    private Mock<ILessonSeriePriceRepository> _priceRepo = null!;
    private Mock<IScheduleAssignmentRepository> _scheduleAssignmentRepo = null!;
    private ApplicationMapper _mapper = null!;
    private Mock<ILogger<EnrollmentService>> _logger = null!;
    private Mock<IUnitOfWork> _unitOfWork = null!;
    private EnrollmentService _service = null!;
    private EnrollmentSubmissionService _submitService = null!;

    private static readonly Guid OrgId = Guid.NewGuid();
    private static readonly Guid SeriesId = Guid.NewGuid();
    private static readonly Guid TrainerId = Guid.NewGuid();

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
        _timeSlotPreferenceRepo = new Mock<ITimeSlotPreferenceRepository>();
        _orgSettingsRepo = new Mock<IOrganizationSettingsRepository>();
        _userLookup = new Mock<IUserLookupService>();
        _emailService = new Mock<IEmailService>();
        _emailOutboxRepository = new Mock<IEmailOutboxRepository>();
        _priceRepo = new Mock<ILessonSeriePriceRepository>();
        _scheduleAssignmentRepo = new Mock<IScheduleAssignmentRepository>();
        _scheduleAssignmentRepo
            .Setup(r => r.GetBySeriesAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ScheduleAssignment>());
        _scheduleAssignmentRepo
            .Setup(r => r.GetAwaitingConfirmationParticipantIdsAsync(
                It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync([]);
        _mapper = new ApplicationMapper();
        _logger = new Mock<ILogger<EnrollmentService>>();
        _unitOfWork = new Mock<IUnitOfWork>();

        _service = new EnrollmentService(
            _enrollmentRepo.Object,
            _enrollmentFormRepo.Object,
            _lessonSeriesRepo.Object,
            _enrollmentGroupRepo.Object,
            _paymentRepo.Object,
            _timeSlotPreferenceRepo.Object,
            _orgSettingsRepo.Object,
            new Mock<IOrganizationTermsRepository>().Object,
            _emailOutboxRepository.Object,
            _priceRepo.Object,
            _scheduleAssignmentRepo.Object,
            _unitOfWork.Object,
            _mapper,
            _logger.Object,
            TimeProvider.System);
        _submitService = NewSubmitService(TimeProvider.System);
    }

    private EnrollmentSubmissionService NewSubmitService(TimeProvider clock) => new(
        _lessonSeriesRepo.Object, _enrollmentFormRepo.Object, _orgSettingsRepo.Object, _enrollmentRepo.Object,
        _enrollmentGroupRepo.Object, _emailOutboxRepository.Object, _userLookup.Object, _unitOfWork.Object,
        new Mock<ILogger<EnrollmentSubmissionService>>().Object, clock);

    // ── Helpers ───────────────────────────────────────────────────────────────

    private static LessonSerie BuildActiveSeries(int templateEntries = 0) => new()
    {
        Id = SeriesId,
        OrganizationId = OrgId,
        Name = "Beginners A",
        Level = LessonLevel.Beginner,
        Price = 120m,
        StartDate = DateOnly.FromDateTime(DateTime.Today),
        EndDate = DateOnly.FromDateTime(DateTime.Today.AddMonths(3)),
        RegistrationDeadline = DateTime.UtcNow.AddMonths(1),
        MaxRegistrations = 20,
        IsActive = true,
        Lessons = new List<Lesson>
        {
            new()
            {
                Id = Guid.NewGuid(),
                OrganizationId = OrgId,
                TrainerId = TrainerId,
                Date = DateOnly.FromDateTime(DateTime.Today.AddDays(7)),
                StartTime = TimeOnly.FromTimeSpan(TimeSpan.FromHours(10)),
                EndTime = TimeOnly.FromTimeSpan(TimeSpan.FromHours(11)),
                CourtName = "Baan 1",
            }
        },
        WeeklyTemplate = Enumerable
            .Range(0, templateEntries)
            .Select(i => new WeeklyTemplateEntry
            {
                Id = Guid.NewGuid(),
                LessonSerieId = SeriesId,
                DayOfWeek = i,
                StartTime = new TimeOnly(17, 0),
                EndTime = new TimeOnly(18, 0),
                TrainerId = TrainerId,
                CourtName = $"Baan {i + 1}",
                MaxStudents = 4,
            })
            .ToList(),
    };

    private static EnrollmentForm BuildFormWithFields() => new()
    {
        Id = Guid.NewGuid(),
        OrganizationId = OrgId,
        LessonSerieId = SeriesId,
        Fields = new List<FormField>
        {
            new()
            {
                Id = Guid.NewGuid(),
                Label = "Geboortedatum",
                Type = FormFieldType.Text,
                IsRequired = true,
                Order = 0,
            },
        },
    };

    // ── GetPublicLessonSerieAsync ───────────────────────────────────────────

    [Test]
    public async Task GetPublicLessonSerie_ReturnsDto_WhenFound()
    {
        var series = BuildActiveSeries(templateEntries: 2);
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _enrollmentRepo
            .Setup(r => r.CountActiveBySeriesAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(5);

        var result = await _service.GetPublicLessonSerieAsync(SeriesId);

        result.IsSuccess.Should().BeTrue();
        result.Value!.Name.Should().Be("Beginners A");
        result.Value.EnrollmentCount.Should().Be(5);
        result.Value.MaxRegistrations.Should().Be(20);
        result.Value.WeeklyTemplate.Should().HaveCount(2);
        result.Value.WeeklyTemplate[0].DayOfWeek.Should().Be(0);
        result.Value.WeeklyTemplate[0].MaxStudents.Should().Be(4);
    }

    [TestCase(true, 5, 5, 20, false)]
    [TestCase(true, 20, 20, 20, true)]
    [TestCase(false, 5, null, null, false)]
    [TestCase(false, 20, null, null, true)]
    public async Task GetPublicLessonSerie_SendsCountOnlyWhenVisible_AndAlwaysWhetherFull(
        bool visible, int enrolled, int? expectedCount, int? expectedMax, bool expectedFull)
    {
        var series = BuildActiveSeries();
        series.ShowEnrollmentCount = visible;
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _enrollmentRepo
            .Setup(r => r.CountActiveBySeriesAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrolled);

        var result = await _service.GetPublicLessonSerieAsync(SeriesId);

        result.Value!.EnrollmentCount.Should().Be(expectedCount);
        result.Value.MaxRegistrations.Should().Be(expectedMax);
        result.Value.IsFull.Should().Be(expectedFull);
    }

    [Test]
    public async Task GetPublicLessonSerie_WithoutMaximum_IsNeverFull()
    {
        var series = BuildActiveSeries();
        series.MaxRegistrations = null;
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        var result = await _service.GetPublicLessonSerieAsync(SeriesId);

        result.Value!.IsFull.Should().BeFalse();
    }

    [Test]
    public async Task GetPublicLessonSerie_ReturnsNotFound_WhenMissing()
    {
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((LessonSerie?)null);

        var result = await _service.GetPublicLessonSerieAsync(SeriesId);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.NotFound);
    }

    // ── GetEnrollmentFormAsync ───────────────────────────────────────────────

    [Test]
    public async Task GetEnrollmentForm_ReturnsNull_WhenNoForm()
    {
        _enrollmentFormRepo
            .Setup(r => r.GetBySeriesIdReadOnlyAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((EnrollmentForm?)null);

        var result = await _service.GetEnrollmentFormAsync(SeriesId);

        result.IsSuccess.Should().BeTrue();
        result.Value.Should().BeNull();
    }

    [Test]
    public async Task GetEnrollmentForm_ReturnsDto_WhenExists()
    {
        var form = BuildFormWithFields();
        _enrollmentFormRepo
            .Setup(r => r.GetBySeriesIdReadOnlyAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(form);

        var result = await _service.GetEnrollmentFormAsync(SeriesId);

        result.IsSuccess.Should().BeTrue();
        result.Value.Should().NotBeNull();
        result.Value!.Fields.Should().HaveCount(1);
        result.Value.Fields[0].Label.Should().Be("Geboortedatum");
    }

    [Test]
    public async Task GetPublicTimeSlots_UsesLightweightRepositoryQuery()
    {
        var series = BuildActiveSeries(templateEntries: 2);
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicForTimeSlotsAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        var result = await _service.GetPublicTimeSlotsAsync(SeriesId);

        result.IsSuccess.Should().BeTrue();
        result.Value.Should().HaveCount(2);
        _lessonSeriesRepo.Verify(
            r => r.GetByIdPublicForTimeSlotsAsync(SeriesId, It.IsAny<CancellationToken>()),
            Times.Once);
        _lessonSeriesRepo.Verify(
            r => r.GetByIdPublicAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    [Test]
    public async Task GetPublicTimeSlots_ReturnsNotFound_WhenSeriesMissing()
    {
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicForTimeSlotsAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((LessonSerie?)null);

        var result = await _service.GetPublicTimeSlotsAsync(SeriesId);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.NotFound);
    }

    // ── GetSeriesEnrollmentsAsync ────────────────────────────────────────────

    [Test]
    public async Task GetSeriesEnrollments_ReturnsList()
    {
        List<Enrollment> enrollments = new()
        {
            new()
            {
                Id = Guid.NewGuid(),
                OrganizationId = OrgId,
                LessonSerieId = SeriesId,
                StudentName = "Piet Janssen",
                StudentEmail = "piet@test.be",
                Status = EnrollmentStatus.Confirmed,
                EnrolledAt = DateTime.UtcNow,
                FormResponses = new List<FormResponse>(),
            },
        };

        _enrollmentRepo
            .Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollments);
        _enrollmentGroupRepo
            .Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<EnrollmentGroup>());

        var result =
            await _service.GetSeriesEnrollmentsAsync(SeriesId, OrgId);

        result.IsSuccess.Should().BeTrue();
        result.Value.Should().HaveCount(1);
        result.Value![0].StudentName.Should().Be("Piet Janssen");
        result.Value![0].IsGroupLeader.Should().BeFalse();
        result.Value![0].EnrollmentGroupId.Should().BeNull();
    }

    [Test]
    public async Task GetSeriesEnrollments_IncludesLatestPaymentWithMollieId()
    {
        Guid enrollmentId = Guid.NewGuid();
        DateTime paidAt = new(2026, 9, 5, 12, 54, 24, DateTimeKind.Utc);

        _enrollmentRepo
            .Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Enrollment>
            {
                new()
                {
                    Id = enrollmentId,
                    OrganizationId = OrgId,
                    LessonSerieId = SeriesId,
                    StudentName = "Piet Janssen",
                    Status = EnrollmentStatus.Confirmed,
                    EnrolledAt = DateTime.UtcNow,
                    FormResponses = new List<FormResponse>(),
                },
            });
        _enrollmentGroupRepo
            .Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<EnrollmentGroup>());
        _paymentRepo
            .Setup(r => r.GetLatestByEnrollmentIdsAsync(It.IsAny<IEnumerable<Guid>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Dictionary<Guid, Payment>
            {
                [enrollmentId] = new()
                {
                    EnrollmentId = enrollmentId,
                    Amount = 780m,
                    Status = PaymentStatus.Paid,
                    Method = PaymentMethod.Online,
                    PaidAt = paidAt,
                    MolliePaymentId = "tr_abc123",
                },
            });

        var result = await _service.GetSeriesEnrollmentsAsync(SeriesId, OrgId);

        result.IsSuccess.Should().BeTrue();
        var dto = result.Value!.Single();
        dto.PaymentStatus.Should().Be("Paid");
        dto.PaymentMethod.Should().Be("Online");
        dto.PaymentAmount.Should().Be(780m);
        dto.PaidAt.Should().Be(paidAt);
        dto.MolliePaymentId.Should().Be("tr_abc123");
    }

    [Test]
    public async Task GetSeriesEnrollments_FlagsSoloAndGroupMembersAwaitingConfirmation()
    {
        // Solo: toewijzing op de inschrijving; groep: toewijzing op de groep → elk lid
        // erft de vlag. Inschrijvingen zonder wachtende toewijzing blijven false.
        Guid awaitingSoloId = Guid.NewGuid();
        Guid otherSoloId = Guid.NewGuid();
        Guid groupId = Guid.NewGuid();
        Guid leaderId = Guid.NewGuid();
        Guid memberId = Guid.NewGuid();

        Enrollment Build(Guid id, string name, Guid? group = null) => new()
        {
            Id = id,
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            StudentName = name,
            Status = EnrollmentStatus.Pending,
            EnrolledAt = DateTime.UtcNow,
            EnrollmentGroupId = group,
            FormResponses = new List<FormResponse>(),
        };

        _enrollmentRepo
            .Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Enrollment>
            {
                Build(awaitingSoloId, "Solo wacht"),
                Build(otherSoloId, "Solo zonder planning"),
                Build(leaderId, "Leider", groupId),
                Build(memberId, "Lid", groupId),
            });
        _enrollmentGroupRepo
            .Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<EnrollmentGroup>
            {
                new() { Id = groupId, OrganizationId = OrgId, LessonSerieId = SeriesId, LeaderEnrollmentId = leaderId },
            });
        _scheduleAssignmentRepo
            .Setup(r => r.GetAwaitingConfirmationParticipantIdsAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync([awaitingSoloId, groupId]);

        var result = await _service.GetSeriesEnrollmentsAsync(SeriesId, OrgId);

        result.IsSuccess.Should().BeTrue();
        var byId = result.Value!.ToDictionary(d => d.Id);
        byId[awaitingSoloId].IsAwaitingConfirmation.Should().BeTrue();
        byId[otherSoloId].IsAwaitingConfirmation.Should().BeFalse();
        byId[leaderId].IsAwaitingConfirmation.Should().BeTrue();
        byId[memberId].IsAwaitingConfirmation.Should().BeTrue();
    }

    // ── SaveFormAsync ────────────────────────────────────────────────────────

    [Test]
    public async Task SaveForm_ReturnsNotFound_WhenSeriesMissing()
    {
        _lessonSeriesRepo
            .Setup(r => r.ExistsAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        SaveEnrollmentFormRequest request = new() { Fields = new() };

        var result = await _service.SaveFormAsync(SeriesId, OrgId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.NotFound);
    }

    [Test]
    public async Task SaveForm_CreatesNewForm_WhenNoneExists()
    {
        _lessonSeriesRepo
            .Setup(r => r.ExistsAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        _enrollmentFormRepo
            .Setup(r => r.GetBySeriesIdWithFieldsAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((EnrollmentForm?)null);

        SaveEnrollmentFormRequest request = new()
        {
            Fields = new()
            {
                new() { Label = "Naam ouder", Type = (int)FormFieldType.Text, IsRequired = true },
            },
        };

        var result = await _service.SaveFormAsync(SeriesId, OrgId, request);

        result.IsSuccess.Should().BeTrue();
        _enrollmentFormRepo.Verify(
            r => r.AddAsync(It.IsAny<EnrollmentForm>(), It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task SaveForm_StoresTheScopeOfEachField()
    {
        _lessonSeriesRepo
            .Setup(r => r.ExistsAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        _enrollmentFormRepo
            .Setup(r => r.GetBySeriesIdWithFieldsAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((EnrollmentForm?)null);
        EnrollmentForm? saved = null;
        _enrollmentFormRepo
            .Setup(r => r.AddAsync(It.IsAny<EnrollmentForm>(), It.IsAny<CancellationToken>()))
            .Callback<EnrollmentForm, CancellationToken>((f, _) => saved = f)
            .Returns(Task.CompletedTask);

        SaveEnrollmentFormRequest request = new()
        {
            Fields = new()
            {
                new() { Label = "Ervaring", Type = (int)FormFieldType.Text },
                new() { Label = "Hoe gevonden?", Type = (int)FormFieldType.Text, Scope = (int)FormFieldScope.PerEnrollment },
            },
        };

        var result = await _service.SaveFormAsync(SeriesId, OrgId, request);

        result.IsSuccess.Should().BeTrue();
        saved!.Fields.Select(f => f.Scope).Should().Equal(FormFieldScope.PerParticipant, FormFieldScope.PerEnrollment);
    }

    [Test]
    public async Task GetForm_ReturnsTheScopeOfEachField()
    {
        _enrollmentFormRepo
            .Setup(r => r.GetBySeriesIdReadOnlyAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new EnrollmentForm
            {
                Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId,
                Fields =
                [
                    new FormField { Id = Guid.NewGuid(), Label = "Ervaring", Type = FormFieldType.Text, Order = 0 },
                    new FormField { Id = Guid.NewGuid(), Label = "Hoe gevonden?", Type = FormFieldType.Text, Order = 1, Scope = FormFieldScope.PerEnrollment },
                ],
            });

        var result = await _service.GetEnrollmentFormAsync(SeriesId);

        result.Value!.Fields.Select(f => f.Scope).Should().Equal(0, 1);
    }

    // ── SubmitEnrollmentAsync ────────────────────────────────────────────────

    [Test]
    public async Task SubmitEnrollment_ReturnsNotFound_WhenSeriesMissing()
    {
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((LessonSerie?)null);

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Test",
            StudentEmail = "test@test.be",
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.NotFound);
    }

    [Test]
    public async Task SubmitEnrollment_ReturnsDuplicate_WhenAlreadyEnrolled()
    {
        var series = BuildActiveSeries();
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _enrollmentFormRepo
            .Setup(r => r.GetBySeriesIdReadOnlyAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((EnrollmentForm?)null);
        _enrollmentRepo
            .Setup(r => r.IsDuplicateParticipantAsync(
                SeriesId, "piet@test.be", It.IsAny<string>(),
                It.IsAny<DateOnly?>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Piet",
            StudentEmail = "piet@test.be",
            DateOfBirth = "1990-05-12",
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Conflict);
    }

    [Test]
    public async Task SubmitEnrollment_QueuesNotifications_WithoutSendingEmailInline()
    {
        var series = BuildActiveSeries();
        SetupSuccessfulEnrollment(series, "anna@test.be");

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Anna",
            StudentEmail = "anna@test.be",
            DateOfBirth = "1990-05-12",
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeTrue();
        _emailOutboxRepository.Verify(r => r.AddRangeAsync(
                It.Is<IEnumerable<EmailOutboxMessage>>(messages =>
                    messages.Count() == 2
                    && messages.All(m => m.EnrollmentId == result.Value)
                    && messages.Any(m => m.Type == EmailOutboxMessageTypes.EnrollmentConfirmation)
                    && messages.Any(m => m.Type == EmailOutboxMessageTypes.TrainerNotification)),
                It.IsAny<CancellationToken>()),
            Times.Once);
        _unitOfWork.Verify(
            u => u.CommitTransactionAsync(It.IsAny<CancellationToken>()), Times.Once);
        _emailService.VerifyNoOtherCalls();
    }

    [Test]
    public async Task SubmitEnrollment_Succeeds_WhenValid()
    {
        var series = BuildActiveSeries();
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _enrollmentFormRepo
            .Setup(r => r.GetBySeriesIdReadOnlyAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((EnrollmentForm?)null);
        _enrollmentRepo
            .Setup(r => r.IsDuplicateParticipantAsync(
                SeriesId, It.IsAny<string>(), It.IsAny<string>(),
                It.IsAny<DateOnly?>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        _userLookup
            .Setup(u => u.GetUserInfoByIdAsync(TrainerId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(("Jan Peeters", "jan@coach.be"));

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Anna",
            StudentEmail = "anna@test.be",
            DateOfBirth = "1990-05-12",
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeTrue();
        _enrollmentRepo.Verify(
            r => r.AddAsync(It.Is<Enrollment>(e => e.StudentName == "Anna"), It.IsAny<CancellationToken>()),
            Times.Once);
        _unitOfWork.Verify(u => u.CommitTransactionAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task SubmitEnrollment_ReturnsConflict_WhenMaxRegistrationsReached()
    {
        var series = BuildActiveSeries();
        series.MaxRegistrations = 10;

        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _enrollmentRepo
            .Setup(r => r.CountActiveBySeriesAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(10);

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Anna",
            StudentEmail = "anna@test.be",
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Conflict);
    }

    [Test]
    public async Task SubmitEnrollment_FailsValidation_WhenRequiredFieldMissing()
    {
        var series = BuildActiveSeries();
        var form = BuildFormWithFields();

        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _enrollmentFormRepo
            .Setup(r => r.GetBySeriesIdReadOnlyAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(form);

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Anna",
            StudentEmail = "anna@test.be",
            Responses = new(), // Missing required field response
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Validation);
    }

    // ── Group enrollment tests ───────────────────────────────────────────────

    [Test]
    public async Task SubmitEnrollment_GroupEnrollment_CreatesGroupAndMembers()
    {
        var series = BuildActiveSeries(templateEntries: 1);
        SetupSuccessfulEnrollment(series, "leader@test.be");

        var slotId = series.WeeklyTemplate.First().Id;

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Leader",
            StudentEmail = "leader@test.be",
            EnrollmentType = "group",
            GroupMembers = new()
            {
                new() { StudentName = "Member A", StudentEmail = "a@test.be" },
                new() { StudentName = "Member B", StudentEmail = "b@test.be" },
            },
            TimeSlotPreferences = new()
            {
                new() { WeeklyTemplateEntryId = slotId, Preference = 2 },
            },
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeTrue();
        // Leader enrollment
        _enrollmentRepo.Verify(
            r => r.AddAsync(It.Is<Enrollment>(e => e.StudentName == "Leader"), It.IsAny<CancellationToken>()),
            Times.Once);
        // Group created
        _enrollmentGroupRepo.Verify(
            r => r.AddAsync(It.IsAny<EnrollmentGroup>(), It.IsAny<CancellationToken>()),
            Times.Once);
        // 2 member enrollments
        _enrollmentRepo.Verify(
            r => r.AddAsync(It.Is<Enrollment>(e => e.StudentName == "Member A" || e.StudentName == "Member B"), It.IsAny<CancellationToken>()),
            Times.Exactly(2));
        // Voorkeuren staan op de inschrijving van de leider
        _enrollmentRepo.Verify(
            r => r.AddAsync(It.Is<Enrollment>(e => e.StudentName == "Leader" && e.TimeSlotPreferences.Count == 1),
                It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Test]
    public async Task SubmitEnrollment_GroupEnrollment_CapacityAccountsForGroupSize()
    {
        var series = BuildActiveSeries();
        series.MaxRegistrations = 5;

        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _enrollmentRepo
            .Setup(r => r.CountActiveBySeriesAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(3); // 3 existing + group of 3 (leader + 2) = 6 > 5

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Leader",
            StudentEmail = "leader@test.be",
            EnrollmentType = "group",
            GroupMembers = new()
            {
                new() { StudentName = "Member A", StudentEmail = "a@test.be" },
                new() { StudentName = "Member B", StudentEmail = "b@test.be" },
            },
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Conflict);
    }

    [Test]
    public async Task SubmitEnrollment_GroupEnrollment_ReturnsConflict_WhenMemberAlreadyEnrolled()
    {
        var series = BuildActiveSeries();
        SetupSuccessfulEnrollment(series, "leader@test.be");
        _enrollmentRepo
            .Setup(r => r.IsDuplicateParticipantAsync(
                SeriesId, "a@test.be", It.IsAny<string>(),
                It.IsAny<DateOnly?>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Leader",
            StudentEmail = "leader@test.be",
            EnrollmentType = "group",
            GroupMembers = new()
            {
                new() { StudentName = "Member A", StudentEmail = "a@test.be", DateOfBirth = "2012-05-12" },
            },
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Conflict);
        _enrollmentRepo.Verify(
            r => r.AddAsync(It.IsAny<Enrollment>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    /// <summary>
    /// Bootst een Npgsql PostgresException na: de Application-laag herkent die enkel
    /// aan de SqlState-property, niet aan het type.
    /// </summary>
    private sealed class FakePostgresException(string sqlState) : Exception("db error")
    {
        public string SqlState { get; } = sqlState;
    }

    [Test]
    public async Task SubmitEnrollment_ReturnsConflict_WhenInsertHitsUniqueViolation()
    {
        // Race condition: een parallelle submitter insert hetzelfde adres tussen check en insert.
        var series = BuildActiveSeries();
        SetupSuccessfulEnrollment(series, "anna@test.be");
        _unitOfWork
            .Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .ThrowsAsync(new InvalidOperationException("save failed", new FakePostgresException("23505")));

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Anna",
            StudentEmail = "anna@test.be",
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Conflict);
    }

    [Test]
    public async Task SubmitEnrollment_ReturnsUnexpected_WhenInsertFailsForOtherReason()
    {
        var series = BuildActiveSeries();
        SetupSuccessfulEnrollment(series, "anna@test.be");
        _unitOfWork
            .Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .ThrowsAsync(new InvalidOperationException("connection lost"));

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Anna",
            StudentEmail = "anna@test.be",
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Unexpected);
    }

    [Test]
    public async Task SubmitEnrollment_SoloWithPreferences_SavesPreferences()
    {
        var series = BuildActiveSeries(templateEntries: 2);
        SetupSuccessfulEnrollment(series, "alice@test.be");

        var slot1 = series.WeeklyTemplate.First().Id;
        var slot2 = series.WeeklyTemplate.Last().Id;

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Alice",
            StudentEmail = "alice@test.be",
            EnrollmentType = "solo",
            MaxGroupSize = 2,
            TimeSlotPreferences = new()
            {
                new() { WeeklyTemplateEntryId = slot1, Preference = 2 },
                new() { WeeklyTemplateEntryId = slot2, Preference = 3 },
            },
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeTrue();
        _enrollmentRepo.Verify(
            r => r.AddAsync(It.Is<Enrollment>(e => e.TimeSlotPreferences.Count == 2), It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Test]
    public async Task SubmitEnrollment_SoloWithoutPreferences_NoPreferencesSaved()
    {
        var series = BuildActiveSeries();
        SetupSuccessfulEnrollment(series, "bob@test.be");

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Bob",
            StudentEmail = "bob@test.be",
            EnrollmentType = "solo",
        };

        var result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeTrue();
        _enrollmentRepo.Verify(
            r => r.AddAsync(It.Is<Enrollment>(e => e.TimeSlotPreferences.Count == 0), It.IsAny<CancellationToken>()),
            Times.Once);
    }

    // ── Niet-publieke prijsoptie ─────────────────────────────────────────────

    private static LessonSerie SeriesWithHiddenOption(out Guid publicId, out Guid hiddenId)
    {
        LessonSerie series = BuildActiveSeries();
        LessonSeriePrice open = new() { Id = Guid.NewGuid(), Label = "Groep", TotalPrice = 100m };
        LessonSeriePrice hidden = new() { Id = Guid.NewGuid(), Label = "Privéles", TotalPrice = 350m, IsPublic = false };
        series.Prices = [open, hidden];
        publicId = open.Id;
        hiddenId = hidden.Id;
        return series;
    }

    [Test]
    public async Task GetPublicLessonSerie_OmitsHiddenPriceOptions()
    {
        LessonSerie series = SeriesWithHiddenOption(out Guid publicId, out _);
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        var result = await _service.GetPublicLessonSerieAsync(SeriesId);

        result.Value!.PriceOptions.Select(p => p.Id).Should().Equal(publicId);
    }

    [TestCase(true, true)]
    [TestCase(false, false)]
    public async Task SubmitEnrollment_AcceptsOnlyPublicPriceOption(bool usePublic, bool accepted)
    {
        LessonSerie series = SeriesWithHiddenOption(out Guid publicId, out Guid hiddenId);
        SetupSuccessfulEnrollment(series, "bob@test.be");

        var result = await _submitService.SubmitAsync(SeriesId, new SubmitEnrollmentRequest
        {
            StudentName = "Bob",
            StudentEmail = "bob@test.be",
            EnrollmentType = "solo",
            SelectedPriceOptionId = usePublic ? publicId : hiddenId,
        });

        result.IsSuccess.Should().Be(accepted);
    }

    [TestCase(true, true)]
    [TestCase(false, false)]
    public async Task CreateManualEnrollment_AcceptsHiddenOptionOfThisSeriesOnly(bool ownOption, bool accepted)
    {
        LessonSerie series = SeriesWithHiddenOption(out _, out Guid hiddenId);
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        Guid chosen = ownOption ? hiddenId : Guid.NewGuid();

        Result<Guid> result = await _service.CreateManualEnrollmentAsync(
            SeriesId,
            new CreateManualEnrollmentRequest
            {
                StudentName = "Nieuwe speler",
                ContactEmail = "parent@example.com",
                DateOfBirth = "2010-05-10",
                SelectedPriceOptionId = chosen,
            },
            OrgId);

        result.IsSuccess.Should().Be(accepted);
        _enrollmentRepo.Verify(r => r.AddAsync(
            It.Is<Enrollment>(e => e.SelectedPriceOptionId == chosen), It.IsAny<CancellationToken>()),
            accepted ? Times.Once() : Times.Never());
    }

    // ── Enrollment-mode gating ───────────────────────────────────────────────

    [Test]
    public async Task SubmitEnrollment_RejectsGroup_WhenSeriesIsSoloOnly()
    {
        LessonSerie series = BuildActiveSeries();
        series.AllowSoloEnrollment = true;
        series.AllowGroupEnrollment = false;
        SetupSuccessfulEnrollment(series, "leader@test.be");

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Leader",
            StudentEmail = "leader@test.be",
            DateOfBirth = "1990-05-12",
            EnrollmentType = "group",
            GroupMembers = new()
            {
                new() { StudentName = "Bob", DateOfBirth = "2000-01-01" },
            },
        };

        Result<Guid> result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Validation);
        _enrollmentRepo.Verify(r => r.AddAsync(It.IsAny<Enrollment>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task SubmitEnrollment_RejectsSolo_WhenSeriesIsGroupOnly()
    {
        LessonSerie series = BuildActiveSeries();
        series.AllowSoloEnrollment = false;
        series.AllowGroupEnrollment = true;
        SetupSuccessfulEnrollment(series, "anna@test.be");

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Anna",
            StudentEmail = "anna@test.be",
            DateOfBirth = "1990-05-12",
            EnrollmentType = "solo",
        };

        Result<Guid> result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Validation);
        _enrollmentRepo.Verify(r => r.AddAsync(It.IsAny<Enrollment>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    // ── Age eligibility ───────────────────────────────────────────────────────

    [Test]
    public async Task SubmitEnrollment_ParticipantYoungerThanMinAge_ReturnsConflict()
    {
        LessonSerie series = BuildActiveSeries();
        series.MinAge = 6;
        series.MaxAge = 99;
        series.StartDate = new DateOnly(2026, 1, 1);
        SetupSuccessfulEnrollment(series, "kind@test.be");

        // 3 jaar oud op de startdatum → onder de min van 6.
        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Jong Kind",
            StudentEmail = "kind@test.be",
            DateOfBirth = "2023-01-01",
        };

        Result<Guid> result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Validation);
        _enrollmentRepo.Verify(r => r.AddAsync(It.IsAny<Enrollment>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task SubmitEnrollment_ParticipantExactlyMinAge_Succeeds()
    {
        LessonSerie series = BuildActiveSeries();
        series.MinAge = 3;
        series.MaxAge = 99;
        series.StartDate = new DateOnly(2026, 1, 1);
        SetupSuccessfulEnrollment(series, "kind@test.be");

        // Precies 3 op de startdatum.
        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Net Drie",
            StudentEmail = "kind@test.be",
            DateOfBirth = "2023-01-01",
        };

        Result<Guid> result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeTrue();
    }

    [Test]
    public async Task SubmitEnrollment_GroupMemberOutsideRange_RejectsWholeEnrollment()
    {
        LessonSerie series = BuildActiveSeries();
        series.MinAge = 6;
        series.MaxAge = 12;
        series.StartDate = new DateOnly(2026, 1, 1);
        SetupSuccessfulEnrollment(series, "leader@test.be");

        SubmitEnrollmentRequest request = new()
        {
            StudentName = "Leader",
            StudentEmail = "leader@test.be",
            DateOfBirth = "2016-01-01", // 10 jaar → ok
            EnrollmentType = "group",
            GroupMembers = new()
            {
                new() { StudentName = "Te Jong", StudentEmail = null, DateOfBirth = "2023-01-01" }, // 3 → buiten
            },
        };

        Result<Guid> result = await _submitService.SubmitAsync(SeriesId, request);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Validation);
        _enrollmentRepo.Verify(r => r.AddAsync(It.IsAny<Enrollment>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    // ── GetSeriesEnrollmentsWithPreferencesAsync ─────────────────────────────

    [Test]
    public async Task GetEnrollmentsWithPreferences_SeriesNotFound_ReturnsNotFound()
    {
        _lessonSeriesRepo
            .Setup(r => r.ExistsAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var result = await _service.GetSeriesEnrollmentsWithPreferencesAsync(SeriesId, OrgId);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.NotFound);
    }

    [Test]
    public async Task GetEnrollmentsWithPreferences_ReturnsEnrichedDtos()
    {
        _lessonSeriesRepo
            .Setup(r => r.ExistsAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        var groupId = Guid.NewGuid();
        var leaderId = Guid.NewGuid();
        var enrollment = new Enrollment
        {
            Id = leaderId,
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            StudentName = "Leader",
            StudentEmail = "leader@test.be",
            Status = EnrollmentStatus.Confirmed,
            EnrolledAt = DateTime.UtcNow,
            EnrollmentGroupId = groupId,
            MaxGroupSize = 1,
        };

        var slotId = Guid.NewGuid();
        var preference = new TimeSlotPreference
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            EnrollmentId = leaderId,
            WeeklyTemplateEntryId = slotId,
            Preference = SlotPreference.Preferred,
        };

        var group = new EnrollmentGroup
        {
            Id = groupId,
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            Name = "Groep A",
            LeaderEnrollmentId = leaderId,
            Members = new List<Enrollment> { enrollment },
        };

        _enrollmentRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<Enrollment> { enrollment });
        _timeSlotPreferenceRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<TimeSlotPreference> { preference });
        _enrollmentGroupRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<EnrollmentGroup> { group });

        var result = await _service.GetSeriesEnrollmentsWithPreferencesAsync(SeriesId, OrgId);

        result.IsSuccess.Should().BeTrue();
        result.Value.Should().HaveCount(1);

        var dto = result.Value![0];
        dto.StudentName.Should().Be("Leader");
        dto.GroupName.Should().Be("Groep A");
        dto.IsGroupLeader.Should().BeTrue();
        dto.Preferences.Should().HaveCount(1);
        dto.Preferences[0].WeeklyTemplateEntryId.Should().Be(slotId);
        dto.Preferences[0].Preference.Should().Be(2);
    }

    // ── Setup helpers ────────────────────────────────────────────────────────

    // ── Algemene voorwaarden van de organisatie ──────────────────────────────

    [TestCase(null, false)]
    [TestCase("outdated", false)]
    [TestCase("current", true)]
    public async Task SubmitEnrollment_GroupWithTerms_RequiresCurrentVersion_AndStampsEveryRow(string? sent, bool accepted)
    {
        var series = BuildActiveSeries();
        SetupSuccessfulEnrollment(series, "leader@test.be");
        var current = Guid.NewGuid();
        _orgSettingsRepo
            .Setup(r => r.GetByOrganizationReadOnlyAsync(series.OrganizationId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new CoachOS.Domain.Entities.OrganizationSettings { ActiveTermsVersionId = current });
        List<Enrollment> added = [];
        _enrollmentRepo
            .Setup(r => r.AddAsync(It.IsAny<Enrollment>(), It.IsAny<CancellationToken>()))
            .Callback<Enrollment, CancellationToken>((e, _) => added.Add(e));

        var result = await _submitService.SubmitAsync(SeriesId, new SubmitEnrollmentRequest
        {
            StudentName = "Leader",
            StudentEmail = "leader@test.be",
            EnrollmentType = "group",
            GroupMembers = [new() { StudentName = "Member A", StudentEmail = "a@test.be" }],
            AcceptedTermsVersionId = sent switch { "current" => current, "outdated" => Guid.NewGuid(), _ => null },
        });

        result.IsSuccess.Should().Be(accepted);
        added.Should().HaveCount(accepted ? 2 : 0);
        added.Should().OnlyContain(e => e.AcceptedTermsVersionId == current && e.TermsAcceptedAt == e.EnrolledAt);
    }

    private void SetupSuccessfulEnrollment(LessonSerie series, string email)
    {
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _enrollmentFormRepo
            .Setup(r => r.GetBySeriesIdReadOnlyAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((EnrollmentForm?)null);
        _enrollmentRepo
            .Setup(r => r.IsDuplicateParticipantAsync(
                SeriesId, It.IsAny<string>(), It.IsAny<string>(),
                It.IsAny<DateOnly?>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        _enrollmentGroupRepo
            .Setup(r => r.CountBySeriesAsync(SeriesId, It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(0);
        _userLookup
            .Setup(u => u.GetUserInfoByIdAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(("Trainer Name", "trainer@test.be"));
    }

    // ── UpdateBasicEnrollmentAsync ────────────────────────────────────────────

    [Test]
    public async Task UpdateBasicEnrollmentAsync_UpdatesBasicFields_WithoutChangingStatusOrGroup()
    {
        Guid enrollmentId = Guid.NewGuid();
        Guid groupId = Guid.NewGuid();
        Enrollment enrollment = new()
        {
            Id = enrollmentId,
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            EnrollmentGroupId = groupId,
            StudentName = "Jan Jansen",
            ContactEmail = "old@test.be",
            StudentEmail = "jan@test.be",
            StudentPhone = "0470000000",
            DateOfBirth = new DateOnly(2012, 5, 10),
            Category = ParticipantCategory.Youth,
            Status = EnrollmentStatus.PendingPayment,
            MaxGroupSize = 2,
        };
        _enrollmentRepo
            .Setup(r => r.GetByIdAsync(enrollmentId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);
        _enrollmentRepo
            .Setup(r => r.IsDuplicateParticipantExceptAsync(
                SeriesId, enrollmentId, "parent@example.be", "Piet Jansen",
                new DateOnly(2010, 4, 3), It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        _orgSettingsRepo
            .Setup(r => r.GetByOrganizationReadOnlyAsync(OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new OrganizationSettings { OrganizationId = OrgId, YouthMaxAge = 17 });

        UpdateBasicEnrollmentRequest request = new()
        {
            StudentName = "Piet Jansen",
            ContactEmail = " Parent@Example.BE ",
            StudentEmail = " Piet@Example.BE ",
            StudentPhone = "0499000000",
            DateOfBirth = "2010-04-03",
            MaxGroupSize = 1,
        };

        Result<LessonSerieEnrollmentDto> result = await _service.UpdateBasicEnrollmentAsync(
            SeriesId, enrollmentId, OrgId, request, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        enrollment.StudentName.Should().Be("Piet Jansen");
        enrollment.ContactEmail.Should().Be("parent@example.be");
        enrollment.StudentEmail.Should().Be("piet@example.be");
        enrollment.StudentPhone.Should().Be("0499000000");
        enrollment.DateOfBirth.Should().Be(new DateOnly(2010, 4, 3));
        enrollment.Category.Should().Be(ParticipantCategory.Youth);
        enrollment.MaxGroupSize.Should().Be(1);
        enrollment.Status.Should().Be(EnrollmentStatus.PendingPayment);
        enrollment.EnrollmentGroupId.Should().Be(groupId);
        result.Value!.ContactEmail.Should().Be("parent@example.be");
        result.Value.StudentPhone.Should().Be("0499000000");
        result.Value.MaxGroupSize.Should().Be(1);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task UpdateBasicEnrollmentAsync_AllowsSharedContactEmail_WhenParticipantIsDifferent()
    {
        Guid enrollmentId = Guid.NewGuid();
        Enrollment enrollment = new()
        {
            Id = enrollmentId,
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            StudentName = "Kind Een",
            ContactEmail = "ouder@example.be",
            Status = EnrollmentStatus.Pending,
        };
        _enrollmentRepo
            .Setup(r => r.GetByIdAsync(enrollmentId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);
        _enrollmentRepo
            .Setup(r => r.IsDuplicateParticipantExceptAsync(
                SeriesId, enrollmentId, "ouder@example.be", "Kind Twee",
                new DateOnly(2014, 1, 2), It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        _orgSettingsRepo
            .Setup(r => r.GetByOrganizationReadOnlyAsync(OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((OrganizationSettings?)null);

        UpdateBasicEnrollmentRequest request = new()
        {
            StudentName = "Kind Twee",
            ContactEmail = "ouder@example.be",
            StudentEmail = null,
            StudentPhone = null,
            DateOfBirth = "2014-01-02",
            MaxGroupSize = 2,
        };

        Result<LessonSerieEnrollmentDto> result = await _service.UpdateBasicEnrollmentAsync(
            SeriesId, enrollmentId, OrgId, request, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        enrollment.ContactEmail.Should().Be("ouder@example.be");
        enrollment.StudentName.Should().Be("Kind Twee");
    }

    [Test]
    public async Task UpdateBasicEnrollmentAsync_DuplicateParticipant_ReturnsConflict()
    {
        Guid enrollmentId = Guid.NewGuid();
        Enrollment enrollment = new()
        {
            Id = enrollmentId,
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            StudentName = "Kind Een",
            ContactEmail = "ouder@example.be",
            Status = EnrollmentStatus.Pending,
        };
        _enrollmentRepo
            .Setup(r => r.GetByIdAsync(enrollmentId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);
        _enrollmentRepo
            .Setup(r => r.IsDuplicateParticipantExceptAsync(
                SeriesId, enrollmentId, "ouder@example.be", "Kind Een",
                new DateOnly(2014, 1, 2), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        UpdateBasicEnrollmentRequest request = new()
        {
            StudentName = "Kind Een",
            ContactEmail = "ouder@example.be",
            DateOfBirth = "2014-01-02",
            MaxGroupSize = 2,
        };

        Result<LessonSerieEnrollmentDto> result = await _service.UpdateBasicEnrollmentAsync(
            SeriesId, enrollmentId, OrgId, request, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Conflict);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task UpdateBasicEnrollmentAsync_WrongSeries_ReturnsNotFound()
    {
        Guid enrollmentId = Guid.NewGuid();
        Enrollment enrollment = new()
        {
            Id = enrollmentId,
            OrganizationId = OrgId,
            LessonSerieId = Guid.NewGuid(),
            StudentName = "Jan Jansen",
            ContactEmail = "jan@test.be",
            Status = EnrollmentStatus.Pending,
        };
        _enrollmentRepo
            .Setup(r => r.GetByIdAsync(enrollmentId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);

        UpdateBasicEnrollmentRequest request = new()
        {
            StudentName = "Jan Jansen",
            ContactEmail = "jan@test.be",
            DateOfBirth = "2014-01-02",
            MaxGroupSize = 2,
        };

        Result<LessonSerieEnrollmentDto> result = await _service.UpdateBasicEnrollmentAsync(
            SeriesId, enrollmentId, OrgId, request, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.NotFound);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    // ── CancelEnrollmentAsync ─────────────────────────────────────────────────

    [Test]
    public async Task CancelEnrollmentAsync_ExistingEnrollment_SetsStatusToCancelled()
    {
        Guid enrollmentId = Guid.NewGuid();
        Enrollment enrollment = new()
        {
            Id = enrollmentId,
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            StudentName = "Jan Jansen",
            StudentEmail = "jan@test.be",
            Status = EnrollmentStatus.Confirmed,
        };
        _enrollmentRepo
            .Setup(r => r.GetByIdAsync(enrollmentId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);

        Result<bool> result = await _service.CancelEnrollmentAsync(
            SeriesId, enrollmentId, OrgId, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        enrollment.Status.Should().Be(EnrollmentStatus.Cancelled);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task CancelEnrollmentAsync_UnknownEnrollment_ReturnsNotFound()
    {
        Guid enrollmentId = Guid.NewGuid();
        _enrollmentRepo
            .Setup(r => r.GetByIdAsync(enrollmentId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Enrollment?)null);

        Result<bool> result = await _service.CancelEnrollmentAsync(
            SeriesId, enrollmentId, OrgId, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.NotFound);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task CancelEnrollmentAsync_WrongSeries_ReturnsNotFound()
    {
        // De route bevat de reeks-id; een geldige inschrijving onder een ándere reeks
        // (zelfde organisatie) mag niet annuleerbaar zijn via die verkeerde reeks.
        Guid enrollmentId = Guid.NewGuid();
        Guid otherSeriesId = Guid.NewGuid();
        Enrollment enrollment = new()
        {
            Id = enrollmentId,
            OrganizationId = OrgId,
            LessonSerieId = otherSeriesId,
            StudentName = "Jan Jansen",
            StudentEmail = "jan@test.be",
            Status = EnrollmentStatus.Confirmed,
        };
        _enrollmentRepo
            .Setup(r => r.GetByIdAsync(enrollmentId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);

        Result<bool> result = await _service.CancelEnrollmentAsync(
            SeriesId, enrollmentId, OrgId, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.NotFound);
        enrollment.Status.Should().Be(EnrollmentStatus.Confirmed);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task CancelEnrollmentAsync_OtherOrganization_ReturnsNotFound()
    {
        // Multi-tenancy: de repository filtert op organizationId, dus een inschrijving
        // van een andere organisatie levert null op en mag niet annuleerbaar zijn.
        Guid enrollmentId = Guid.NewGuid();
        Guid otherOrgId = Guid.NewGuid();
        _enrollmentRepo
            .Setup(r => r.GetByIdAsync(enrollmentId, otherOrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Enrollment?)null);

        Result<bool> result = await _service.CancelEnrollmentAsync(
            SeriesId, enrollmentId, otherOrgId, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.NotFound);
    }

    [Test]
    public async Task CancelEnrollmentAsync_AlreadyCancelled_ReturnsValidationError()
    {
        Guid enrollmentId = Guid.NewGuid();
        Enrollment enrollment = new()
        {
            Id = enrollmentId,
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            StudentName = "Jan Jansen",
            StudentEmail = "jan@test.be",
            Status = EnrollmentStatus.Cancelled,
        };
        _enrollmentRepo
            .Setup(r => r.GetByIdAsync(enrollmentId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);

        Result<bool> result = await _service.CancelEnrollmentAsync(
            SeriesId, enrollmentId, OrgId, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Validation);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    // ── CancelGroupAsync (atomair) ────────────────────────────────────────────

    [Test]
    public async Task CancelGroupAsync_ActiveMembers_CancelsAllInOneSave()
    {
        Guid groupId = Guid.NewGuid();
        Enrollment m1 = new() { Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId, Status = EnrollmentStatus.Confirmed, StudentName = "A", StudentEmail = "a@t.be" };
        Enrollment m2 = new() { Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId, Status = EnrollmentStatus.PendingPayment, StudentName = "B", StudentEmail = "b@t.be" };
        EnrollmentGroup group = new() { Id = groupId, OrganizationId = OrgId, LessonSerieId = SeriesId, Members = new List<Enrollment> { m1, m2 } };
        _enrollmentGroupRepo
            .Setup(r => r.GetByIdAsync(groupId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(group);

        Result<bool> result = await _service.CancelGroupAsync(SeriesId, groupId, OrgId, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        m1.Status.Should().Be(EnrollmentStatus.Cancelled);
        m2.Status.Should().Be(EnrollmentStatus.Cancelled);
        // Eén SaveChanges over alle leden = atomair (alles-of-niets).
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task CancelGroupAsync_UnknownGroup_ReturnsNotFound()
    {
        Guid groupId = Guid.NewGuid();
        _enrollmentGroupRepo
            .Setup(r => r.GetByIdAsync(groupId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((EnrollmentGroup?)null);

        Result<bool> result = await _service.CancelGroupAsync(SeriesId, groupId, OrgId, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.NotFound);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task CancelGroupAsync_WrongSeries_ReturnsNotFoundAndDoesNotMutate()
    {
        Guid groupId = Guid.NewGuid();
        Enrollment m1 = new() { Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = Guid.NewGuid(), Status = EnrollmentStatus.Confirmed, StudentName = "A", StudentEmail = "a@t.be" };
        EnrollmentGroup group = new() { Id = groupId, OrganizationId = OrgId, LessonSerieId = Guid.NewGuid(), Members = new List<Enrollment> { m1 } };
        _enrollmentGroupRepo
            .Setup(r => r.GetByIdAsync(groupId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(group);

        Result<bool> result = await _service.CancelGroupAsync(SeriesId, groupId, OrgId, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.NotFound);
        m1.Status.Should().Be(EnrollmentStatus.Confirmed);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task CancelGroupAsync_AllAlreadyCancelled_ReturnsValidationError()
    {
        Guid groupId = Guid.NewGuid();
        Enrollment m1 = new() { Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId, Status = EnrollmentStatus.Cancelled, StudentName = "A", StudentEmail = "a@t.be" };
        EnrollmentGroup group = new() { Id = groupId, OrganizationId = OrgId, LessonSerieId = SeriesId, Members = new List<Enrollment> { m1 } };
        _enrollmentGroupRepo
            .Setup(r => r.GetByIdAsync(groupId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(group);

        Result<bool> result = await _service.CancelGroupAsync(SeriesId, groupId, OrgId, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Validation);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task CreateManualEnrollmentAsync_CreatesConfirmedSoloAndQueuesConfirmationEmail()
    {
        LessonSerie series = BuildActiveSeries();
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _enrollmentRepo
            .Setup(r => r.CountActiveBySeriesAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(0);
        _enrollmentRepo
            .Setup(r => r.IsDuplicateParticipantAsync(
                SeriesId, "parent@example.com", "Nieuwe speler", It.IsAny<DateOnly?>(),
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        _enrollmentFormRepo
            .Setup(r => r.GetBySeriesIdReadOnlyAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((EnrollmentForm?)null);
        _orgSettingsRepo
            .Setup(r => r.GetByOrganizationReadOnlyAsync(OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((OrganizationSettings?)null);
        _enrollmentRepo
            .Setup(r => r.AddAsync(It.IsAny<Enrollment>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        _emailOutboxRepository
            .Setup(r => r.AddRangeAsync(It.IsAny<IEnumerable<EmailOutboxMessage>>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);

        Result<Guid> result = await _service.CreateManualEnrollmentAsync(
            SeriesId,
            new CreateManualEnrollmentRequest
            {
                StudentName = "Nieuwe speler",
                ContactEmail = "parent@example.com",
                DateOfBirth = "2010-05-10",
            },
            OrgId);

        result.IsSuccess.Should().BeTrue();
        _enrollmentRepo.Verify(r => r.AddAsync(
            It.Is<Enrollment>(e => e.Status == EnrollmentStatus.Confirmed
                && e.EnrollmentGroupId == null
                && e.StudentName == "Nieuwe speler"),
            It.IsAny<CancellationToken>()), Times.Once);
        _emailOutboxRepository.Verify(r => r.AddRangeAsync(
            It.Is<IEnumerable<EmailOutboxMessage>>(messages => messages.Any(m =>
                m.Type == EmailOutboxMessageTypes.EnrollmentConfirmation
                && m.Payload.Contains("parent@example.com"))),
            It.IsAny<CancellationToken>()), Times.Once);
    }

    // ── AddGroupMemberAsync ──────────────────────────────────────────────────

    private static readonly Guid OrgIdG = Guid.NewGuid();
    private static readonly Guid SeriesIdG = Guid.NewGuid();

    private (Domain.Entities.LessonSerie Series, Domain.Entities.EnrollmentGroup Group, Domain.Entities.Enrollment Leader)
        SetupGroup(EnrollmentStatus leaderStatus = EnrollmentStatus.Pending, Guid? priceOptionId = null)
    {
        Domain.Entities.LessonSerie series = new()
        {
            Id = SeriesIdG, OrganizationId = OrgIdG, Name = "Reeks", TennisClubId = Guid.NewGuid(),
            StartDate = new DateOnly(2026, 9, 1), MinAge = 3, MaxAge = 99, MaxRegistrations = 100,
        };
        Guid groupId = Guid.NewGuid();
        Domain.Entities.Enrollment leader = new()
        {
            Id = Guid.NewGuid(), OrganizationId = OrgIdG, LessonSerieId = SeriesIdG,
            StudentName = "Leider", ContactEmail = "leider@test.local", EnrollmentGroupId = groupId,
            Status = leaderStatus, SelectedPriceOptionId = priceOptionId, EnrolledAt = DateTime.UtcNow,
        };
        Domain.Entities.EnrollmentGroup group = new()
        {
            Id = groupId, OrganizationId = OrgIdG, LessonSerieId = SeriesIdG, Name = "Groep A",
            LeaderEnrollmentId = leader.Id, Members = new List<Domain.Entities.Enrollment> { leader },
        };
        _lessonSeriesRepo.Setup(r => r.GetByIdPublicAsync(SeriesIdG, It.IsAny<CancellationToken>())).ReturnsAsync(series);
        _enrollmentGroupRepo.Setup(r => r.GetByIdAsync(groupId, OrgIdG, It.IsAny<CancellationToken>())).ReturnsAsync(group);
        _enrollmentFormRepo.Setup(r => r.GetBySeriesIdReadOnlyAsync(SeriesIdG, It.IsAny<CancellationToken>()))
            .ReturnsAsync((EnrollmentForm?)null);
        _orgSettingsRepo.Setup(r => r.GetByOrganizationReadOnlyAsync(OrgIdG, It.IsAny<CancellationToken>()))
            .ReturnsAsync((OrganizationSettings?)null);
        _enrollmentRepo.Setup(r => r.CountActiveBySeriesAsync(SeriesIdG, It.IsAny<CancellationToken>())).ReturnsAsync(3);
        _enrollmentRepo.Setup(r => r.IsDuplicateParticipantAsync(
            SeriesIdG, It.IsAny<string>(), It.IsAny<string>(), It.IsAny<DateOnly>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        return (series, group, leader);
    }

    private static CreateManualEnrollmentRequest MemberRequest() => new()
    {
        StudentName = "Nieuw Lid", ContactEmail = "nieuw@test.local",
        StudentPhone = "+32470000000", DateOfBirth = "2005-05-05", Responses = new(),
    };

    [Test]
    public async Task AddGroupMember_PendingGroup_CreatesMemberInheritingStatusAndPriceOption()
    {
        Guid opt = Guid.NewGuid();
        var (_, group, _) = SetupGroup(EnrollmentStatus.Pending, opt);
        Domain.Entities.Enrollment? added = null;
        _enrollmentRepo.Setup(r => r.AddAsync(It.IsAny<Domain.Entities.Enrollment>(), It.IsAny<CancellationToken>()))
            .Callback<Domain.Entities.Enrollment, CancellationToken>((e, _) => added = e)
            .Returns(Task.CompletedTask);

        Result<Guid> result = await _service.AddGroupMemberAsync(
            SeriesIdG, group.Id, MemberRequest(), OrgIdG, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        added.Should().NotBeNull();
        added!.EnrollmentGroupId.Should().Be(group.Id);
        added.Status.Should().Be(EnrollmentStatus.Pending);        // status geërfd
        added.SelectedPriceOptionId.Should().Be(opt);              // prijsoptie geërfd
        // Informatieve "toegevoegd aan groep"-mail wordt in de outbox gezet.
        _emailOutboxRepository.Verify(r => r.AddRangeAsync(
            It.Is<IEnumerable<EmailOutboxMessage>>(m =>
                m.Any(x => x.Type == EmailOutboxMessageTypes.GroupMemberAdded)),
            It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task AddGroupMember_GeneralRequiredQuestion_IsNotAskedOfTheNewMember()
    {
        var (_, group, _) = SetupGroup();
        Guid perParticipantId = Guid.NewGuid();
        Guid generalId = Guid.NewGuid();
        _enrollmentFormRepo.Setup(r => r.GetBySeriesIdReadOnlyAsync(SeriesIdG, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new EnrollmentForm
            {
                Id = Guid.NewGuid(), OrganizationId = OrgIdG, LessonSerieId = SeriesIdG,
                Fields =
                [
                    new FormField { Id = perParticipantId, Label = "Ervaring", Type = FormFieldType.Text, IsRequired = true },
                    new FormField { Id = generalId, Label = "Bron", Type = FormFieldType.Text, IsRequired = true, Scope = FormFieldScope.PerEnrollment },
                ],
            });
        CreateManualEnrollmentRequest request = MemberRequest() with
        {
            Responses = [new FormResponseValueDto { FormFieldId = perParticipantId, Value = "Beginner" }],
        };

        Result<Guid> result = await _service.AddGroupMemberAsync(SeriesIdG, group.Id, request, OrgIdG, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
    }

    [Test]
    public async Task AddGroupMember_ConfirmedGroup_ReturnsConflict()
    {
        var (_, group, _) = SetupGroup(EnrollmentStatus.Confirmed);

        Result<Guid> result = await _service.AddGroupMemberAsync(
            SeriesIdG, group.Id, MemberRequest(), OrgIdG, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Conflict);
        _enrollmentRepo.Verify(r => r.AddAsync(It.IsAny<Domain.Entities.Enrollment>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task AddGroupMember_PendingPaymentGroup_ReturnsConflict()
    {
        var (_, group, _) = SetupGroup(EnrollmentStatus.PendingPayment);

        Result<Guid> result = await _service.AddGroupMemberAsync(
            SeriesIdG, group.Id, MemberRequest(), OrgIdG, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Conflict);
    }

    [Test]
    public async Task AddGroupMember_DuplicateParticipant_ReturnsConflict()
    {
        var (_, group, _) = SetupGroup(EnrollmentStatus.Pending);
        _enrollmentRepo.Setup(r => r.IsDuplicateParticipantAsync(
            SeriesIdG, It.IsAny<string>(), It.IsAny<string>(), It.IsAny<DateOnly>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        Result<Guid> result = await _service.AddGroupMemberAsync(
            SeriesIdG, group.Id, MemberRequest(), OrgIdG, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Conflict);
    }

    [Test]
    public async Task AddGroupMember_GroupNotInSeries_ReturnsNotFound()
    {
        var (_, group, _) = SetupGroup(EnrollmentStatus.Pending);
        _enrollmentGroupRepo.Setup(r => r.GetByIdAsync(group.Id, OrgIdG, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Domain.Entities.EnrollmentGroup?)null);

        Result<Guid> result = await _service.AddGroupMemberAsync(
            SeriesIdG, group.Id, MemberRequest(), OrgIdG, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.NotFound);
    }

    [Test]
    public async Task AddGroupMember_GroupWithoutMembers_ReturnsNotFound_WithoutThrowing()
    {
        Guid groupId = Guid.NewGuid();
        Domain.Entities.LessonSerie series = new()
        {
            Id = SeriesIdG, OrganizationId = OrgIdG, Name = "Reeks", TennisClubId = Guid.NewGuid(),
            StartDate = new DateOnly(2026, 9, 1), MinAge = 3, MaxAge = 99, MaxRegistrations = 100,
        };
        Domain.Entities.EnrollmentGroup group = new()
        {
            Id = groupId, OrganizationId = OrgIdG, LessonSerieId = SeriesIdG, Name = "Groep A",
            LeaderEnrollmentId = Guid.NewGuid(), Members = new List<Domain.Entities.Enrollment>(),
        };
        _lessonSeriesRepo.Setup(r => r.GetByIdPublicAsync(SeriesIdG, It.IsAny<CancellationToken>())).ReturnsAsync(series);
        _enrollmentGroupRepo.Setup(r => r.GetByIdAsync(groupId, OrgIdG, It.IsAny<CancellationToken>())).ReturnsAsync(group);

        Result<Guid> result = await _service.AddGroupMemberAsync(
            SeriesIdG, groupId, MemberRequest(), OrgIdG, CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.NotFound);
        _enrollmentRepo.Verify(r => r.AddAsync(It.IsAny<Domain.Entities.Enrollment>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    // ── Categorie op Brusselse datum (niet UTC) ──────────────────────────────

    /// <summary>
    /// Herbouwt de service met een vaste klok. 2026-06-09 22:30 UTC is in Brussel al
    /// 2026-06-10 00:30; een deelnemer geboren op 2008-06-10 is dan 18 (volwassene),
    /// terwijl een naïeve UTC-datum nog 17 (jeugd) oplevert.
    /// </summary>
    private void UseBrusselsMidnightClock()
    {
        _service = new EnrollmentService(
            _enrollmentRepo.Object,
            _enrollmentFormRepo.Object,
            _lessonSeriesRepo.Object,
            _enrollmentGroupRepo.Object,
            _paymentRepo.Object,
            _timeSlotPreferenceRepo.Object,
            _orgSettingsRepo.Object,
            new Mock<IOrganizationTermsRepository>().Object,
            _emailOutboxRepository.Object,
            _priceRepo.Object,
            _scheduleAssignmentRepo.Object,
            _unitOfWork.Object,
            _mapper,
            _logger.Object,
            new TestHelpers.FixedTimeProvider(new DateTimeOffset(2026, 6, 9, 22, 30, 0, TimeSpan.Zero)));
        _submitService = NewSubmitService(
            new TestHelpers.FixedTimeProvider(new DateTimeOffset(2026, 6, 9, 22, 30, 0, TimeSpan.Zero)));
    }

    /// <summary>
    /// 2008-06-10: 18 op de Brusselse datum (volwassene) maar 17 op de UTC-datum van de vaste klok.
    /// 2008-09-01: 17 op de vaste klok (jeugd) maar al 18 op de échte klok — vangt het gebruik van
    /// <c>DateTime.UtcNow</c> i.p.v. de geïnjecteerde <c>TimeProvider</c>.
    /// </summary>
    [TestCase("2008-06-10", ParticipantCategory.Adult)]
    [TestCase("2008-09-01", ParticipantCategory.Youth)]
    public async Task CreateManualEnrollmentAsync_ResolvesCategoryOnBrusselsDateFromInjectedClock(
        string dateOfBirth, ParticipantCategory expected)
    {
        UseBrusselsMidnightClock();
        LessonSerie series = BuildActiveSeries();
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _enrollmentRepo
            .Setup(r => r.CountActiveBySeriesAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(0);
        _enrollmentRepo
            .Setup(r => r.IsDuplicateParticipantAsync(
                SeriesId, It.IsAny<string>(), It.IsAny<string>(), It.IsAny<DateOnly?>(),
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        _enrollmentFormRepo
            .Setup(r => r.GetBySeriesIdReadOnlyAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((EnrollmentForm?)null);
        _orgSettingsRepo
            .Setup(r => r.GetByOrganizationReadOnlyAsync(OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((OrganizationSettings?)null);
        Enrollment? added = null;
        _enrollmentRepo
            .Setup(r => r.AddAsync(It.IsAny<Enrollment>(), It.IsAny<CancellationToken>()))
            .Callback<Enrollment, CancellationToken>((e, _) => added = e)
            .Returns(Task.CompletedTask);

        Result<Guid> result = await _service.CreateManualEnrollmentAsync(
            SeriesId,
            new CreateManualEnrollmentRequest
            {
                StudentName = "Jarige job",
                ContactEmail = "parent@example.com",
                DateOfBirth = dateOfBirth,
            },
            OrgId);

        result.IsSuccess.Should().BeTrue();
        added.Should().NotBeNull();
        added!.Category.Should().Be(expected);
    }

    [TestCase("2008-06-10", ParticipantCategory.Adult)]
    [TestCase("2008-09-01", ParticipantCategory.Youth)]
    public async Task AddGroupMember_ResolvesCategoryOnBrusselsDateFromInjectedClock(
        string dateOfBirth, ParticipantCategory expected)
    {
        UseBrusselsMidnightClock();
        var (_, group, _) = SetupGroup(EnrollmentStatus.Pending);
        Domain.Entities.Enrollment? added = null;
        _enrollmentRepo.Setup(r => r.AddAsync(It.IsAny<Domain.Entities.Enrollment>(), It.IsAny<CancellationToken>()))
            .Callback<Domain.Entities.Enrollment, CancellationToken>((e, _) => added = e)
            .Returns(Task.CompletedTask);

        CreateManualEnrollmentRequest request = MemberRequest() with { DateOfBirth = dateOfBirth };

        Result<Guid> result = await _service.AddGroupMemberAsync(
            SeriesIdG, group.Id, request, OrgIdG, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        added.Should().NotBeNull();
        added!.Category.Should().Be(expected);
    }

    [Test]
    public async Task CreateManualEnrollmentAsync_IsExemptFromMinimumAvailableSlots()
    {
        LessonSerie series = BuildActiveSeries(templateEntries: 3);
        series.MinimumAvailableSlots = 3;
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _enrollmentRepo
            .Setup(r => r.CountActiveBySeriesAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(0);
        _enrollmentRepo
            .Setup(r => r.IsDuplicateParticipantAsync(
                SeriesId, "parent@example.com", "Nieuwe speler", It.IsAny<DateOnly?>(),
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        _enrollmentFormRepo
            .Setup(r => r.GetBySeriesIdReadOnlyAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((EnrollmentForm?)null);
        _orgSettingsRepo
            .Setup(r => r.GetByOrganizationReadOnlyAsync(OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((OrganizationSettings?)null);
        _enrollmentRepo
            .Setup(r => r.AddAsync(It.IsAny<Enrollment>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);
        _emailOutboxRepository
            .Setup(r => r.AddRangeAsync(It.IsAny<IEnumerable<EmailOutboxMessage>>(), It.IsAny<CancellationToken>()))
            .Returns(Task.CompletedTask);

        Result<Guid> result = await _service.CreateManualEnrollmentAsync(
            SeriesId,
            new CreateManualEnrollmentRequest
            {
                StudentName = "Nieuwe speler",
                ContactEmail = "parent@example.com",
                DateOfBirth = "2010-05-10",
            },
            OrgId);

        result.IsSuccess.Should().BeTrue();
    }

    // ── MinimumAvailableSlots ─────────────────────────────────────────────────

    private static SubmitEnrollmentRequest RequestWithPreferences(params (Guid SlotId, int Preference)[] prefs) => new()
    {
        StudentName = "Alice",
        StudentEmail = "alice@test.be",
        EnrollmentType = "solo",
        TimeSlotPreferences = prefs
            .Select(p => new TimeSlotPreferenceDto { WeeklyTemplateEntryId = p.SlotId, Preference = p.Preference })
            .ToList(),
    };

    [Test]
    public async Task SubmitEnrollment_BelowMinimumAvailableSlots_IsRejected()
    {
        LessonSerie series = BuildActiveSeries(templateEntries: 4);
        series.MinimumAvailableSlots = 3;
        SetupSuccessfulEnrollment(series, "alice@test.be");
        List<Guid> slots = series.WeeklyTemplate.Select(w => w.Id).ToList();

        Result<Guid> result = await _submitService.SubmitAsync(SeriesId, RequestWithPreferences(
            (slots[0], 1), (slots[1], 2)));

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Validation
            && e.Message == "Kies minstens 3 tijdvakken waarop je kunt.");
        _enrollmentRepo.Verify(r => r.AddAsync(It.IsAny<Enrollment>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task SubmitEnrollment_UnavailableSlotsDoNotCount()
    {
        LessonSerie series = BuildActiveSeries(templateEntries: 4);
        series.MinimumAvailableSlots = 3;
        SetupSuccessfulEnrollment(series, "alice@test.be");
        List<Guid> slots = series.WeeklyTemplate.Select(w => w.Id).ToList();

        Result<Guid> result = await _submitService.SubmitAsync(SeriesId, RequestWithPreferences(
            (slots[0], 1), (slots[1], 2), (slots[2], 3), (slots[3], 3)));

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Code == ErrorCodes.Validation);
    }

    [Test]
    public async Task SubmitEnrollment_AvailableAndPreferredCountTowardsMinimum()
    {
        LessonSerie series = BuildActiveSeries(templateEntries: 4);
        series.MinimumAvailableSlots = 3;
        SetupSuccessfulEnrollment(series, "alice@test.be");
        List<Guid> slots = series.WeeklyTemplate.Select(w => w.Id).ToList();

        Result<Guid> result = await _submitService.SubmitAsync(SeriesId, RequestWithPreferences(
            (slots[0], 1), (slots[1], 2), (slots[2], 1), (slots[3], 3)));

        result.IsSuccess.Should().BeTrue();
    }

    [Test]
    public async Task SubmitEnrollment_UnknownSlotIdsDoNotCount()
    {
        LessonSerie series = BuildActiveSeries(templateEntries: 2);
        series.MinimumAvailableSlots = 2;
        SetupSuccessfulEnrollment(series, "alice@test.be");
        Guid slot = series.WeeklyTemplate.First().Id;

        Result<Guid> result = await _submitService.SubmitAsync(SeriesId, RequestWithPreferences(
            (slot, 1), (Guid.NewGuid(), 1)));

        result.IsSuccess.Should().BeFalse();
    }

    [Test]
    public async Task SubmitEnrollment_WithoutPreferences_IsRejectedWhenSeriesHasSlots()
    {
        LessonSerie series = BuildActiveSeries(templateEntries: 2);
        SetupSuccessfulEnrollment(series, "alice@test.be");

        Result<Guid> result = await _submitService.SubmitAsync(SeriesId, new SubmitEnrollmentRequest
        {
            StudentName = "Alice",
            StudentEmail = "alice@test.be",
            EnrollmentType = "solo",
        });

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Message == "Kies minstens 1 tijdvak waarop je kunt.");
    }

    [Test]
    public async Task GetPublicLessonSerie_ExposesMinimumAvailableSlots()
    {
        LessonSerie series = BuildActiveSeries(templateEntries: 3);
        series.MinimumAvailableSlots = 2;
        _lessonSeriesRepo
            .Setup(r => r.GetByIdPublicAsync(SeriesId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        Result<PublicLessonSerieDto> result = await _service.GetPublicLessonSerieAsync(SeriesId);

        result.IsSuccess.Should().BeTrue();
        result.Value!.MinimumAvailableSlots.Should().Be(2);
    }
}

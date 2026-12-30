using CoachOS.Application.Abstractions;
using System.Security.Cryptography;
using System.Text;
using CoachOS.Application.Payments.DTOs;
using CoachOS.Application.Pricing;
using CoachOS.Application.StudentConfirmation;
using CoachOS.Application.StudentConfirmation.DTOs;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Interfaces;
using CoachOS.Domain.Models;
using CoachOS.Tests.TestHelpers;
using AwesomeAssertions;
using Microsoft.Extensions.Logging;
using Moq;
using NUnit.Framework;

namespace CoachOS.Tests.Services;

/// <summary>
/// Regression tests voor de staleness-bug in <see cref="StudentConfirmationService.TryFinalizeSeriesAsync"/>.
/// <para>
/// Context: <see cref="IAssignmentConfirmationTokenRepository.TryClaimResponseAsync"/> muteert de DB via
/// <c>ExecuteUpdateAsync</c>, wat de EF change tracker bypasst. Een opvolgende tracking-read via
/// <c>GetBySeriesAsync</c> zou via identity resolution een stale in-memory token teruggeven
/// (Response=Pending), waardoor de anyPending-guard de serie nooit zou finaliseren op het student-pad.
/// </para>
/// </summary>
[TestFixture]
public class StudentConfirmationServiceTests
{
    private Mock<IAssignmentConfirmationTokenRepository> _tokenRepo = null!;
    private Mock<IScheduleAssignmentRepository> _assignmentRepo = null!;
    private Mock<ILessonSerieRepository> _seriesRepo = null!;
    private Mock<IPaymentRepository> _paymentRepo = null!;
    private Mock<CoachOS.Application.Payments.IPaymentService> _paymentService = null!;
    private Mock<IPricingService> _pricingService = null!;
    private Mock<IEnrollmentRepository> _enrollmentRepo = null!;
    private Mock<IEmailService> _emailService = null!;
    private Mock<IEmailOrganizationContext> _mailOrganization = null!;
    private Mock<CoachOS.Application.Planning.IConfirmationOrchestrationService> _confirmationOrchestration = null!;
    private Mock<ILogger<StudentConfirmationService>> _logger = null!;
    private Mock<IUnitOfWork> _unitOfWork = null!;
    private StudentConfirmationService _sut = null!;

    private static readonly Guid OrgId = Guid.NewGuid();
    private static readonly Guid SeriesId = Guid.NewGuid();
    private static readonly Guid SlotId = Guid.NewGuid();

    /// <summary>Totaal uit de prijsmatrix — bewust géén veelvoud van SeriesPrice.</summary>
    private const decimal MatrixTotal = 137.50m;

    /// <summary>Legacy prijs per persoon op LessonSerie; mag nooit meer gebruikt worden.</summary>
    private const decimal SeriesPrice = 40m;

    private void SetupPrice(decimal total, int groupSize)
    {
        _pricingService
            .Setup(p => p.CalculateForGroupAsync(
                It.IsAny<Guid>(), It.IsAny<IReadOnlyList<Enrollment>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<PriceBreakdown>.Ok(new PriceBreakdown
            {
                Total = total,
                GroupSize = groupSize,
                UsedLegacyPrice = false,
            }));

        // Cash-pad maakt per lid een betaling met een eigen bedrag; gelijk verdeeld,
        // zodat de som gelijk is aan het groepstotaal.
        _pricingService
            .Setup(p => p.CalculatePerParticipantAsync(
                It.IsAny<Guid>(), It.IsAny<IReadOnlyList<Enrollment>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((Guid _, IReadOnlyList<Enrollment> participants, CancellationToken _) =>
            {
                int n = participants.Count;
                decimal each = Math.Round(total / n, 2, MidpointRounding.AwayFromZero);
                Dictionary<Guid, decimal> dict = [];
                decimal running = 0m;
                for (int i = 0; i < n; i++)
                {
                    // Laatste lid draagt het restbedrag zodat de som exact het totaal is.
                    decimal amount = i == n - 1 ? total - running : each;
                    dict[participants[i].Id] = amount;
                    running += amount;
                }
                return Result<IReadOnlyDictionary<Guid, decimal>>.Ok(
                    (IReadOnlyDictionary<Guid, decimal>)dict);
            });
    }

    [SetUp]
    public void SetUp()
    {
        _tokenRepo = new Mock<IAssignmentConfirmationTokenRepository>();
        _assignmentRepo = new Mock<IScheduleAssignmentRepository>();
        // Default: geen toewijzingen (Moq gaf anders null voor de lijst). Tests die
        // toewijzingen nodig hebben, overschrijven dit met een specifiekere setup.
        _assignmentRepo.Setup(r => r.GetBySeriesAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync([]);
        _seriesRepo = new Mock<ILessonSerieRepository>();
        _paymentRepo = new Mock<IPaymentRepository>();
        _paymentService = new Mock<CoachOS.Application.Payments.IPaymentService>();
        _pricingService = new Mock<IPricingService>();
        _enrollmentRepo = new Mock<IEnrollmentRepository>();
        _emailService = new Mock<IEmailService>();
        _mailOrganization = new Mock<IEmailOrganizationContext>();
        _confirmationOrchestration = new Mock<CoachOS.Application.Planning.IConfirmationOrchestrationService>();
        _logger = new Mock<ILogger<StudentConfirmationService>>();
        _unitOfWork = new Mock<IUnitOfWork>();

        // Default: prijsmatrix levert een vast totaal dat losstaat van
        // LessonSerie.Price, zodat tests kunnen bewijzen dat het bedrag uit
        // IPricingService komt en niet uit de oude Price * n formule.
        SetupPrice(MatrixTotal, groupSize: 1);

        _sut = new StudentConfirmationService(
            _tokenRepo.Object,
            _assignmentRepo.Object,
            _seriesRepo.Object,
            _paymentRepo.Object,
            _paymentService.Object,
            _pricingService.Object,
            _enrollmentRepo.Object,
            _unitOfWork.Object,
            _emailService.Object,
            _mailOrganization.Object,
            _confirmationOrchestration.Object,
            _logger.Object,
            TimeProvider.System);
    }

    /// <summary>
    /// Regressietest voor een DayOfWeek-conventiebug: <c>slot.DayOfWeek</c> gebruikt de
    /// app-conventie (0=maandag ... 6=zondag), niet System.DayOfWeek (0=zondag). Een
    /// rechtstreekse (DayOfWeek)-cast interpreteerde woensdag (2) als dinsdag, waardoor
    /// de kalenderdownload (en de "Wachten op bevestiging"-weergave elders) de verkeerde
    /// dag toonde — reëel voorgevallen in productie (Evy Hertogs: Wo 19:00 getoond als Di 19:00).
    /// </summary>
    [Test]
    public async Task GenerateCalendarAsync_SlotOnWednesday_NextOccurrenceFallsOnWednesday()
    {
        const string rawToken = "calendar-raw-token";
        string hash = HashToken(rawToken);

        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        WeeklyTemplateEntry slot = series.WeeklyTemplate.First();
        slot.DayOfWeek = 2; // Woensdag in app-conventie
        slot.StartTime = new TimeOnly(19, 0);
        slot.EndTime = new TimeOnly(20, 0);

        Enrollment enrollment = PlanningServiceTests.BuildEnrollment("Evy", OrgId, SeriesId);

        ScheduleAssignment assignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentId = enrollment.Id,
            Enrollment = enrollment,
            Status = ScheduleAssignmentStatus.Confirmed,
        };

        AssignmentConfirmationToken token = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            ScheduleAssignmentId = assignment.Id,
            EnrollmentId = enrollment.Id,
            TokenHash = hash,
            Response = ConfirmationResponse.Confirmed,
            ExpiresAt = DateTime.UtcNow.AddHours(72),
            ScheduleAssignment = assignment,
            Enrollment = enrollment,
        };

        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>()))
            .ReturnsAsync(token);
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        // "Vandaag" vastgezet op maandag 1 juni 2026 (Brussels tijd) — de eerstvolgende
        // woensdag daarna is 3 juni 2026.
        FixedTimeProvider fixedTime = new(new DateTimeOffset(2026, 6, 1, 10, 0, 0, TimeSpan.Zero));
        StudentConfirmationService sut = new(
            _tokenRepo.Object,
            _assignmentRepo.Object,
            _seriesRepo.Object,
            _paymentRepo.Object,
            _paymentService.Object,
            _pricingService.Object,
            _enrollmentRepo.Object,
            _unitOfWork.Object,
            _emailService.Object,
            _mailOrganization.Object,
            _confirmationOrchestration.Object,
            _logger.Object,
            fixedTime);

        Result<string> result = await sut.GenerateCalendarAsync(rawToken, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        // 19:00 CEST (zomertijd, UTC+2) op 3 juni 2026 = 17:00 UTC.
        result.Value.Should().Contain("DTSTART:20260603T170000Z");
    }

    [Test]
    public async Task ConfirmAsync_LastPendingConfirmation_FlipsSeriesToScheduled_UsingNoTrackingRead()
    {
        // Arrange: soloenrollment, 1 token, student is de laatste bevestiger.
        const string rawToken = "demo-raw-token";
        string hash = HashToken(rawToken);

        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.PlanningStatus = PlanningStatus.AwaitingConfirmation;
        series.Price = 80m;

        Enrollment enrollment = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);

        ScheduleAssignment assignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentId = enrollment.Id,
            Enrollment = enrollment,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };

        AssignmentConfirmationToken token = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            ScheduleAssignmentId = assignment.Id,
            EnrollmentId = enrollment.Id,
            TokenHash = hash,
            Response = ConfirmationResponse.Pending,
            ExpiresAt = DateTime.UtcNow.AddHours(72),
            ScheduleAssignment = assignment,
            Enrollment = enrollment,
        };

        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>()))
            .ReturnsAsync(token);

        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        _tokenRepo.Setup(r => r.TryClaimResponseAsync(
                token.Id, ConfirmationResponse.Confirmed, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        // Bewust: tracking-variant levert STALE data (Pending). Als de service deze gebruikt,
        // zou anyPending true zijn en zou de serie in AwaitingConfirmation blijven → test faalt.
        _tokenRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<AssignmentConfirmationToken>
            {
                StaleCopyOf(token), // Response nog Pending (stale)
            });

        // No-tracking variant levert FRESH data (Confirmed) — zoals DB werkelijk is na ExecuteUpdate.
        _tokenRepo.Setup(r => r.GetBySeriesAsNoTrackingAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<AssignmentConfirmationToken>
            {
                FreshCopyOf(token, ConfirmationResponse.Confirmed),
            });

        assignment.Status = ScheduleAssignmentStatus.Confirmed;
        _assignmentRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ScheduleAssignment> { assignment });

        // Online, want cash finaliseert de reeks sinds Task 7 niet meer meteen
        // (camp-stijl: wacht op admin-bevestiging) — deze test bewijst de
        // no-tracking staleness-fix van TryFinalizeSeriesAsync, niet het cash-pad.
        _paymentService.Setup(p => p.CreatePaymentForEnrollmentAsync(
                enrollment.Id, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<CreatePaymentResultDto>.Ok(
                new CreatePaymentResultDto(Guid.NewGuid(), "https://mollie.test/checkout")));

        // Act
        var result = await _sut.ConfirmAsync(
            rawToken,
            new ConfirmRequest { PaymentMethod = (int)PaymentMethod.Online },
            CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        series.PlanningStatus.Should().Be(PlanningStatus.Scheduled,
            "de serie moet finaliseren wanneer de no-tracking read aantoont dat alles bevestigd is");
        enrollment.ActiveSince.Should().NotBeNull(
            "de leerling telt mee als actieve leerling vanaf het bevestigen via de mail-link");

        _tokenRepo.Verify(
            r => r.GetBySeriesAsNoTrackingAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()),
            Times.AtLeastOnce,
            "TryFinalizeSeriesAsync MOET de no-tracking variant gebruiken om de stale-read bug te vermijden");
    }

    [Test]
    public async Task ConfirmAsync_ParticipantWithDeclinedWithoutReplacement_DoesNotFinalize()
    {
        // Arrange: 2 deelnemers. Eén confirmed, één declined zonder vervanging.
        // Reeks mag NIET naar Scheduled flippen ondanks dat er geen pending tokens meer zijn.
        const string rawToken = "demo-raw-token-2";
        string hash = HashToken(rawToken);

        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.PlanningStatus = PlanningStatus.AwaitingConfirmation;
        series.Price = 80m;

        Enrollment alice = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        Enrollment bob = PlanningServiceTests.BuildEnrollment("Bob", OrgId, SeriesId);

        ScheduleAssignment aliceAssignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentId = alice.Id,
            Enrollment = alice,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };
        ScheduleAssignment bobAssignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentId = bob.Id,
            Enrollment = bob,
            Status = ScheduleAssignmentStatus.Declined, // Bob heeft eerder gedeclined zonder pick-alternative
        };

        AssignmentConfirmationToken aliceToken = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            ScheduleAssignmentId = aliceAssignment.Id,
            EnrollmentId = alice.Id,
            TokenHash = hash,
            Response = ConfirmationResponse.Pending,
            ExpiresAt = DateTime.UtcNow.AddHours(72),
            ScheduleAssignment = aliceAssignment,
            Enrollment = alice,
        };
        AssignmentConfirmationToken bobToken = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            ScheduleAssignmentId = bobAssignment.Id,
            EnrollmentId = bob.Id,
            TokenHash = "bob-hash",
            Response = ConfirmationResponse.Declined,
            ExpiresAt = DateTime.UtcNow.AddHours(72),
            ScheduleAssignment = bobAssignment,
            Enrollment = bob,
        };

        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>()))
            .ReturnsAsync(aliceToken);

        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        _tokenRepo.Setup(r => r.TryClaimResponseAsync(
                aliceToken.Id, ConfirmationResponse.Confirmed, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        aliceAssignment.Status = ScheduleAssignmentStatus.Confirmed;

        _tokenRepo.Setup(r => r.GetBySeriesAsNoTrackingAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<AssignmentConfirmationToken>
            {
                FreshCopyOf(aliceToken, ConfirmationResponse.Confirmed),
                FreshCopyOf(bobToken, ConfirmationResponse.Declined),
            });

        _assignmentRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ScheduleAssignment> { aliceAssignment, bobAssignment });

        // Online, want cash finaliseert de reeks sinds Task 7 niet meer meteen — deze
        // test bewijst de "declined zonder vervanging blokkeert finalize" guard, niet
        // het cash-pad.
        _paymentService.Setup(p => p.CreatePaymentForEnrollmentAsync(
                alice.Id, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<CreatePaymentResultDto>.Ok(
                new CreatePaymentResultDto(Guid.NewGuid(), "https://mollie.test/checkout")));

        // Act
        var result = await _sut.ConfirmAsync(
            rawToken,
            new ConfirmRequest { PaymentMethod = (int)PaymentMethod.Online },
            CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        series.PlanningStatus.Should().Be(PlanningStatus.AwaitingConfirmation,
            "Bob heeft een Declined zonder Confirmed vervanging — de reeks is niet rond.");
    }

    [Test]
    public async Task ConfirmAsync_ExpiredNonResponder_DoesNotBlockFinalize()
    {
        // Regression guard voor docs/student-confirmation-cash-mvp.md:163:
        // "Expired tokens count as handled — so one non-responder doesn't block the series forever."
        //
        // Scenario: Alice bevestigt als laatste actieve deelnemer. Charlie is een niet-
        // responder: zijn token is verlopen (Pending + ExpiresAt in het verleden) en zijn
        // ScheduleAssignment staat nog op AwaitingConfirmation (er is geen sweeper).
        // De reeks MOET alsnog naar Scheduled flippen.
        const string rawToken = "demo-raw-token-3";
        string hash = HashToken(rawToken);

        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.PlanningStatus = PlanningStatus.AwaitingConfirmation;
        series.Price = 80m;

        Enrollment alice = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        Enrollment charlie = PlanningServiceTests.BuildEnrollment("Charlie", OrgId, SeriesId);

        ScheduleAssignment aliceAssignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentId = alice.Id,
            Enrollment = alice,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };
        ScheduleAssignment charlieAssignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentId = charlie.Id,
            Enrollment = charlie,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation, // non-responder blijft awaiting
        };

        AssignmentConfirmationToken aliceToken = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            ScheduleAssignmentId = aliceAssignment.Id,
            EnrollmentId = alice.Id,
            TokenHash = hash,
            Response = ConfirmationResponse.Pending,
            ExpiresAt = DateTime.UtcNow.AddHours(72),
            ScheduleAssignment = aliceAssignment,
            Enrollment = alice,
        };
        AssignmentConfirmationToken charlieTokenExpired = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            ScheduleAssignmentId = charlieAssignment.Id,
            EnrollmentId = charlie.Id,
            TokenHash = "charlie-hash",
            Response = ConfirmationResponse.Pending,
            ExpiresAt = DateTime.UtcNow.AddHours(-1), // verlopen — telt als "handled"
            ScheduleAssignment = charlieAssignment,
            Enrollment = charlie,
        };

        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>()))
            .ReturnsAsync(aliceToken);

        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        _tokenRepo.Setup(r => r.TryClaimResponseAsync(
                aliceToken.Id, ConfirmationResponse.Confirmed, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        aliceAssignment.Status = ScheduleAssignmentStatus.Confirmed;

        _tokenRepo.Setup(r => r.GetBySeriesAsNoTrackingAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<AssignmentConfirmationToken>
            {
                FreshCopyOf(aliceToken, ConfirmationResponse.Confirmed),
                charlieTokenExpired, // Pending + expired
            });

        _assignmentRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ScheduleAssignment> { aliceAssignment, charlieAssignment });

        // Online, want cash finaliseert de reeks sinds Task 7 niet meer meteen — deze
        // test bewijst dat expired non-responders finalize niet blokkeren, niet het
        // cash-pad.
        _paymentService.Setup(p => p.CreatePaymentForEnrollmentAsync(
                alice.Id, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<CreatePaymentResultDto>.Ok(
                new CreatePaymentResultDto(Guid.NewGuid(), "https://mollie.test/checkout")));

        // Act
        var result = await _sut.ConfirmAsync(
            rawToken,
            new ConfirmRequest { PaymentMethod = (int)PaymentMethod.Online },
            CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        series.PlanningStatus.Should().Be(PlanningStatus.Scheduled,
            "expired non-responders tellen als 'handled' per MVP-contract — zij mogen de reeks niet blokkeren");
    }

    // ── Prijsberekening via IPricingService ──────────────────────────────────

    [Test]
    public async Task ConfirmAsync_CashGroup_BooksAmountFromPricingService_NotSeriesPriceTimesGroupSize()
    {
        // Arrange: groep van 3. Legacy formule zou 3 × 40 = 120 boeken; de
        // prijsmatrix geeft 137,50. Alleen dat laatste bedrag is correct.
        const string rawToken = "pricing-confirm-token";
        string hash = HashToken(rawToken);
        SetupPrice(MatrixTotal, groupSize: 3);

        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.PlanningStatus = PlanningStatus.AwaitingConfirmation;
        series.Price = SeriesPrice;
        series.AcceptManualPayment = true; // gating: cash moet expliciet toegelaten zijn

        Enrollment leader = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        Enrollment member1 = PlanningServiceTests.BuildEnrollment("Bob", OrgId, SeriesId);
        Enrollment member2 = PlanningServiceTests.BuildEnrollment("Cara", OrgId, SeriesId);

        EnrollmentGroup group = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            LeaderEnrollmentId = leader.Id,
            Members = [leader, member1, member2],
        };

        ScheduleAssignment assignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentGroupId = group.Id,
            EnrollmentGroup = group,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };

        AssignmentConfirmationToken token = BuildToken(hash, assignment, leader);

        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>()))
            .ReturnsAsync(token);
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _tokenRepo.Setup(r => r.TryClaimResponseAsync(
                token.Id, ConfirmationResponse.Confirmed, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        _tokenRepo.Setup(r => r.GetBySeriesAsNoTrackingAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<AssignmentConfirmationToken>());

        List<Payment> booked = [];
        _paymentRepo.Setup(r => r.AddAsync(It.IsAny<Payment>(), It.IsAny<CancellationToken>()))
            .Callback<Payment, CancellationToken>((p, _) => booked.Add(p));

        // Act
        var result = await _sut.ConfirmAsync(
            rawToken,
            new ConfirmRequest { PaymentMethod = (int)PaymentMethod.Cash },
            CancellationToken.None);

        // Assert: per lid één betaling; de som is het groepstotaal uit de prijsmatrix.
        result.IsSuccess.Should().BeTrue();
        booked.Should().HaveCount(3);
        booked.Sum(p => p.Amount).Should().Be(MatrixTotal,
            "het bedrag moet uit IPricingService komen, niet uit series.Price * groepsgrootte");
        booked.Sum(p => p.Amount).Should().NotBe(SeriesPrice * 3);
        booked.Should().OnlyContain(p =>
            p.Status == PaymentStatus.Pending && p.PaidAt == null && p.Method == PaymentMethod.Cash);
        booked.Select(p => p.EnrollmentId).Should().BeEquivalentTo(
            new Guid?[] { leader.Id, member1.Id, member2.Id },
            "elk groepslid krijgt een eigen openstaande betaling");

        group.Members.Should().OnlyContain(m => m.Status == EnrollmentStatus.PendingPayment,
            "de groep moet op PendingPayment staan, niet Confirmed, tot de club de betaling bevestigt");

        // Publieke link zonder tenant: de cash-mail hoort bij de club van het token.
        _mailOrganization.Verify(m => m.Use(token.OrganizationId), Times.Once);

        // De volledige groep (leider inbegrepen) moet aan de per-deelnemer-berekening gevoerd zijn.
        _pricingService.Verify(p => p.CalculatePerParticipantAsync(
                SeriesId,
                It.Is<IReadOnlyList<Enrollment>>(l => l.Count == 3 && l.Any(e => e.Id == leader.Id)),
                It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Test]
    public async Task ConfirmAsync_PricingFails_PropagatesErrorAndDoesNotClaimToken()
    {
        // Arrange
        const string rawToken = "pricing-fail-token";
        string hash = HashToken(rawToken);

        _pricingService
            .Setup(p => p.CalculatePerParticipantAsync(
                It.IsAny<Guid>(), It.IsAny<IReadOnlyList<Enrollment>>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<IReadOnlyDictionary<Guid, decimal>>.Fail(
                new Error(ErrorCodes.NotFound, "Lessenreeks niet gevonden.")));

        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.AcceptManualPayment = true; // gating moet cash toelaten zodat pricing-fout het echte pad test
        Enrollment enrollment = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        ScheduleAssignment assignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentId = enrollment.Id,
            Enrollment = enrollment,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };

        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>()))
            .ReturnsAsync(BuildToken(hash, assignment, enrollment));
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        // Act
        var result = await _sut.ConfirmAsync(
            rawToken,
            new ConfirmRequest { PaymentMethod = (int)PaymentMethod.Cash },
            CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().ContainSingle(e => e.Message == "Lessenreeks niet gevonden.");

        _tokenRepo.Verify(r => r.TryClaimResponseAsync(
                It.IsAny<Guid>(), It.IsAny<ConfirmationResponse>(),
                It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Never,
            "een mislukte prijsberekening mag de bevestiging niet verbruiken");
        _paymentRepo.Verify(r => r.AddAsync(It.IsAny<Payment>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task PickAlternativeAsync_CashGroup_BooksAmountFromPricingService()
    {
        // Arrange: groep van 2 die een alternatief tijdslot kiest en cash betaalt.
        const string rawToken = "pricing-alt-token";
        string hash = HashToken(rawToken);
        SetupPrice(MatrixTotal, groupSize: 2);

        Guid altSlotId = Guid.NewGuid();
        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.PlanningStatus = PlanningStatus.AwaitingConfirmation;
        series.Price = SeriesPrice;
        series.AcceptManualPayment = true; // gating: cash moet expliciet toegelaten zijn
        series.WeeklyTemplate.First().MaxStudents = 10;
        // Een tweede, ánder tijdslot: dát wordt het alternatief. Het geweigerde slot
        // (SlotId) mag niet opnieuw gekozen worden.
        series.WeeklyTemplate.Add(new WeeklyTemplateEntry
        {
            Id = altSlotId,
            LessonSerieId = SeriesId,
            DayOfWeek = 3,
            StartTime = new TimeOnly(18, 0),
            EndTime = new TimeOnly(19, 0),
            CourtName = "Baan 2",
            MaxStudents = 10,
        });

        Enrollment leader = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        Enrollment member = PlanningServiceTests.BuildEnrollment("Bob", OrgId, SeriesId);
        EnrollmentGroup group = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            LeaderEnrollmentId = leader.Id,
            Members = [leader, member],
        };

        ScheduleAssignment oldAssignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentGroupId = group.Id,
            EnrollmentGroup = group,
            Status = ScheduleAssignmentStatus.Declined,
        };

        AssignmentConfirmationToken token = BuildToken(hash, oldAssignment, leader);
        token.Response = ConfirmationResponse.Declined;

        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>()))
            .ReturnsAsync(token);
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _assignmentRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ScheduleAssignment>());
        _tokenRepo.Setup(r => r.TryTransitionResponseAsync(
                token.Id, ConfirmationResponse.Declined, ConfirmationResponse.Confirmed,
                It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        _tokenRepo.Setup(r => r.GetBySeriesAsNoTrackingAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<AssignmentConfirmationToken>());

        List<Payment> booked = [];
        _paymentRepo.Setup(r => r.AddAsync(It.IsAny<Payment>(), It.IsAny<CancellationToken>()))
            .Callback<Payment, CancellationToken>((p, _) => booked.Add(p));

        // Act
        var result = await _sut.PickAlternativeAsync(
            rawToken,
            new PickAlternativeRequest
            {
                WeeklyTemplateEntryId = altSlotId,
                PaymentMethod = (int)PaymentMethod.Cash,
            },
            CancellationToken.None);

        // Assert: per lid één betaling; de som is het groepstotaal.
        result.IsSuccess.Should().BeTrue();
        booked.Should().HaveCount(2);
        booked.Sum(p => p.Amount).Should().Be(MatrixTotal);
        booked.Sum(p => p.Amount).Should().NotBe(SeriesPrice * 2,
            "de legacy formule series.Price * groepsgrootte mag niet meer gebruikt worden");
        booked.Should().OnlyContain(p =>
            p.Status == PaymentStatus.Pending && p.PaidAt == null && p.Method == PaymentMethod.Cash);

        group.Members.Should().OnlyContain(m => m.Status == EnrollmentStatus.PendingPayment,
            "de groep moet op PendingPayment staan, niet Confirmed, tot de club de betaling bevestigt");
    }

    [Test]
    public async Task PickAlternativeAsync_SameSlotAsDeclined_ReturnsValidationErrorNotDbCrash()
    {
        // Regressie: het net-geweigerde slot opnieuw kiezen zou een tweede
        // ScheduleAssignment met dezelfde (reeks, slot, groep)-tuple invoegen en op de
        // DB unique index stuklopen (23505 → 500). De service moet dit als propere
        // validatiefout weigeren vóór er iets wordt aangemaakt.
        const string rawToken = "same-slot-token";
        string hash = HashToken(rawToken);

        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.PlanningStatus = PlanningStatus.AwaitingConfirmation;
        series.AcceptManualPayment = true; // gating mag deze regressie niet maskeren
        series.WeeklyTemplate.First().MaxStudents = 10;

        Enrollment enrollment = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        ScheduleAssignment oldAssignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentId = enrollment.Id,
            Enrollment = enrollment,
            Status = ScheduleAssignmentStatus.Declined,
        };

        AssignmentConfirmationToken token = BuildToken(hash, oldAssignment, enrollment);
        token.Response = ConfirmationResponse.Declined;

        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>()))
            .ReturnsAsync(token);
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        // Act: kies exact het geweigerde slot opnieuw.
        var result = await _sut.PickAlternativeAsync(
            rawToken,
            new PickAlternativeRequest
            {
                WeeklyTemplateEntryId = SlotId,
                PaymentMethod = (int)PaymentMethod.Cash,
            },
            CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Validation);
        _tokenRepo.Verify(r => r.TryTransitionResponseAsync(
                It.IsAny<Guid>(), It.IsAny<ConfirmationResponse>(), It.IsAny<ConfirmationResponse>(),
                It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Never, "de token mag niet verbruikt worden bij een geweigerd slot");
        _assignmentRepo.Verify(r => r.AddRangeAsync(
                It.IsAny<IEnumerable<ScheduleAssignment>>(), It.IsAny<CancellationToken>()),
            Times.Never, "er mag geen dubbele toewijzing aangemaakt worden");
    }

    [Test]
    public async Task DeclineAsync_DoesNotOfferTheJustDeclinedSlotAsAlternative()
    {
        // Het geweigerde slot mag niet in de lijst met alternatieven terugkomen: opnieuw
        // kiezen zou op de DB unique index stuklopen.
        const string rawToken = "decline-slots-token";
        string hash = HashToken(rawToken);

        Guid altSlotId = Guid.NewGuid();
        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.WeeklyTemplate.First().MaxStudents = 10;
        series.WeeklyTemplate.Add(new WeeklyTemplateEntry
        {
            Id = altSlotId,
            LessonSerieId = SeriesId,
            DayOfWeek = 3,
            StartTime = new TimeOnly(18, 0),
            EndTime = new TimeOnly(19, 0),
            CourtName = "Baan 2",
            MaxStudents = 10,
        });

        Enrollment enrollment = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        ScheduleAssignment assignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentId = enrollment.Id,
            Enrollment = enrollment,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };

        AssignmentConfirmationToken token = BuildToken(hash, assignment, enrollment);

        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>()))
            .ReturnsAsync(token);
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _assignmentRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ScheduleAssignment> { assignment });
        _tokenRepo.Setup(r => r.TryClaimResponseAsync(
                token.Id, ConfirmationResponse.Declined, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        // Act
        var result = await _sut.DeclineAsync(rawToken, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        result.Value!.Should().NotContain(s => s.WeeklyTemplateEntryId == SlotId,
            "het net-geweigerde slot mag niet als alternatief aangeboden worden");
        result.Value!.Should().Contain(s => s.WeeklyTemplateEntryId == altSlotId);
    }

    [Test]
    public async Task GetByTokenAsync_ReturnsTotalAndPerPersonPriceFromPricingService()
    {
        // Arrange: groep van 3, matrixtotaal 137,50 → 45,83 per persoon (afgerond).
        const string rawToken = "pricing-details-token";
        string hash = HashToken(rawToken);
        SetupPrice(MatrixTotal, groupSize: 3);

        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.Price = SeriesPrice;

        Enrollment leader = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        Enrollment member1 = PlanningServiceTests.BuildEnrollment("Bob", OrgId, SeriesId);
        Enrollment member2 = PlanningServiceTests.BuildEnrollment("Cara", OrgId, SeriesId);
        EnrollmentGroup group = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            LeaderEnrollmentId = leader.Id,
            Members = [leader, member1, member2],
        };

        ScheduleAssignment assignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentGroupId = group.Id,
            EnrollmentGroup = group,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };

        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>()))
            .ReturnsAsync(BuildToken(hash, assignment, leader));
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        // Act
        var result = await _sut.GetByTokenAsync(rawToken, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        result.Value!.TotalPrice.Should().Be(MatrixTotal);
        result.Value.PricePerPerson.Should().Be(45.83m,
            "per persoon = totaal / groepsgrootte, afgerond op 2 decimalen");
        result.Value.PricePerPerson.Should().NotBe(SeriesPrice,
            "het legacy veld LessonSerie.Price mag niet meer getoond worden");
    }

    // ── Server-side betaalmethode-gating (Task 7) ─────────────────────────────

    [Test]
    public async Task Confirm_rejects_online_when_series_disallows_online()
    {
        // Arrange: de reeks staat online betalen niet toe (wel cash), maar de
        // student kiest toch Online.
        const string rawToken = "gating-online-token";
        string hash = HashToken(rawToken);

        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.PlanningStatus = PlanningStatus.AwaitingConfirmation;
        series.AcceptOnlinePayment = false;
        series.AcceptManualPayment = true;

        Enrollment enrollment = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        ScheduleAssignment assignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentId = enrollment.Id,
            Enrollment = enrollment,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };

        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>()))
            .ReturnsAsync(BuildToken(hash, assignment, enrollment));
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);

        // Act
        var result = await _sut.ConfirmAsync(
            rawToken,
            new ConfirmRequest { PaymentMethod = (int)PaymentMethod.Online },
            CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Validation);

        _paymentService.Verify(p => p.CreatePaymentForEnrollmentAsync(
                It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()),
            Times.Never,
            "een geweigerde betaalmethode mag nooit een Mollie-call triggeren");
        _tokenRepo.Verify(r => r.TryClaimResponseAsync(
                It.IsAny<Guid>(), It.IsAny<ConfirmationResponse>(),
                It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Never,
            "een geweigerde betaalmethode mag de bevestiging niet verbruiken");
    }

    [Test]
    public async Task Confirm_cash_sets_pending_payment_not_paid()
    {
        // Arrange: solo-inschrijving, cash toegelaten. Cash is sinds Task 7
        // camp-stijl: registreert een openstaande betaling i.p.v. meteen Paid.
        const string rawToken = "gating-cash-token";
        string hash = HashToken(rawToken);

        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.PlanningStatus = PlanningStatus.AwaitingConfirmation;
        series.AcceptManualPayment = true;

        Enrollment enrollment = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        ScheduleAssignment assignment = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId,
            EnrollmentId = enrollment.Id,
            Enrollment = enrollment,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };

        AssignmentConfirmationToken token = BuildToken(hash, assignment, enrollment);

        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>()))
            .ReturnsAsync(token);
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(series);
        _tokenRepo.Setup(r => r.TryClaimResponseAsync(
                token.Id, ConfirmationResponse.Confirmed, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        Payment? booked = null;
        _paymentRepo.Setup(r => r.AddAsync(It.IsAny<Payment>(), It.IsAny<CancellationToken>()))
            .Callback<Payment, CancellationToken>((p, _) => booked = p);

        // Act
        var result = await _sut.ConfirmAsync(
            rawToken,
            new ConfirmRequest { PaymentMethod = (int)PaymentMethod.Cash },
            CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        booked.Should().NotBeNull();
        booked!.Status.Should().Be(PaymentStatus.Pending);
        booked.PaidAt.Should().BeNull();
        enrollment.Status.Should().Be(EnrollmentStatus.PendingPayment,
            "de inschrijving mag pas Confirmed worden zodra de club de cash-betaling bevestigt");

        _paymentRepo.Verify(r => r.AddAsync(
                It.Is<Payment>(p => p.Status == PaymentStatus.Pending),
                It.IsAny<CancellationToken>()),
            Times.Once);

        // Cash finaliseert de reeks niet meer meteen — dat gebeurt pas na admin-bevestiging.
        _tokenRepo.Verify(r => r.GetBySeriesAsNoTrackingAsync(
                It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    // ── Admin: cash-betaling als betaald markeren ─────────────────────────────

    [Test]
    public async Task MarkEnrollmentCashPaid_sets_payment_paid_and_enrollment_confirmed()
    {
        Guid orgId = Guid.NewGuid();
        Guid enrollmentId = Guid.NewGuid();
        Payment pending = new()
        {
            OrganizationId = orgId,
            EnrollmentId = enrollmentId,
            Method = PaymentMethod.Cash,
            Status = PaymentStatus.Pending,
            Amount = 120m,
        };
        Enrollment enrollment = new()
        {
            Id = enrollmentId,
            OrganizationId = orgId,
            LessonSerieId = Guid.NewGuid(),
            StudentName = "Sofie",
            ContactEmail = "sofie@example.com",
            Status = EnrollmentStatus.PendingPayment,
        };
        _paymentRepo.Setup(r => r.GetLatestPendingByEnrollmentIdAsync(enrollmentId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(pending);
        _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(enrollmentId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);
        // finalize no-op: geen tokens
        _tokenRepo.Setup(r => r.GetBySeriesAsNoTrackingAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<AssignmentConfirmationToken>());

        // Act
        Result result = await _sut.MarkEnrollmentCashPaidAsync(enrollmentId, orgId, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        pending.Status.Should().Be(PaymentStatus.Paid);
        pending.PaidAt.Should().NotBeNull();
        enrollment.Status.Should().Be(EnrollmentStatus.Confirmed);
        _emailService.Verify(e => e.SendEnrollmentConfirmationAsync(
            It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(),
            It.IsAny<IReadOnlyList<string>?>(), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task MarkEnrollmentCashPaid_returns_NotFound_when_no_open_or_failed_payment()
    {
        Guid orgId = Guid.NewGuid();
        Guid enrollmentId = Guid.NewGuid();
        Enrollment enrollment = new()
        {
            Id = enrollmentId,
            OrganizationId = orgId,
            LessonSerieId = Guid.NewGuid(),
            StudentName = "Sofie",
            ContactEmail = "sofie@example.com",
            Status = EnrollmentStatus.PendingPayment,
        };
        _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(enrollmentId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);
        _paymentRepo.Setup(r => r.GetLatestPendingByEnrollmentIdAsync(enrollmentId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Payment?)null);
        _paymentRepo.Setup(r => r.GetLatestFailedByEnrollmentIdAsync(enrollmentId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Payment?)null);

        // Act
        Result result = await _sut.MarkEnrollmentCashPaidAsync(enrollmentId, orgId, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.NotFound);
        _paymentRepo.Verify(r => r.AddAsync(It.IsAny<Payment>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task MarkEnrollmentCashPaid_registers_manual_transfer_when_latest_payment_failed()
    {
        // Online betaling mislukte; later kwam het geld via overschrijving binnen.
        // Er is geen openstaande betaling meer, dus de admin-override registreert een
        // nieuwe handmatige overschrijving (Paid) terwijl de mislukte poging blijft.
        Guid orgId = Guid.NewGuid();
        Guid enrollmentId = Guid.NewGuid();
        Payment failed = new()
        {
            OrganizationId = orgId,
            EnrollmentId = enrollmentId,
            Method = PaymentMethod.Online,
            Status = PaymentStatus.Failed,
            Amount = 120m,
            // Niet-EUR: de handmatige betaling moet de valuta overnemen, niet terugvallen op EUR.
            Currency = "GBP",
        };
        Enrollment enrollment = new()
        {
            Id = enrollmentId,
            OrganizationId = orgId,
            LessonSerieId = Guid.NewGuid(),
            StudentName = "Sofie",
            ContactEmail = "sofie@example.com",
            Status = EnrollmentStatus.PendingPayment,
        };
        _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(enrollmentId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);
        _paymentRepo.Setup(r => r.GetLatestPendingByEnrollmentIdAsync(enrollmentId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Payment?)null);
        _paymentRepo.Setup(r => r.GetLatestFailedByEnrollmentIdAsync(enrollmentId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(failed);
        _tokenRepo.Setup(r => r.GetBySeriesAsNoTrackingAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<AssignmentConfirmationToken>());

        Payment? added = null;
        _paymentRepo.Setup(r => r.AddAsync(It.IsAny<Payment>(), It.IsAny<CancellationToken>()))
            .Callback<Payment, CancellationToken>((p, _) => added = p);

        // Act
        Result result = await _sut.MarkEnrollmentCashPaidAsync(enrollmentId, orgId, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        failed.Status.Should().Be(PaymentStatus.Failed, "de mislukte poging blijft als historiek staan");
        added.Should().NotBeNull();
        added!.Status.Should().Be(PaymentStatus.Paid);
        added.Method.Should().Be(PaymentMethod.Transfer);
        added.Amount.Should().Be(120m);
        added.Currency.Should().Be("GBP");
        added.EnrollmentId.Should().Be(enrollmentId);
        enrollment.Status.Should().Be(EnrollmentStatus.Confirmed);
    }

    [Test]
    public async Task MarkEnrollmentCashPaid_also_marks_a_pending_online_payment_paid()
    {
        // Admin-override: een niet-afgeronde online-betaling (Mollie) moet ook
        // handmatig als betaald gemarkeerd kunnen worden. Regressietest voor de bug
        // waarbij enkel Cash-betalingen gevonden werden ("Geen openstaande
        // overschrijving gevonden").
        Guid orgId = Guid.NewGuid();
        Guid enrollmentId = Guid.NewGuid();
        Payment pendingOnline = new()
        {
            OrganizationId = orgId,
            EnrollmentId = enrollmentId,
            Method = PaymentMethod.Online,
            Status = PaymentStatus.Pending,
            Amount = 120m,
        };
        Enrollment enrollment = new()
        {
            Id = enrollmentId,
            OrganizationId = orgId,
            LessonSerieId = Guid.NewGuid(),
            StudentName = "Sofie",
            ContactEmail = "sofie@example.com",
            Status = EnrollmentStatus.PendingPayment,
        };
        _paymentRepo.Setup(r => r.GetLatestPendingByEnrollmentIdAsync(enrollmentId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(pendingOnline);
        _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(enrollmentId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);
        _tokenRepo.Setup(r => r.GetBySeriesAsNoTrackingAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<AssignmentConfirmationToken>());

        // Act
        Result result = await _sut.MarkEnrollmentCashPaidAsync(enrollmentId, orgId, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        pendingOnline.Status.Should().Be(PaymentStatus.Paid);
        enrollment.Status.Should().Be(EnrollmentStatus.Confirmed);
    }

    [Test]
    public async Task MarkEnrollmentCashPaid_group_confirms_only_that_member()
    {
        // Per-lid: enkel het gemarkeerde lid + diens eigen betaling; de rest van de
        // groep blijft In afwachting.
        Guid orgId = Guid.NewGuid();
        Guid serieId = Guid.NewGuid();
        (EnrollmentGroup group, Enrollment leader, List<Enrollment> members) = BuildPendingGroup(orgId, serieId);
        Enrollment member = members.First(m => m.Id != leader.Id);
        Payment memberPayment = new()
        {
            OrganizationId = orgId,
            EnrollmentId = member.Id,
            Method = PaymentMethod.Cash,
            Status = PaymentStatus.Pending,
            Amount = 40m,
        };

        _paymentRepo.Setup(r => r.GetLatestPendingByEnrollmentIdAsync(member.Id, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(memberPayment);
        _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(member.Id, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(member);
        _tokenRepo.Setup(r => r.GetBySeriesAsNoTrackingAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<AssignmentConfirmationToken>());

        // Act
        Result result = await _sut.MarkEnrollmentCashPaidAsync(member.Id, orgId, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        memberPayment.Status.Should().Be(PaymentStatus.Paid);
        member.Status.Should().Be(EnrollmentStatus.Confirmed);
        members.Where(m => m.Id != member.Id).Should().OnlyContain(
            m => m.Status == EnrollmentStatus.PendingPayment,
            "enkel het gemarkeerde lid wordt bevestigd bij per-lid markeren");
    }

    [Test]
    public async Task MarkGroupCashPaid_pays_all_members_and_confirms_whole_group()
    {
        // Hele groep: alle openstaande betalingen van de leden op betaald + iedereen
        // bevestigd, met één enkele call.
        Guid orgId = Guid.NewGuid();
        Guid serieId = Guid.NewGuid();
        (EnrollmentGroup group, Enrollment leader, List<Enrollment> members) = BuildPendingGroup(orgId, serieId);

        var payments = members.ToDictionary(
            m => m.Id,
            m => new Payment
            {
                OrganizationId = orgId,
                EnrollmentId = m.Id,
                Method = PaymentMethod.Cash,
                Status = PaymentStatus.Pending,
                Amount = 40m,
            });
        foreach (Enrollment m in members)
        {
            _paymentRepo.Setup(r => r.GetLatestPendingByEnrollmentIdAsync(m.Id, orgId, It.IsAny<CancellationToken>()))
                .ReturnsAsync(payments[m.Id]);
        }
        _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(leader.Id, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(leader);
        _tokenRepo.Setup(r => r.GetBySeriesAsNoTrackingAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<AssignmentConfirmationToken>());

        // Act
        Result result = await _sut.MarkGroupCashPaidAsync(leader.Id, orgId, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        payments.Values.Should().OnlyContain(p => p.Status == PaymentStatus.Paid);
        members.Should().OnlyContain(m => m.Status == EnrollmentStatus.Confirmed);
    }

    // ── Markeer als betaald vóór de leerling bevestigde ──────────────────────

    [Test]
    public async Task MarkEnrollmentCashPaid_without_payment_confirms_awaiting_assignment_on_behalf_of_student()
    {
        // Leerling kreeg een lesmoment aangeboden maar klikte (nog) niet op de link:
        // er is geen betaling. Markeren als betaald = bevestigen namens de leerling.
        Guid orgId = Guid.NewGuid();
        Guid serieId = Guid.NewGuid();
        Enrollment enrollment = PlanningServiceTests.BuildEnrollment("Sofie", orgId, serieId);
        enrollment.Status = EnrollmentStatus.Pending;
        ScheduleAssignment awaiting = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = orgId,
            LessonSerieId = serieId,
            EnrollmentId = enrollment.Id,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };
        ArrangeNoPayments(enrollment.Id, orgId);
        _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(enrollment.Id, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);
        _assignmentRepo.Setup(r => r.GetBySeriesAsync(serieId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync([awaiting]);
        _confirmationOrchestration
            .Setup(c => c.AdminConfirmAssignmentAsync(serieId, awaiting.Id, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<bool>.Ok(true));

        // Act
        Result result = await _sut.MarkEnrollmentCashPaidAsync(enrollment.Id, orgId, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        _confirmationOrchestration.Verify(c => c.AdminConfirmAssignmentAsync(
            serieId, awaiting.Id, orgId, It.IsAny<CancellationToken>()), Times.Once);
        _emailService.Verify(e => e.SendEnrollmentConfirmationAsync(
            enrollment.ContactEmail, It.IsAny<string>(), It.IsAny<string>(),
            It.IsAny<IReadOnlyList<string>?>(), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task MarkEnrollmentCashPaid_without_payment_ignores_assignment_that_is_not_awaiting_confirmation()
    {
        // Een concepttoewijzing (planning nog niet verstuurd) telt niet: dan valt er
        // niets namens de leerling te bevestigen.
        Guid orgId = Guid.NewGuid();
        Guid serieId = Guid.NewGuid();
        Enrollment enrollment = PlanningServiceTests.BuildEnrollment("Sofie", orgId, serieId);
        enrollment.Status = EnrollmentStatus.Pending;
        ScheduleAssignment proposed = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = orgId,
            LessonSerieId = serieId,
            EnrollmentId = enrollment.Id,
            Status = ScheduleAssignmentStatus.Proposed,
        };
        ArrangeNoPayments(enrollment.Id, orgId);
        _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(enrollment.Id, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);
        _assignmentRepo.Setup(r => r.GetBySeriesAsync(serieId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync([proposed]);

        // Act
        Result result = await _sut.MarkEnrollmentCashPaidAsync(enrollment.Id, orgId, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.NotFound);
        _confirmationOrchestration.Verify(c => c.AdminConfirmAssignmentAsync(
            It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task MarkEnrollmentCashPaid_without_payment_does_not_confirm_group_via_plain_member()
    {
        // Een gewoon groepslid draagt de betaling niet: via dat lid mag de hele groep
        // niet ongemerkt bevestigd worden.
        Guid orgId = Guid.NewGuid();
        Guid serieId = Guid.NewGuid();
        (EnrollmentGroup group, Enrollment leader, List<Enrollment> members) = BuildPendingGroup(orgId, serieId);
        Enrollment member = members.First(m => m.Id != leader.Id);
        ScheduleAssignment awaiting = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = orgId,
            LessonSerieId = serieId,
            EnrollmentGroupId = group.Id,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };
        ArrangeNoPayments(member.Id, orgId);
        _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(member.Id, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(member);
        _assignmentRepo.Setup(r => r.GetBySeriesAsync(serieId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync([awaiting]);

        // Act
        Result result = await _sut.MarkEnrollmentCashPaidAsync(member.Id, orgId, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeFalse();
        _confirmationOrchestration.Verify(c => c.AdminConfirmAssignmentAsync(
            It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Test]
    public async Task MarkGroupCashPaid_without_payments_confirms_awaiting_group_assignment()
    {
        Guid orgId = Guid.NewGuid();
        Guid serieId = Guid.NewGuid();
        (EnrollmentGroup group, Enrollment leader, List<Enrollment> members) = BuildPendingGroup(orgId, serieId);
        foreach (Enrollment m in members)
        {
            m.Status = EnrollmentStatus.Pending;
            ArrangeNoPayments(m.Id, orgId);
        }
        ScheduleAssignment awaiting = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = orgId,
            LessonSerieId = serieId,
            EnrollmentGroupId = group.Id,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };
        _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(leader.Id, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(leader);
        _assignmentRepo.Setup(r => r.GetBySeriesAsync(serieId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync([awaiting]);
        _confirmationOrchestration
            .Setup(c => c.AdminConfirmAssignmentAsync(serieId, awaiting.Id, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<bool>.Ok(true));

        // Act
        Result result = await _sut.MarkGroupCashPaidAsync(leader.Id, orgId, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeTrue();
        _confirmationOrchestration.Verify(c => c.AdminConfirmAssignmentAsync(
            serieId, awaiting.Id, orgId, It.IsAny<CancellationToken>()), Times.Once);
        _emailService.Verify(e => e.SendEnrollmentConfirmationAsync(
            leader.ContactEmail, It.IsAny<string>(), It.IsAny<string>(),
            It.Is<IReadOnlyList<string>?>(names => names != null && names.Count == 3),
            It.IsAny<CancellationToken>()), Times.Once);
    }

    [Test]
    public async Task MarkEnrollmentCashPaid_without_payment_passes_admin_confirm_failure_through()
    {
        Guid orgId = Guid.NewGuid();
        Guid serieId = Guid.NewGuid();
        Enrollment enrollment = PlanningServiceTests.BuildEnrollment("Sofie", orgId, serieId);
        enrollment.Status = EnrollmentStatus.Pending;
        ScheduleAssignment awaiting = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = orgId,
            LessonSerieId = serieId,
            EnrollmentId = enrollment.Id,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };
        ArrangeNoPayments(enrollment.Id, orgId);
        _enrollmentRepo.Setup(r => r.GetByIdWithGroupAsync(enrollment.Id, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(enrollment);
        _assignmentRepo.Setup(r => r.GetBySeriesAsync(serieId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync([awaiting]);
        _confirmationOrchestration
            .Setup(c => c.AdminConfirmAssignmentAsync(serieId, awaiting.Id, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<bool>.Fail(new Error(ErrorCodes.Validation, "Prijs ontbreekt.")));

        // Act
        Result result = await _sut.MarkEnrollmentCashPaidAsync(enrollment.Id, orgId, CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Message == "Prijs ontbreekt.");
        _emailService.Verify(e => e.SendEnrollmentConfirmationAsync(
            It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(),
            It.IsAny<IReadOnlyList<string>?>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    private void ArrangeNoPayments(Guid enrollmentId, Guid orgId)
    {
        _paymentRepo.Setup(r => r.GetLatestPendingByEnrollmentIdAsync(enrollmentId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Payment?)null);
        _paymentRepo.Setup(r => r.GetLatestFailedByEnrollmentIdAsync(enrollmentId, orgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Payment?)null);
    }

    /// <summary>Bouwt een groep van 3 (leider + 2 leden) op PendingPayment; leden delen de leider-groep.</summary>
    private static (EnrollmentGroup group, Enrollment leader, List<Enrollment> members) BuildPendingGroup(
        Guid orgId, Guid serieId)
    {
        Enrollment leader = PlanningServiceTests.BuildEnrollment("Alice", orgId, serieId);
        Enrollment m1 = PlanningServiceTests.BuildEnrollment("Bob", orgId, serieId);
        Enrollment m2 = PlanningServiceTests.BuildEnrollment("Cara", orgId, serieId);
        List<Enrollment> members = [leader, m1, m2];
        EnrollmentGroup group = new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = orgId,
            LessonSerieId = serieId,
            LeaderEnrollmentId = leader.Id,
            Members = members,
        };
        foreach (Enrollment m in members)
        {
            m.EnrollmentGroupId = group.Id;
            m.EnrollmentGroup = group;
            m.Status = EnrollmentStatus.PendingPayment;
        }
        return (group, leader, members);
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private static AssignmentConfirmationToken BuildToken(
        string hash, ScheduleAssignment assignment, Enrollment enrollment)
    {
        return new AssignmentConfirmationToken
        {
            Id = Guid.NewGuid(),
            OrganizationId = OrgId,
            ScheduleAssignmentId = assignment.Id,
            EnrollmentId = enrollment.Id,
            TokenHash = hash,
            Response = ConfirmationResponse.Pending,
            ExpiresAt = DateTime.UtcNow.AddHours(72),
            ScheduleAssignment = assignment,
            Enrollment = enrollment,
        };
    }

    private static string HashToken(string raw)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(raw.Trim()));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }

    private static AssignmentConfirmationToken StaleCopyOf(AssignmentConfirmationToken source)
    {
        return new AssignmentConfirmationToken
        {
            Id = source.Id,
            OrganizationId = source.OrganizationId,
            ScheduleAssignmentId = source.ScheduleAssignmentId,
            EnrollmentId = source.EnrollmentId,
            TokenHash = source.TokenHash,
            Response = ConfirmationResponse.Pending, // stale in-memory waarde
            ExpiresAt = source.ExpiresAt,
            ScheduleAssignment = source.ScheduleAssignment,
            Enrollment = source.Enrollment,
        };
    }

    private static AssignmentConfirmationToken FreshCopyOf(
        AssignmentConfirmationToken source, ConfirmationResponse freshResponse)
    {
        return new AssignmentConfirmationToken
        {
            Id = source.Id,
            OrganizationId = source.OrganizationId,
            ScheduleAssignmentId = source.ScheduleAssignmentId,
            EnrollmentId = source.EnrollmentId,
            TokenHash = source.TokenHash,
            Response = freshResponse,
            ExpiresAt = source.ExpiresAt,
            RespondedAt = DateTime.UtcNow,
            ScheduleAssignment = source.ScheduleAssignment,
            Enrollment = source.Enrollment,
        };
    }

    // ── Alternatief slot: maximum aantal personen (#472) ────────────────────────────

    private (string RawToken, Guid SlotAId, Guid SlotBId) ArrangeAlternativePick(
        int pickerMax, int slotACapacity, int slotAOccupants, int slotAOccupantMax,
        int slotBOccupants = 0, int slotBOccupantMax = 4)
    {
        const string rawToken = "alt-max-token";
        string hash = HashToken(rawToken);
        Guid slotAId = Guid.NewGuid();
        Guid slotBId = Guid.NewGuid();

        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.PlanningStatus = PlanningStatus.AwaitingConfirmation;
        series.AcceptManualPayment = true;
        series.WeeklyTemplate.First().MaxStudents = 10;
        series.WeeklyTemplate.Add(new WeeklyTemplateEntry
        {
            Id = slotAId, LessonSerieId = SeriesId, DayOfWeek = 3,
            StartTime = new TimeOnly(18, 0), EndTime = new TimeOnly(19, 0), MaxStudents = slotACapacity,
        });
        series.WeeklyTemplate.Add(new WeeklyTemplateEntry
        {
            Id = slotBId, LessonSerieId = SeriesId, DayOfWeek = 4,
            StartTime = new TimeOnly(18, 0), EndTime = new TimeOnly(19, 0), MaxStudents = 10,
        });

        Enrollment picker = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        picker.MaxGroupSize = pickerMax;
        ScheduleAssignment declined = new()
        {
            Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId, EnrollmentId = picker.Id, Enrollment = picker,
            Status = ScheduleAssignmentStatus.Declined,
        };

        List<ScheduleAssignment> existing = [declined];
        void AddOccupants(Guid slot, int count, int max)
        {
            for (int n = 0; n < count; n++)
            {
                Enrollment other = PlanningServiceTests.BuildEnrollment($"Occupant{n}", OrgId, SeriesId);
                other.MaxGroupSize = max;
                existing.Add(new ScheduleAssignment
                {
                    Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId,
                    WeeklyTemplateEntryId = slot, EnrollmentId = other.Id, Enrollment = other,
                    Status = ScheduleAssignmentStatus.Confirmed,
                });
            }
        }
        AddOccupants(slotAId, slotAOccupants, slotAOccupantMax);
        AddOccupants(slotBId, slotBOccupants, slotBOccupantMax);

        AssignmentConfirmationToken token = BuildToken(hash, declined, picker);
        token.Response = ConfirmationResponse.Declined;
        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>())).ReturnsAsync(token);
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(series);
        _assignmentRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(existing);
        return (rawToken, slotAId, slotBId);
    }

    [Test]
    public async Task GetAvailableSlotsAsync_HidesSlotWhereOccupantWouldExceedTheirMax_AndShowsCurrentCount()
    {
        // Slot A: 1 speler die maximum 1 koos. Slot B: 1 speler met maximum 4.
        var (raw, slotA, slotB) = ArrangeAlternativePick(
            pickerMax: 4, slotACapacity: 10, slotAOccupants: 1, slotAOccupantMax: 1,
            slotBOccupants: 1, slotBOccupantMax: 4);

        var result = await _sut.GetAvailableSlotsAsync(raw, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        result.Value!.Select(x => x.WeeklyTemplateEntryId).Should().NotContain(slotA);
        var b = result.Value!.Single(x => x.WeeklyTemplateEntryId == slotB);
        b.CurrentCount.Should().Be(1);
        b.RemainingCapacity.Should().Be(9);
    }

    [Test]
    public async Task GetAvailableSlotsAsync_PickerWithMax1_DoesNotSeeOccupiedSlots()
    {
        var (raw, slotA, slotB) = ArrangeAlternativePick(
            pickerMax: 1, slotACapacity: 10, slotAOccupants: 0, slotAOccupantMax: 4,
            slotBOccupants: 1, slotBOccupantMax: 4);

        var result = await _sut.GetAvailableSlotsAsync(raw, CancellationToken.None);

        var ids = result.Value!.Select(x => x.WeeklyTemplateEntryId).ToList();
        ids.Should().Contain(slotA, "een leeg slot past altijd");
        ids.Should().NotContain(slotB, "met maximum 1 mag je niet bij iemand erbij");
        result.Value!.Single(x => x.WeeklyTemplateEntryId == slotA).CurrentCount.Should().Be(0);
    }

    [Test]
    public async Task GetAvailableSlotsAsync_FourOrMore_HasNoPersonalLimitInLargeSlot()
    {
        // Groot slot (20) met al 4 spelers die "4 of meer" koos: een vijfde mag erbij.
        var (raw, slotA, _) = ArrangeAlternativePick(
            pickerMax: 4, slotACapacity: 20, slotAOccupants: 4, slotAOccupantMax: 4);

        var result = await _sut.GetAvailableSlotsAsync(raw, CancellationToken.None);

        result.Value!.Select(x => x.WeeklyTemplateEntryId).Should().Contain(slotA);
    }

    [Test]
    public async Task PickAlternativeAsync_SlotWhereOccupantWouldExceedMax_IsRefusedBeforeClaimingToken()
    {
        var (raw, slotA, _) = ArrangeAlternativePick(
            pickerMax: 4, slotACapacity: 10, slotAOccupants: 1, slotAOccupantMax: 1);

        var result = await _sut.PickAlternativeAsync(
            raw,
            new PickAlternativeRequest { WeeklyTemplateEntryId = slotA, PaymentMethod = (int)PaymentMethod.Cash },
            CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Validation);
        _tokenRepo.Verify(r => r.TryTransitionResponseAsync(
                It.IsAny<Guid>(), It.IsAny<ConfirmationResponse>(), It.IsAny<ConfirmationResponse>(),
                It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    // ── Online betalen met een totaal van €0 ────────────────────────────────────────

    [Test]
    public async Task ConfirmAsync_OnlineWithZeroTotal_IsRefused_AndLeavesTheLinkReusable()
    {
        const string rawToken = "zero-price-token";
        var hash = HashToken(rawToken);
        var series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.AcceptOnlinePayment = true;
        var enrollment = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        var statusBefore = enrollment.Status;
        ScheduleAssignment assignment = new()
        {
            Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId, EnrollmentId = enrollment.Id, Enrollment = enrollment,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };
        var token = BuildToken(hash, assignment, enrollment);
        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>())).ReturnsAsync(token);
        _tokenRepo.Setup(r => r.TryClaimResponseAsync(
                token.Id, ConfirmationResponse.Confirmed, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        _tokenRepo.Setup(r => r.GetBySeriesAsNoTrackingAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync([]);
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(series);
        ArrangePaymentServiceForPrice(0m);
        ConfirmRequest request = new() { PaymentMethod = (int)PaymentMethod.Online };

        var refused = await _sut.ConfirmAsync(rawToken, request, CancellationToken.None);

        refused.IsSuccess.Should().BeFalse();
        assignment.Status.Should().Be(ScheduleAssignmentStatus.AwaitingConfirmation);
        enrollment.Status.Should().Be(statusBefore);
        enrollment.ActiveSince.Should().BeNull();
        _tokenRepo.Verify(r => r.TryClaimResponseAsync(
                It.IsAny<Guid>(), It.IsAny<ConfirmationResponse>(),
                It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Never);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
        refused.Errors.Should().ContainSingle(e =>
            e.Code == ErrorCodes.Validation && e.Message.Contains("contact op met de club"));

        // De club koppelt alsnog de juiste prijs: dezelfde link werkt.
        ArrangePaymentServiceForPrice(MatrixTotal);

        var retried = await _sut.ConfirmAsync(rawToken, request, CancellationToken.None);

        retried.IsSuccess.Should().BeTrue();
        retried.Value!.CheckoutUrl.Should().NotBeNullOrEmpty();
    }

    [Test]
    public async Task PickAlternativeAsync_OnlineWithZeroTotal_IsRefused_AndLeavesTheLinkReusable()
    {
        var (raw, slotA, _) = ArrangeAlternativePick(
            pickerMax: 4, slotACapacity: 10, slotAOccupants: 0, slotAOccupantMax: 4);
        _tokenRepo.Setup(r => r.TryTransitionResponseAsync(
                It.IsAny<Guid>(), ConfirmationResponse.Declined, ConfirmationResponse.Confirmed,
                It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        _tokenRepo.Setup(r => r.GetBySeriesAsNoTrackingAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync([]);
        ArrangePaymentServiceForPrice(0m);
        PickAlternativeRequest request = new()
        {
            WeeklyTemplateEntryId = slotA, PaymentMethod = (int)PaymentMethod.Online,
        };

        var refused = await _sut.PickAlternativeAsync(raw, request, CancellationToken.None);

        refused.IsSuccess.Should().BeFalse();
        _tokenRepo.Verify(r => r.TryTransitionResponseAsync(
                It.IsAny<Guid>(), It.IsAny<ConfirmationResponse>(), It.IsAny<ConfirmationResponse>(),
                It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Never);
        _assignmentRepo.Verify(r => r.AddRangeAsync(
                It.IsAny<IEnumerable<ScheduleAssignment>>(), It.IsAny<CancellationToken>()),
            Times.Never);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
        refused.Errors.Should().ContainSingle(e =>
            e.Code == ErrorCodes.Validation && e.Message.Contains("contact op met de club"));

        ArrangePaymentServiceForPrice(MatrixTotal);

        var retried = await _sut.PickAlternativeAsync(raw, request, CancellationToken.None);

        retried.IsSuccess.Should().BeTrue();
        retried.Value!.CheckoutUrl.Should().NotBeNullOrEmpty();
    }

    [Test]
    public async Task ConfirmAsync_CashWithZeroTotal_StillConfirms()
    {
        const string rawToken = "zero-cash-token";
        var hash = HashToken(rawToken);
        var series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.AcceptManualPayment = true;
        var enrollment = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        ScheduleAssignment assignment = new()
        {
            Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId, EnrollmentId = enrollment.Id, Enrollment = enrollment,
            Status = ScheduleAssignmentStatus.AwaitingConfirmation,
        };
        var token = BuildToken(hash, assignment, enrollment);
        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>())).ReturnsAsync(token);
        _tokenRepo.Setup(r => r.TryClaimResponseAsync(
                token.Id, ConfirmationResponse.Confirmed, It.IsAny<DateTime>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(series);
        SetupPrice(0m, groupSize: 1);

        var result = await _sut.ConfirmAsync(
            rawToken, new ConfirmRequest { PaymentMethod = (int)PaymentMethod.Cash }, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        assignment.Status.Should().Be(ScheduleAssignmentStatus.Confirmed);
    }

    /// <summary>Prijs én betaalservice samen, zoals in productie: de betaalservice weigert een bedrag van 0.</summary>
    private void ArrangePaymentServiceForPrice(decimal total)
    {
        SetupPrice(total, groupSize: 1);
        _paymentService.Setup(p => p.CreatePaymentForEnrollmentAsync(
                It.IsAny<Guid>(), OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(total > 0m
                ? Result<CreatePaymentResultDto>.Ok(
                    new CreatePaymentResultDto(Guid.NewGuid(), "https://mollie.test/checkout"))
                : Result<CreatePaymentResultDto>.Fail(new Error(
                    ErrorCodes.Validation, "Deze lesreeks heeft geen prijs ingesteld; online betaling is niet mogelijk.")));
    }

    // ── Alternatief slot: leeftijdsgrenzen van het slot (#418) ──────────────────────

    /// <summary>Geboortedatum voor iemand die op de startdatum van de testreeks (1 mei 2026) <paramref name="age"/> jaar is.</summary>
    private static DateOnly BornAtAge(int age) => new(2026 - age, 1, 1);

    /// <summary>
    /// Een geweigerde toewijzing op <see cref="SlotId"/>, met twee alternatieven: slot A (donderdag) met de gegeven
    /// leeftijdsgrenzen en slot B (vrijdag) zonder grenzen. De keuzer is solo of de leider van een groep.
    /// </summary>
    private (string RawToken, Guid SlotAId, Guid SlotBId) ArrangeAgePick(
        int? pickerAge, int? slotAMinAge, int? slotAMaxAge, params int?[] otherGroupMemberAges)
    {
        const string rawToken = "alt-age-token";
        string hash = HashToken(rawToken);
        Guid slotAId = Guid.NewGuid();
        Guid slotBId = Guid.NewGuid();

        LessonSerie series = PlanningServiceTests.BuildSeries(withSlots: true, SeriesId, OrgId, SlotId);
        series.PlanningStatus = PlanningStatus.AwaitingConfirmation;
        series.AcceptManualPayment = true;
        series.WeeklyTemplate.First().MaxStudents = 10;
        series.WeeklyTemplate.Add(new WeeklyTemplateEntry
        {
            Id = slotAId, LessonSerieId = SeriesId, DayOfWeek = 3, StartTime = new TimeOnly(18, 0), EndTime = new TimeOnly(19, 0),
            MaxStudents = 10, MinAge = slotAMinAge, MaxAge = slotAMaxAge,
        });
        series.WeeklyTemplate.Add(new WeeklyTemplateEntry
        {
            Id = slotBId, LessonSerieId = SeriesId, DayOfWeek = 4, StartTime = new TimeOnly(18, 0), EndTime = new TimeOnly(19, 0), MaxStudents = 10,
        });

        Enrollment picker = PlanningServiceTests.BuildEnrollment("Alice", OrgId, SeriesId);
        picker.DateOfBirth = pickerAge is int a ? BornAtAge(a) : null;

        ScheduleAssignment declined = new()
        {
            Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId,
            WeeklyTemplateEntryId = SlotId, Status = ScheduleAssignmentStatus.Declined,
        };
        if (otherGroupMemberAges.Length == 0)
        {
            declined.EnrollmentId = picker.Id;
            declined.Enrollment = picker;
        }
        else
        {
            List<Enrollment> members = [picker];
            for (int i = 0; i < otherGroupMemberAges.Length; i++)
            {
                Enrollment member = PlanningServiceTests.BuildEnrollment($"Lid{i + 1}", OrgId, SeriesId);
                member.DateOfBirth = otherGroupMemberAges[i] is int memberAge ? BornAtAge(memberAge) : null;
                members.Add(member);
            }
            EnrollmentGroup group = new()
            {
                Id = Guid.NewGuid(), OrganizationId = OrgId, LessonSerieId = SeriesId, LeaderEnrollmentId = picker.Id, Members = members,
            };
            declined.EnrollmentGroupId = group.Id;
            declined.EnrollmentGroup = group;
        }

        AssignmentConfirmationToken token = BuildToken(hash, declined, picker);
        token.Response = ConfirmationResponse.Declined;
        _tokenRepo.Setup(r => r.GetByTokenHashAsync(hash, It.IsAny<CancellationToken>())).ReturnsAsync(token);
        _seriesRepo.Setup(r => r.GetByIdAsync(SeriesId, OrgId, It.IsAny<CancellationToken>())).ReturnsAsync(series);
        _assignmentRepo.Setup(r => r.GetBySeriesAsync(SeriesId, OrgId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new List<ScheduleAssignment> { declined });
        return (rawToken, slotAId, slotBId);
    }

    [Test]
    public async Task GetAvailableSlotsAsync_HidesSlotOutsideThePickersAge()
    {
        // Een volwassene van 35: het jeugdslot (3–6 jaar) wordt niet aangeboden, het open slot wel.
        (string raw, Guid slotA, Guid slotB) = ArrangeAgePick(pickerAge: 35, slotAMinAge: 3, slotAMaxAge: 6);

        var result = await _sut.GetAvailableSlotsAsync(raw, CancellationToken.None);

        result.IsSuccess.Should().BeTrue();
        List<Guid> ids = result.Value!.Select(x => x.WeeklyTemplateEntryId).ToList();
        ids.Should().NotContain(slotA);
        ids.Should().Contain(slotB);
    }

    [Test]
    public async Task GetAvailableSlotsAsync_ShowsSlotThatFitsThePickersAge_BoundsAreInclusive()
    {
        (string raw, Guid slotA, _) = ArrangeAgePick(pickerAge: 6, slotAMinAge: 3, slotAMaxAge: 6);

        var result = await _sut.GetAvailableSlotsAsync(raw, CancellationToken.None);

        result.Value!.Select(x => x.WeeklyTemplateEntryId).Should().Contain(slotA, "de grenzen zijn inclusief");
    }

    [Test]
    public async Task GetAvailableSlotsAsync_UnknownDateOfBirth_NeverHidesASlot()
    {
        (string raw, Guid slotA, Guid slotB) = ArrangeAgePick(pickerAge: null, slotAMinAge: 3, slotAMaxAge: 6);

        var result = await _sut.GetAvailableSlotsAsync(raw, CancellationToken.None);

        result.Value!.Select(x => x.WeeklyTemplateEntryId).Should().Contain([slotA, slotB]);
    }

    [Test]
    public async Task GetAvailableSlotsAsync_Group_HidesSlotWhenOneMemberDoesNotFit()
    {
        // Ouder (38) en kind (5): het jeugdslot past enkel voor het kind, dus voor de groep niet.
        (string raw, Guid slotA, Guid slotB) = ArrangeAgePick(pickerAge: 38, slotAMinAge: 3, slotAMaxAge: 6, otherGroupMemberAges: 5);

        var result = await _sut.GetAvailableSlotsAsync(raw, CancellationToken.None);

        List<Guid> ids = result.Value!.Select(x => x.WeeklyTemplateEntryId).ToList();
        ids.Should().NotContain(slotA);
        ids.Should().Contain(slotB);
    }

    [Test]
    public async Task PickAlternativeAsync_SlotOutsideTheAge_IsRefusedWithAClearMessage_BeforeClaimingToken()
    {
        (string raw, Guid slotA, _) = ArrangeAgePick(pickerAge: 35, slotAMinAge: 3, slotAMaxAge: 6);

        var result = await _sut.PickAlternativeAsync(
            raw,
            new PickAlternativeRequest { WeeklyTemplateEntryId = slotA, PaymentMethod = (int)PaymentMethod.Cash },
            CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Code == ErrorCodes.Validation
            && e.Message.Contains("Alice (35 jaar) past niet bij dit tijdslot")
            && e.Message.Contains("3 tot 6 jaar"));
        _tokenRepo.Verify(r => r.TryTransitionResponseAsync(
                It.IsAny<Guid>(), It.IsAny<ConfirmationResponse>(), It.IsAny<ConfirmationResponse>(),
                It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    [Test]
    public async Task PickAlternativeAsync_Group_NamesTheMemberWhoDoesNotFit()
    {
        // Het kind (5) past op 16+ niet: de hele groep wordt geweigerd, met de naam van het kind.
        (string raw, Guid slotA, _) = ArrangeAgePick(pickerAge: 38, slotAMinAge: 16, slotAMaxAge: null, otherGroupMemberAges: 5);

        var result = await _sut.PickAlternativeAsync(
            raw,
            new PickAlternativeRequest { WeeklyTemplateEntryId = slotA, PaymentMethod = (int)PaymentMethod.Cash },
            CancellationToken.None);

        result.IsSuccess.Should().BeFalse();
        result.Errors.Should().Contain(e => e.Message.Contains("Lid1 (5 jaar)") && e.Message.Contains("vanaf 16 jaar"));
    }
}

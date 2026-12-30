using CoachOS.Application.Abstractions;
using System.Security.Cryptography;
using System.Text;
using CoachOS.Application.Pricing;
using CoachOS.Application.StudentConfirmation.DTOs;
using CoachOS.Domain.Common;
using CoachOS.Application.Planning;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Interfaces;
using CoachOS.Domain.Models;
using Microsoft.Extensions.Logging;

namespace CoachOS.Application.StudentConfirmation;

public class StudentConfirmationService(
    IAssignmentConfirmationTokenRepository tokenRepo,
    IScheduleAssignmentRepository assignmentRepo,
    ILessonSerieRepository seriesRepo,
    IPaymentRepository paymentRepo,
    Payments.IPaymentService paymentService,
    IPricingService pricingService,
    IEnrollmentRepository enrollmentRepo,
    IUnitOfWork unitOfWork,
    IEmailService emailService,
    IEmailOrganizationContext mailOrganization,
    Planning.IConfirmationOrchestrationService confirmationOrchestration,
    ILogger<StudentConfirmationService> logger,
    TimeProvider timeProvider) : IStudentConfirmationService
{
    public async Task<Result<AssignmentDetailsDto>> GetByTokenAsync(
        string rawToken, CancellationToken ct = default)
    {
        var (token, error) = await LoadTokenAsync(rawToken, ct);
        if (error is not null) return Result<AssignmentDetailsDto>.Fail(error);

        return await BuildDetailsAsync(token!, ct);
    }

    public async Task<Result<ConfirmResultDto>> ConfirmAsync(
        string rawToken, ConfirmRequest request, CancellationToken ct = default)
    {
        var (token, error) = await LoadTokenAsync(rawToken, ct);
        if (error is not null) return Result<ConfirmResultDto>.Fail(error);

        if (token!.Response != ConfirmationResponse.Pending)
            return Result<ConfirmResultDto>.Fail(
                new Error(ErrorCodes.Validation, "Deze bevestiging is al verwerkt."));

        var method = (PaymentMethod)request.PaymentMethod;
        var assignment = token.ScheduleAssignment;

        var series = await seriesRepo.GetByIdAsync(assignment.LessonSerieId, token.OrganizationId, ct);
        if (series is null)
            return Result<ConfirmResultDto>.Fail(new Error(ErrorCodes.NotFound, "Lessenreeks niet gevonden."));

        Error? methodError = ValidatePaymentMethodAllowed(method, series);
        if (methodError is not null)
            return Result<ConfirmResultDto>.Fail(methodError);

        // Prijs vóór de token-claim berekenen: faalt de berekening, dan blijft de
        // bevestiging herbruikbaar i.p.v. geclaimd achter te blijven zonder betaling.
        // Cash: per lid een eigen bedrag zodat de club leden apart kan afvinken.
        IReadOnlyDictionary<Guid, decimal>? cashPerMember = null;
        decimal cashTotal = 0m;
        if (method == PaymentMethod.Cash)
        {
            Result<IReadOnlyDictionary<Guid, decimal>> priceResult =
                await pricingService.CalculatePerParticipantAsync(
                    assignment.LessonSerieId, ResolveParticipants(assignment, token.Enrollment), ct);
            if (!priceResult.IsSuccess)
                return Result<ConfirmResultDto>.Fail(priceResult.Errors);

            cashPerMember = priceResult.Value!;
            cashTotal = cashPerMember.Values.Sum();
        }
        else
        {
            var payable = await EnsureOnlinePayableAsync(assignment, token.Enrollment, ct);
            if (!payable.IsSuccess)
                return Result<ConfirmResultDto>.Fail(payable.Errors);
        }

        // Atomisch de token claimen: voorkomt dubbele bevestiging als de student
        // twee keer op "Bevestigen" tikt (dubbele Payment row anders gemaakt).
        var claimed = await tokenRepo.TryClaimResponseAsync(
            token.Id, ConfirmationResponse.Confirmed, timeProvider.GetUtcNow().UtcDateTime, ct);
        if (!claimed)
            return Result<ConfirmResultDto>.Fail(
                new Error(ErrorCodes.Validation, "Deze bevestiging is al verwerkt."));

        assignment.Status = ScheduleAssignmentStatus.Confirmed;

        if (method == PaymentMethod.Cash)
        {
            // Camp-stijl: registreer een openstaande cash-betaling per lid; de club
            // bevestigt (en vinkt) later per lid of in één keer voor de hele groep.
            await AddPerMemberCashPaymentsAsync(
                cashPerMember!, token.OrganizationId, series.Name, ct);

            ConfirmEnrollmentStatuses(assignment, EnrollmentStatus.PendingPayment, timeProvider.GetUtcNow().UtcDateTime);
            await unitOfWork.SaveChangesAsync(ct);

            try
            {
                await emailService.SendEnrollmentPendingCashAsync(
                    token.Enrollment.ContactEmail,
                    token.Enrollment.StudentName,
                    series.Name,
                    cashTotal,
                    ct: ct);
            }
            catch (Exception ex)
            {
                logger.LogError(ex,
                    "Overschrijving-instructiemail mislukt voor enrollment {EnrollmentId}.",
                    token.EnrollmentId);
            }

            // Géén TryFinalizeSeriesAsync: de reeks is pas rond zodra de betaling bevestigd is.
            return Result<ConfirmResultDto>.Ok(new ConfirmResultDto { IsConfirmed = true });
        }

        // Online: enrollment(s) op PendingPayment zetten en Mollie payment maken.
        // De webhook (of de status-poll vanuit de thank-you-page) flipt enrollment
        // naar Confirmed bij geslaagde betaling.
        ConfirmEnrollmentStatuses(assignment, EnrollmentStatus.PendingPayment, timeProvider.GetUtcNow().UtcDateTime);
        await unitOfWork.SaveChangesAsync(ct);

        var paymentResult = await paymentService.CreatePaymentForEnrollmentAsync(
            token.EnrollmentId, token.OrganizationId, ct);
        if (!paymentResult.IsSuccess)
        {
            // Mollie call faalde — bevestiging blijft staan (planning is vast)
            // maar de student kan vooralsnog niet betalen. Admin kan via de
            // payments-overview (PR #6) handmatig een betaal-link forceren.
            logger.LogError(
                "Mollie payment creation faalde voor enrollment {EnrollmentId} bij online confirm: {Errors}",
                token.EnrollmentId,
                string.Join(", ", paymentResult.Errors.Select(e => e.Message)));
            return Result<ConfirmResultDto>.Fail(paymentResult.Errors);
        }

        await TryFinalizeSeriesAsync(assignment.LessonSerieId, token.OrganizationId, ct);
        return Result<ConfirmResultDto>.Ok(new ConfirmResultDto
        {
            IsConfirmed = true,
            CheckoutUrl = paymentResult.Value!.CheckoutUrl,
        });
    }

    public async Task<Result<List<AvailableSlotDto>>> DeclineAsync(
        string rawToken, CancellationToken ct = default)
    {
        var (token, error) = await LoadTokenAsync(rawToken, ct);
        if (error is not null) return Result<List<AvailableSlotDto>>.Fail(error);

        if (token!.Response != ConfirmationResponse.Pending)
            return Result<List<AvailableSlotDto>>.Fail(
                new Error(ErrorCodes.Validation, "Deze bevestiging is al verwerkt."));

        // Atomisch declinen — idem redenering als Confirm.
        var claimed = await tokenRepo.TryClaimResponseAsync(
            token.Id, ConfirmationResponse.Declined, timeProvider.GetUtcNow().UtcDateTime, ct);
        if (!claimed)
            return Result<List<AvailableSlotDto>>.Fail(
                new Error(ErrorCodes.Validation, "Deze bevestiging is al verwerkt."));

        var assignment = token.ScheduleAssignment;
        assignment.Status = ScheduleAssignmentStatus.Declined;
        await unitOfWork.SaveChangesAsync(ct);

        var slots = await GetAvailableSlotsForAssignmentAsync(token, ct);
        return Result<List<AvailableSlotDto>>.Ok(slots);
    }

    public async Task<Result<List<AvailableSlotDto>>> GetAvailableSlotsAsync(
        string rawToken, CancellationToken ct = default)
    {
        var (token, error) = await LoadTokenAsync(rawToken, ct);
        if (error is not null) return Result<List<AvailableSlotDto>>.Fail(error);

        var slots = await GetAvailableSlotsForAssignmentAsync(token!, ct);
        return Result<List<AvailableSlotDto>>.Ok(slots);
    }

    public async Task<Result<ConfirmResultDto>> PickAlternativeAsync(
        string rawToken, PickAlternativeRequest request, CancellationToken ct = default)
    {
        var (token, error) = await LoadTokenAsync(rawToken, ct);
        if (error is not null) return Result<ConfirmResultDto>.Fail(error);

        if (token!.Response != ConfirmationResponse.Declined)
            return Result<ConfirmResultDto>.Fail(
                new Error(ErrorCodes.Validation, "Kies eerst 'Afwijzen' voordat je een ander tijdslot kiest."));

        var method = (PaymentMethod)request.PaymentMethod;
        var oldAssignment = token.ScheduleAssignment;
        var series = await seriesRepo.GetByIdAsync(oldAssignment.LessonSerieId, token.OrganizationId, ct);
        if (series is null)
            return Result<ConfirmResultDto>.Fail(new Error(ErrorCodes.NotFound, "Lessenreeks niet gevonden."));

        Error? methodError = ValidatePaymentMethodAllowed(method, series);
        if (methodError is not null)
            return Result<ConfirmResultDto>.Fail(methodError);

        // Het net-geweigerde slot mag niet opnieuw gekozen worden: de oude (Declined)
        // toewijzing bezet de unieke tuple (reeks + slot + inschrijving/groep) nog in de
        // DB, dus een nieuwe insert op datzelfde slot slaat stuk op de unique index (23505).
        // We vangen dat hier als een propere validatiefout op i.p.v. een 500.
        if (request.WeeklyTemplateEntryId == oldAssignment.WeeklyTemplateEntryId)
            return Result<ConfirmResultDto>.Fail(new Error(
                ErrorCodes.Validation,
                "Je hebt dit tijdslot net geweigerd; kies een ander tijdslot."));

        var targetSlot = series.WeeklyTemplate.FirstOrDefault(s => s.Id == request.WeeklyTemplateEntryId);
        if (targetSlot is null)
            return Result<ConfirmResultDto>.Fail(new Error(ErrorCodes.NotFound, "Tijdslot niet gevonden."));

        var participants = ResolveParticipants(oldAssignment, token.Enrollment);
        var groupSize = oldAssignment.EnrollmentGroupId.HasValue && oldAssignment.EnrollmentGroup is not null
            ? oldAssignment.EnrollmentGroup.Members.Count
            : 1;

        // Leeftijdsgrenzen van het slot (#418): voor een groep moet het slot voor elk lid passen.
        Error? ageError = SlotAgeChecks.Check(targetSlot, AgePeople(participants), series.StartDate);
        if (ageError is not null)
            return Result<ConfirmResultDto>.Fail(ageError);

        // Capacity check + maximum aantal personen (#387) van de keuzer en van wie er al zit.
        var existing = await assignmentRepo.GetBySeriesAsync(oldAssignment.LessonSerieId, token.OrganizationId, ct);
        var occupancy = BuildSlotOccupancy(existing);
        var occupant = occupancy.GetValueOrDefault(targetSlot.Id, SlotOccupancy.Empty);
        if (occupant.Count + groupSize > targetSlot.MaxStudents)
            return Result<ConfirmResultDto>.Fail(
                new Error(ErrorCodes.Validation,
                    $"Tijdslot heeft geen plaats meer ({occupant.Count}/{targetSlot.MaxStudents})."));
        if (!FitsMaxGroupSize(occupant, groupSize, OwnMaxGroupSize(participants, groupSize)))
            return Result<ConfirmResultDto>.Fail(
                new Error(ErrorCodes.Validation,
                    "Dit tijdslot past niet bij het maximum aantal personen waarmee jij of iemand in het slot wil spelen."));

        // Idem als ConfirmAsync: prijs bepalen vóór de claim.
        IReadOnlyDictionary<Guid, decimal>? cashPerMember = null;
        decimal cashTotal = 0m;
        if (method == PaymentMethod.Cash)
        {
            Result<IReadOnlyDictionary<Guid, decimal>> priceResult =
                await pricingService.CalculatePerParticipantAsync(
                    oldAssignment.LessonSerieId, ResolveParticipants(oldAssignment, token.Enrollment), ct);
            if (!priceResult.IsSuccess)
                return Result<ConfirmResultDto>.Fail(priceResult.Errors);

            cashPerMember = priceResult.Value!;
            cashTotal = cashPerMember.Values.Sum();
        }
        else
        {
            var payable = await EnsureOnlinePayableAsync(oldAssignment, token.Enrollment, ct);
            if (!payable.IsSuccess)
                return Result<ConfirmResultDto>.Fail(payable.Errors);
        }

        // Atomisch de token-response flippen VOOR het aanmaken van assignment/payment.
        // Zonder deze claim kunnen twee parallelle "pick alternative" requests beide de
        // capacity check passeren en elk een nieuwe ScheduleAssignment + Payment aanmaken
        // → dubbele booking + dubbele betaling.
        var claimed = await tokenRepo.TryTransitionResponseAsync(
            token.Id,
            ConfirmationResponse.Declined,
            ConfirmationResponse.Confirmed,
            timeProvider.GetUtcNow().UtcDateTime,
            ct);
        if (!claimed)
            return Result<ConfirmResultDto>.Fail(
                new Error(ErrorCodes.Validation, "Deze bevestiging is al verwerkt."));

        // Create new assignment in Confirmed state directly (user is committing).
        ScheduleAssignment newAssignment = new()
        {
            OrganizationId = token.OrganizationId,
            LessonSerieId = oldAssignment.LessonSerieId,
            WeeklyTemplateEntryId = targetSlot.Id,
            EnrollmentId = oldAssignment.EnrollmentId,
            EnrollmentGroupId = oldAssignment.EnrollmentGroupId,
            Status = ScheduleAssignmentStatus.Confirmed,
            IsLocked = true,
            IsAutoMerged = false,
        };
        await assignmentRepo.AddRangeAsync([newAssignment], ct);

        if (method == PaymentMethod.Cash)
        {
            // Camp-stijl: registreer een openstaande cash-betaling per lid; de club
            // bevestigt (en vinkt) later per lid of in één keer voor de hele groep.
            await AddPerMemberCashPaymentsAsync(
                cashPerMember!, token.OrganizationId, series.Name, ct,
                descriptionSuffix: " (alternatief)");

            ConfirmEnrollmentStatuses(oldAssignment, EnrollmentStatus.PendingPayment, timeProvider.GetUtcNow().UtcDateTime);
            await unitOfWork.SaveChangesAsync(ct);

            try
            {
                await emailService.SendEnrollmentPendingCashAsync(
                    token.Enrollment.ContactEmail,
                    token.Enrollment.StudentName,
                    series.Name,
                    cashTotal,
                    ct: ct);
            }
            catch (Exception ex)
            {
                logger.LogError(ex,
                    "Overschrijving-instructiemail mislukt voor enrollment {EnrollmentId}.",
                    token.EnrollmentId);
            }

            // Géén TryFinalizeSeriesAsync: de reeks is pas rond zodra de betaling bevestigd is.
            return Result<ConfirmResultDto>.Ok(new ConfirmResultDto { IsConfirmed = true });
        }

        // Online: zelfde flow als ConfirmAsync — PendingPayment + Mollie checkout.
        ConfirmEnrollmentStatuses(oldAssignment, EnrollmentStatus.PendingPayment, timeProvider.GetUtcNow().UtcDateTime);
        await unitOfWork.SaveChangesAsync(ct);

        var paymentResult = await paymentService.CreatePaymentForEnrollmentAsync(
            token.EnrollmentId, token.OrganizationId, ct);
        if (!paymentResult.IsSuccess)
        {
            logger.LogError(
                "Mollie payment creation faalde voor enrollment {EnrollmentId} bij pick-alternative online: {Errors}",
                token.EnrollmentId,
                string.Join(", ", paymentResult.Errors.Select(e => e.Message)));
            return Result<ConfirmResultDto>.Fail(paymentResult.Errors);
        }

        await TryFinalizeSeriesAsync(oldAssignment.LessonSerieId, token.OrganizationId, ct);
        return Result<ConfirmResultDto>.Ok(new ConfirmResultDto
        {
            IsConfirmed = true,
            CheckoutUrl = paymentResult.Value!.CheckoutUrl,
        });
    }

    public async Task<Result<string>> GenerateCalendarAsync(
        string rawToken, CancellationToken ct = default)
    {
        (AssignmentConfirmationToken? token, Error? error) = await LoadTokenAsync(rawToken, ct);
        if (error is not null) return Result<string>.Fail(error);

        if (token!.Response != ConfirmationResponse.Confirmed)
            return Result<string>.Fail(
                new Error(ErrorCodes.Validation, "Alleen bevestigde toewijzingen kunnen als kalender gedownload worden."));

        ScheduleAssignment assignment = token.ScheduleAssignment;
        Domain.Entities.LessonSerie? series = await seriesRepo.GetByIdAsync(assignment.LessonSerieId, token.OrganizationId, ct);
        if (series is null)
            return Result<string>.Fail(new Error(ErrorCodes.NotFound, "Lessenreeks niet gevonden."));

        Domain.Entities.WeeklyTemplateEntry? slot = series.WeeklyTemplate.FirstOrDefault(s => s.Id == assignment.WeeklyTemplateEntryId);
        if (slot is null)
            return Result<string>.Fail(new Error(ErrorCodes.NotFound, "Tijdslot niet gevonden."));

        string clubName = series.TennisClub?.Name ?? "";
        string location = string.IsNullOrWhiteSpace(slot.CourtName)
            ? clubName
            : string.IsNullOrWhiteSpace(clubName)
                ? slot.CourtName
                : $"{slot.CourtName}, {clubName}";

        // Calculate next occurrence of this DayOfWeek in Europe/Brussels timezone.
        DateOnly today = timeProvider.GetBrusselsToday();

        // slot.DayOfWeek gebruikt de app-conventie (0=maandag ... 6=zondag, zie
        // LessonSerieService), niet System.DayOfWeek (0=zondag) — vandaar de conversie
        // hieronder in plaats van een rechtstreekse (DayOfWeek)-cast.
        int todayAppDayOfWeek = ((int)today.DayOfWeek + 6) % 7;
        int daysUntil = (slot.DayOfWeek - todayAppDayOfWeek + 7) % 7;
        if (daysUntil == 0) daysUntil = 7; // always next week if today is the same day
        DateOnly nextDate = today.AddDays(daysUntil);

        // Build UTC DateTimes from the local date + time in Brussels timezone.
        DateTime localStart = nextDate.ToDateTime(slot.StartTime);
        DateTime localEnd = nextDate.ToDateTime(slot.EndTime);
        DateTimeOffset startUtc = new DateTimeOffset(localStart, TimeProviderExtensions.BrusselsTimeZone.GetUtcOffset(localStart)).ToUniversalTime();
        DateTimeOffset endUtc = new DateTimeOffset(localEnd, TimeProviderExtensions.BrusselsTimeZone.GetUtcOffset(localEnd)).ToUniversalTime();

        string dtStart = startUtc.ToString("yyyyMMdd'T'HHmmss'Z'");
        string dtEnd = endUtc.ToString("yyyyMMdd'T'HHmmss'Z'");
        string dtStamp = timeProvider.GetUtcNow().ToString("yyyyMMdd'T'HHmmss'Z'");

        string ics = string.Join("\r\n",
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//CoachOS//Lesplanning//NL",
            "BEGIN:VEVENT",
            $"UID:{assignment.Id}@coachos.be",
            $"DTSTAMP:{dtStamp}",
            $"DTSTART:{dtStart}",
            $"DTEND:{dtEnd}",
            $"SUMMARY:{EscapeIcsText(series.Name)}",
            $"LOCATION:{EscapeIcsText(location)}",
            "DESCRIPTION:Les via CoachOS",
            "END:VEVENT",
            "END:VCALENDAR",
            "");

        return Result<string>.Ok(ics);
    }

    public async Task<Result> MarkEnrollmentCashPaidAsync(
        Guid enrollmentId, Guid organizationId, CancellationToken ct = default)
    {
        // Per lid (of solo): reken de eigen betaling af en bevestig enkel deze
        // inschrijving. Voor de hele groep tegelijk: MarkGroupCashPaidAsync.
        Enrollment? enrollment = await enrollmentRepo.GetByIdWithGroupAsync(enrollmentId, organizationId, ct);
        if (enrollment is null)
            return Result.Fail(new Error(ErrorCodes.NotFound, "Inschrijving niet gevonden."));

        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
        bool settled = await TrySettleMemberPaymentAsync(enrollmentId, organizationId, now, ct);
        if (!settled)
        {
            // Nog geen betaling: de leerling heeft het aangeboden lesmoment niet zelf
            // bevestigd. Wie de betaling draagt (solo of groepsleider), mag dan namens de
            // leerling bevestigd worden. Een gewoon groepslid niet: dat zou ongemerkt de
            // hele groep bevestigen.
            var ownsPayment = enrollment.EnrollmentGroupId is null
                || enrollment.EnrollmentGroup?.LeaderEnrollmentId == enrollment.Id;
            var adminConfirmed = ownsPayment
                ? await TryConfirmAwaitingAssignmentAsPaidAsync(enrollment, organizationId, ct)
                : null;
            return adminConfirmed ?? Result.Fail(new Error(
                ErrorCodes.NotFound, "Geen openstaande betaling gevonden voor deze inschrijving."));
        }

        if (enrollment.Status != EnrollmentStatus.Confirmed)
            enrollment.Status = EnrollmentStatus.Confirmed;

        // paymentRepo en enrollmentRepo delen dezelfde scoped DbContext → één save flusht beide.
        await unitOfWork.SaveChangesAsync(ct);

        // Cash-pad sloeg finalisatie bewust over bij bevestigen; nu (mogelijk) alles rond
        // is, de reeks alsnog finaliseren indien alle deelnemers gereageerd/betaald hebben.
        if (enrollment.LessonSerieId is { } serieId)
            await TryFinalizeSeriesAsync(serieId, organizationId, ct);

        await SendConfirmationEmailSafeAsync(enrollment, organizationId, [enrollment.StudentName], ct);
        return Result.Ok();
    }

    public async Task<Result> MarkGroupCashPaidAsync(
        Guid enrollmentId, Guid organizationId, CancellationToken ct = default)
    {
        // Markeer de hele groep (of solo) als betaald: alle openstaande betalingen van
        // de leden op betaald + iedereen bevestigen. Werkt zowel voor per-lid cash-
        // betalingen als voor één gedeelde (online/legacy) leider-betaling.
        Enrollment? enrollment = await enrollmentRepo.GetByIdWithGroupAsync(enrollmentId, organizationId, ct);
        if (enrollment is null)
            return Result.Fail(new Error(ErrorCodes.NotFound, "Inschrijving niet gevonden."));

        List<Enrollment> members =
            enrollment.EnrollmentGroupId.HasValue
            && enrollment.EnrollmentGroup is not null
            && enrollment.EnrollmentGroup.Members.Count > 0
                ? enrollment.EnrollmentGroup.Members.ToList()
                : [enrollment];

        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
        bool anyPaid = false;
        foreach (Enrollment m in members)
        {
            if (await TrySettleMemberPaymentAsync(m.Id, organizationId, now, ct))
                anyPaid = true;
        }

        if (!anyPaid)
        {
            // Nog geen betaling: de groep heeft het aangeboden lesmoment niet zelf
            // bevestigd. Bevestig namens de groep met één betaalde cash-betaling.
            var adminConfirmed = await TryConfirmAwaitingAssignmentAsPaidAsync(
                enrollment, organizationId, ct);
            return adminConfirmed ?? Result.Fail(new Error(
                ErrorCodes.NotFound, "Geen openstaande betaling gevonden voor deze groep."));
        }

        foreach (Enrollment m in members)
        {
            if (m.Status != EnrollmentStatus.Confirmed)
                m.Status = EnrollmentStatus.Confirmed;
        }

        await unitOfWork.SaveChangesAsync(ct);

        if (enrollment.LessonSerieId is { } serieId)
            await TryFinalizeSeriesAsync(serieId, organizationId, ct);

        await SendConfirmationEmailSafeAsync(
            enrollment, organizationId, members.Select(m => m.StudentName).ToList(), ct);
        return Result.Ok();
    }

    /// <summary>
    /// "Markeer als betaald" voor een inschrijving die nog geen betaling heeft omdat de
    /// leerling het aangeboden lesmoment nog niet bevestigde. Zoekt de toewijzing die op
    /// bevestiging wacht en bevestigt die namens de leerling, met een betaalde cash-
    /// betaling: exact wat "Bevestig namens leerling" op de planningspagina doet.
    /// Geeft <c>null</c> wanneer er geen wachtende toewijzing is (niets te bevestigen).
    /// </summary>
    private async Task<Result?> TryConfirmAwaitingAssignmentAsPaidAsync(
        Enrollment enrollment, Guid organizationId, CancellationToken ct)
    {
        if (enrollment.LessonSerieId is not { } serieId)
            return null;

        if (enrollment.Status == EnrollmentStatus.Cancelled)
            return Result.Fail(new Error(
                ErrorCodes.Validation, "Deze inschrijving is geannuleerd en kan niet als betaald gemarkeerd worden."));

        // Een groep heeft één toewijzing op groepsniveau; solo een op de inschrijving zelf.
        var participantId = enrollment.EnrollmentGroupId ?? enrollment.Id;
        var assignments = await assignmentRepo.GetBySeriesAsync(serieId, organizationId, ct);
        var awaiting = assignments.FirstOrDefault(a =>
            a.Status == ScheduleAssignmentStatus.AwaitingConfirmation
            && (a.EnrollmentGroupId ?? a.EnrollmentId) == participantId);
        if (awaiting is null)
            return null;

        var confirmed = await confirmationOrchestration.AdminConfirmAssignmentAsync(
            serieId, awaiting.Id, organizationId, ct);
        if (!confirmed.IsSuccess)
            return Result.Fail(confirmed.Errors);

        List<string> participantNames =
            enrollment.EnrollmentGroup is { Members.Count: > 0 } group
                ? group.Members
                    .Where(m => m.Status != EnrollmentStatus.Cancelled)
                    .Select(m => m.StudentName)
                    .ToList()
                : [enrollment.StudentName];
        await SendConfirmationEmailSafeAsync(enrollment, organizationId, participantNames, ct);
        return Result.Ok();
    }

    /// <summary>
    /// "Plek definitief"-mail, zelfde call als het online-betaalde pad in PaymentService.
    /// Faalt stil (gelogd): de bevestiging zelf is al opgeslagen.
    /// </summary>
    private async Task SendConfirmationEmailSafeAsync(
        Enrollment enrollment, Guid organizationId, IReadOnlyList<string> participantNames, CancellationToken ct)
    {
        try
        {
            Domain.Entities.LessonSerie? series = enrollment.LessonSerieId is { } sid
                ? await seriesRepo.GetByIdAsync(sid, organizationId, ct)
                : null;
            await emailService.SendEnrollmentConfirmationAsync(
                enrollment.ContactEmail,
                enrollment.StudentName,
                series?.Name ?? string.Empty,
                participantNames: participantNames,
                ct);
        }
        catch (Exception ex)
        {
            logger.LogError(ex,
                "Bevestigingsmail mislukt voor enrollment {EnrollmentId} na cash-bevestiging.",
                enrollment.Id);
        }
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private async Task<(AssignmentConfirmationToken? token, Error? error)> LoadTokenAsync(
        string rawToken, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(rawToken))
            return (null, new Error(ErrorCodes.NotFound, "Ongeldige link."));

        var hash = HashToken(rawToken);
        var token = await tokenRepo.GetByTokenHashAsync(hash, ct);
        if (token is null)
            return (null, new Error(ErrorCodes.NotFound, "Ongeldige of verlopen link."));

        if (token.ExpiresAt < timeProvider.GetUtcNow().UtcDateTime)
            return (null, new Error(ErrorCodes.Validation, "Deze link is verlopen."));

        // Publieke link zonder tenant: mails die deze flow inplant, horen bij de club van de link.
        mailOrganization.Use(token.OrganizationId);
        return (token, null);
    }

    private async Task<Result<AssignmentDetailsDto>> BuildDetailsAsync(
        AssignmentConfirmationToken token, CancellationToken ct)
    {
        var assignment = token.ScheduleAssignment;
        var series = await seriesRepo.GetByIdAsync(assignment.LessonSerieId, token.OrganizationId, ct);
        if (series is null)
            return Result<AssignmentDetailsDto>.Fail(
                new Error(ErrorCodes.NotFound, "Planning niet gevonden."));

        var slot = series.WeeklyTemplate.FirstOrDefault(s => s.Id == assignment.WeeklyTemplateEntryId);
        if (slot is null)
            return Result<AssignmentDetailsDto>.Fail(
                new Error(ErrorCodes.NotFound, "Planning niet gevonden."));

        var isGroup = assignment.EnrollmentGroupId.HasValue && assignment.EnrollmentGroup is not null;
        var memberNames = isGroup
            ? assignment.EnrollmentGroup!.Members.Select(m => m.StudentName).ToList()
            : new List<string>();

        Result<PriceBreakdown> priceResult = await pricingService.CalculateForGroupAsync(
            assignment.LessonSerieId, ResolveParticipants(assignment, token.Enrollment), ct);
        if (!priceResult.IsSuccess)
            return Result<AssignmentDetailsDto>.Fail(priceResult.Errors);

        PriceBreakdown breakdown = priceResult.Value!;

        return Result<AssignmentDetailsDto>.Ok(new AssignmentDetailsDto
        {
            AssignmentId = assignment.Id,
            SeriesName = series.Name,
            DayOfWeek = slot.DayOfWeek,
            StartTime = slot.StartTime.ToString("HH:mm"),
            EndTime = slot.EndTime.ToString("HH:mm"),
            CourtName = slot.CourtName,
            StudentName = token.Enrollment.StudentName,
            PricePerPerson = Math.Round(
                breakdown.Total / breakdown.GroupSize, 2, MidpointRounding.AwayFromZero),
            TotalPrice = breakdown.Total,
            IsGroup = isGroup,
            GroupMemberNames = memberNames,
            Status = token.Response.ToString(),
            ExpiresAt = token.ExpiresAt,
            AcceptOnlinePayment = series.AcceptOnlinePayment,
            AcceptManualPayment = series.AcceptManualPayment,
        });
    }

    /// <summary>
    /// Online betalen kan niet met een totaal van €0. Vóór de token-claim controleren, zodat de club
    /// de prijs nog kan aanpassen en dezelfde link blijft werken. Niet stilzwijgend als gratis
    /// bevestigen: €0 kan een tijdelijke prijs zijn tot de club de juiste prijsoptie koppelt.
    /// </summary>
    private async Task<Result> EnsureOnlinePayableAsync(
        ScheduleAssignment assignment, Enrollment fallback, CancellationToken ct)
    {
        var priceResult = await pricingService.CalculateForGroupAsync(
            assignment.LessonSerieId, ResolveParticipants(assignment, fallback), ct);
        if (!priceResult.IsSuccess)
            return Result.Fail(priceResult.Errors);

        return priceResult.Value!.Total > 0m
            ? Result.Ok()
            : Result.Fail(new Error(
                ErrorCodes.Validation,
                "Online betalen lukt nog niet omdat er geen prijs is ingesteld. Neem contact op met de club; daarna kan je deze link opnieuw gebruiken."));
    }

    /// <summary>
    /// Alle deelnemers van de toewijzing, inclusief de leider. Een groep levert
    /// <c>EnrollmentGroup.Members</c> (bevat de leider); solo levert de enkele
    /// inschrijving. Valt terug op de token-inschrijving wanneer de navigatie
    /// niet ingeladen is, zodat de prijsberekening nooit op nul deelnemers uitkomt.
    /// </summary>
    private static IReadOnlyList<Enrollment> ResolveParticipants(
        ScheduleAssignment assignment, Enrollment fallback)
    {
        if (assignment.EnrollmentGroupId.HasValue
            && assignment.EnrollmentGroup is not null
            && assignment.EnrollmentGroup.Members.Count > 0)
        {
            return assignment.EnrollmentGroup.Members.ToList();
        }

        return assignment.Enrollment is not null ? [assignment.Enrollment] : [fallback];
    }

    /// <summary>
    /// Maakt per deelnemer een openstaande cash-betaling met diens eigen bedrag, zodat
    /// de club leden apart (of in één keer als groep) als betaald kan markeren. Voor een
    /// solo-inschrijving is dit één betaling.
    /// </summary>
    /// <summary>
    /// Rondt de betaling van één inschrijving af voor de admin-override "markeer als betaald".
    /// Een openstaande (Pending) betaling wordt op Paid gezet. Bestaat die niet maar wél een
    /// mislukte (Failed) betaling, dan wordt een nieuwe handmatige overschrijving-betaling
    /// (Paid) geregistreerd terwijl de mislukte poging als historiek blijft staan. Geeft terug
    /// of er iets afgerekend werd; slaat niet op — de caller flusht.
    /// </summary>
    private async Task<bool> TrySettleMemberPaymentAsync(
        Guid enrollmentId, Guid organizationId, DateTime now, CancellationToken ct)
    {
        Payment? pending = await paymentRepo.GetLatestPendingByEnrollmentIdAsync(
            enrollmentId, organizationId, ct);
        if (pending is not null)
        {
            pending.Status = PaymentStatus.Paid;
            pending.PaidAt = now;
            return true;
        }

        Payment? failed = await paymentRepo.GetLatestFailedByEnrollmentIdAsync(
            enrollmentId, organizationId, ct);
        if (failed is not null)
        {
            await paymentRepo.AddAsync(new Payment
            {
                OrganizationId = organizationId,
                EnrollmentId = enrollmentId,
                Amount = failed.Amount,
                // Zelfde valuta als de mislukte poging; anders valt de rij terug op EUR.
                Currency = failed.Currency,
                Status = PaymentStatus.Paid,
                Method = PaymentMethod.Transfer,
                PaidAt = now,
                Description = "Handmatige overschrijving (na mislukte online-betaling)",
            }, ct);
            return true;
        }

        return false;
    }

    private async Task AddPerMemberCashPaymentsAsync(
        IReadOnlyDictionary<Guid, decimal> perMember,
        Guid organizationId,
        string seriesName,
        CancellationToken ct,
        string descriptionSuffix = "")
    {
        foreach ((Guid enrollmentId, decimal amount) in perMember)
        {
            await paymentRepo.AddAsync(new Payment
            {
                OrganizationId = organizationId,
                EnrollmentId = enrollmentId,
                Amount = amount,
                Status = PaymentStatus.Pending,
                Method = PaymentMethod.Cash,
                Description = $"Overschrijving{descriptionSuffix} — {seriesName}",
            }, ct);
        }
    }

    private async Task<List<AvailableSlotDto>> GetAvailableSlotsForAssignmentAsync(
        AssignmentConfirmationToken token, CancellationToken ct)
    {
        var assignment = token.ScheduleAssignment;
        var series = await seriesRepo.GetByIdAsync(assignment.LessonSerieId, token.OrganizationId, ct);
        if (series is null) return [];

        var groupSize = assignment.EnrollmentGroupId.HasValue && assignment.EnrollmentGroup is not null
            ? assignment.EnrollmentGroup.Members.Count
            : 1;

        var existing = await assignmentRepo.GetBySeriesAsync(assignment.LessonSerieId, token.OrganizationId, ct);
        var occupancy = BuildSlotOccupancy(existing);
        var participants = ResolveParticipants(assignment, token.Enrollment);
        var ownMax = OwnMaxGroupSize(participants, groupSize);
        var agePeople = AgePeople(participants).ToList();

        return series.WeeklyTemplate
            // Het huidige (geweigerde) slot niet als alternatief aanbieden: de bestaande
            // toewijzing bezet de unieke tuple nog, dus opnieuw kiezen zou op de DB unique
            // index stuklopen. PickAlternativeAsync weigert het slot ook expliciet.
            .Where(s => s.Id != assignment.WeeklyTemplateEntryId)
            // Slots buiten de leeftijd van een deelnemer (#418) worden niet aangeboden.
            .Where(s => SlotAgeChecks.Check(s, agePeople, series.StartDate) is null)
            .Select(s =>
            {
                var occupant = occupancy.GetValueOrDefault(s.Id, SlotOccupancy.Empty);
                return new { Slot = s, Occupant = occupant, Remaining = s.MaxStudents - occupant.Count };
            })
            .Where(x => x.Remaining >= groupSize && FitsMaxGroupSize(x.Occupant, groupSize, ownMax))
            .OrderBy(x => x.Slot.DayOfWeek)
            .ThenBy(x => x.Slot.StartTime)
            .Select(x => new AvailableSlotDto
            {
                WeeklyTemplateEntryId = x.Slot.Id,
                DayOfWeek = x.Slot.DayOfWeek,
                StartTime = x.Slot.StartTime.ToString("HH:mm"),
                EndTime = x.Slot.EndTime.ToString("HH:mm"),
                CourtName = x.Slot.CourtName,
                RemainingCapacity = x.Remaining,
                CurrentCount = x.Occupant.Count,
            })
            .ToList();
    }

    /// <summary>Bezetting van een slot: aantal personen en het strengste maximum (#387) van wie er zit.</summary>
    private sealed record SlotOccupancy(int Count, int StrictestMax)
    {
        public static readonly SlotOccupancy Empty = new(0, int.MaxValue);
    }

    private static Dictionary<Guid, SlotOccupancy> BuildSlotOccupancy(IEnumerable<ScheduleAssignment> existing)
        => existing
            .Where(a => a.Status != ScheduleAssignmentStatus.Declined)
            .GroupBy(a => a.WeeklyTemplateEntryId)
            .ToDictionary(
                g => g.Key,
                g => new SlotOccupancy(
                    g.Sum(a => a.EnrollmentGroup?.Members.Count ?? 1),
                    g.Min(a =>
                    {
                        IReadOnlyCollection<Enrollment> members = a.EnrollmentGroup?.Members.Count > 0
                            ? a.EnrollmentGroup.Members.ToList()
                            : a.Enrollment is not null ? [a.Enrollment] : [];
                        return members.Count == 0
                            ? int.MaxValue
                            : OwnMaxGroupSize(members, a.EnrollmentGroup?.Members.Count ?? 1);
                    })));

    private static IEnumerable<(string Name, DateOnly? DateOfBirth)> AgePeople(IEnumerable<Enrollment> participants)
        => participants.Select(e => (e.StudentName, e.DateOfBirth));

    /// <summary>Strengste maximum van de deelnemers, nooit lager dan de eigen groepsgrootte.</summary>
    private static int OwnMaxGroupSize(IEnumerable<Enrollment> participants, int groupSize)
        => Math.Max(participants.Min(e => GroupSizeRules.Effective(e.MaxGroupSize)), groupSize);

    private static bool FitsMaxGroupSize(SlotOccupancy occupant, int groupSize, int ownMax)
    {
        int total = occupant.Count + groupSize;
        return total <= occupant.StrictestMax && total <= ownMax;
    }

    private async Task TryFinalizeSeriesAsync(
        Guid seriesId, Guid organizationId, CancellationToken ct)
    {
        // No-tracking: TryClaim/TryTransition muteren via ExecuteUpdateAsync (bypasst
        // change tracker). Een tracking-query zou via identity resolution de zojuist
        // geclaimde token teruggeven met stale in-memory Response=Pending, waardoor
        // de anyPending-guard hieronder altijd true zou zijn op het student-pad.
        var tokens = await tokenRepo.GetBySeriesAsNoTrackingAsync(seriesId, organizationId, ct);
        if (tokens.Count == 0) return;

        // Stap 1: zijn er nog openstaande tokens? (student heeft nog niet gereageerd en is niet verlopen)
        var anyPending = tokens.Any(t => t.Response == ConfirmationResponse.Pending
            && t.ExpiresAt >= timeProvider.GetUtcNow().UtcDateTime);
        if (anyPending) return;

        // Stap 2: zijn er deelnemers met een "gat" in de planning?
        // Een gat = een Declined toewijzing zonder Confirmed vervanging. Dat mag niet
        // stilletjes Scheduled worden, want dan lijkt die student ingedeeld terwijl
        // hij feitelijk nergens staat. Admin moet eerst resolven.
        //
        // Let op — expired non-responders blokkeren NIET: hun token is verlopen
        // (Stap 1 filtert Pending+expired weg) en hun toewijzing blijft Awaiting-
        // Confirmation. Per MVP-contract (docs/student-confirmation-cash-mvp.md:163)
        // tellen die als "handled" zodat één niet-reagerende student de reeks niet
        // permanent tegenhoudt.
        var assignments = await assignmentRepo.GetBySeriesAsync(seriesId, organizationId, ct);
        var hasBlockingParticipant = assignments
            .GroupBy(a => a.EnrollmentGroupId ?? a.EnrollmentId ?? Guid.Empty)
            .Where(g => g.Key != Guid.Empty)
            .Any(g => g.Any(a => a.Status == ScheduleAssignmentStatus.Declined)
                && g.All(a => a.Status != ScheduleAssignmentStatus.Confirmed));

        if (hasBlockingParticipant)
        {
            logger.LogInformation(
                "Reeks {SeriesId} niet gefinaliseerd: deelnemer met Declined zonder vervanging.",
                seriesId);
            return;
        }

        var series = await seriesRepo.GetByIdAsync(seriesId, organizationId, ct);
        if (series is null) return;

        if (series.PlanningStatus == PlanningStatus.AwaitingConfirmation)
        {
            series.PlanningStatus = PlanningStatus.Scheduled;
            await unitOfWork.SaveChangesAsync(ct);
            logger.LogInformation("Reeks {SeriesId} is volledig bevestigd — status Scheduled.", seriesId);
        }
    }

    /// <summary>
    /// De leerling heeft via de mail-link bevestigd: status bijwerken en vanaf nu telt de persoon mee als
    /// actieve leerling (ActiveSince, eenmalig gezet), los van wanneer er betaald wordt.
    /// </summary>
    private static void ConfirmEnrollmentStatuses(ScheduleAssignment assignment, EnrollmentStatus newStatus, DateTime confirmedAt)
    {
        if (assignment.EnrollmentGroupId.HasValue && assignment.EnrollmentGroup is not null)
        {
            foreach (var member in assignment.EnrollmentGroup.Members)
            {
                member.Status = newStatus;
                member.ActiveSince ??= confirmedAt;
            }
        }
        else if (assignment.Enrollment is not null)
        {
            assignment.Enrollment.Status = newStatus;
            assignment.Enrollment.ActiveSince ??= confirmedAt;
        }
    }

    private static Error? ValidatePaymentMethodAllowed(
        PaymentMethod method, Domain.Entities.LessonSerie series)
    {
        if (method == PaymentMethod.Online && !series.AcceptOnlinePayment)
            return new Error(ErrorCodes.Validation, "Online betalen is niet mogelijk voor deze lessenreeks.");
        if (method == PaymentMethod.Cash && !series.AcceptManualPayment)
            return new Error(ErrorCodes.Validation, "Betalen via overschrijving is niet mogelijk voor deze lessenreeks.");
        return null;
    }

    private static string HashToken(string rawToken)
    {
        byte[] bytes = SHA256.HashData(Encoding.UTF8.GetBytes(rawToken.Trim()));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }

    /// <summary>
    /// Escapes text for iCalendar TEXT values per RFC 5545 Section 3.3.11.
    /// </summary>
    private static string EscapeIcsText(string value)
    {
        return value
            .Replace("\\", "\\\\")
            .Replace(";", "\\;")
            .Replace(",", "\\,")
            .Replace("\n", "\\n");
    }
}

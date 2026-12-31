using CoachOS.Application.Abstractions;
using System.Data;
using System.Text.Json;
using CoachOS.Application.Camps.DTOs;
using CoachOS.Application.Common;
using CoachOS.Application.MollieConnect;
using CoachOS.Application.OrganizationTerms;
using CoachOS.Application.OrganizationTerms.DTOs;
using CoachOS.Application.MollieConnect.DTOs;
using CoachOS.Application.Payments;
using CoachOS.Application.Payments.DTOs;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Interfaces;
using CoachOS.Domain.Models;
using Microsoft.Extensions.Logging;

namespace CoachOS.Application.Camps;

public class CampEnrollmentService(
    ICampRepository camps,
    ICampEnrollmentRepository enrollments,
    ICampEnrollmentFormRepository forms,
    IOrganizationSettingsRepository orgSettings,
    IOrganizationTermsRepository termsRepo,
    IPaymentService paymentService,
    IPaymentRepository payments,
    IUnitOfWork unitOfWork,
    IMollieConnectService mollieConnect,
    IEmailService emailService,
    IEmailOrganizationContext mailOrganization,
    ILogger<CampEnrollmentService> logger) : ICampEnrollmentService
{
    private const string DateFormat = "yyyy-MM-dd";

    public async Task<Result<PublicCampDto>> GetPublicCampAsync(Guid campId, CancellationToken ct = default)
    {
        Camp? camp = await camps.GetByIdPublicAsync(campId, ct);
        if (camp is null) return Result<PublicCampDto>.Fail(new Error(ErrorCodes.NotFound, "Kamp niet gevonden."));

        int participants = await enrollments.CountActiveByCampAsync(campId, ct);
        Dictionary<(Guid CampDayId, CampDayPart Part), int> perPart = await enrollments.CountActivePerDayPartAsync(campId, ct);
        List<PublicCampDayDto> days = camp.Days.OrderBy(d => d.Date).Select(d => new PublicCampDayDto(
            d.Id, d.Date.ToString(DateFormat),
            d.MorningStart?.ToString("HH\\:mm"), d.MorningEnd?.ToString("HH\\:mm"),
            d.AfternoonStart?.ToString("HH\\:mm"), d.AfternoonEnd?.ToString("HH\\:mm"),
            CampCapacity.IsFull(camp, perPart, d.Id, CampDayPart.Morning), CampCapacity.IsFull(camp, perPart, d.Id, CampDayPart.Afternoon))).ToList();

        return Result<PublicCampDto>.Ok(new PublicCampDto(
            camp.Id, camp.Name, camp.Description, camp.Level.HasValue ? (int)camp.Level.Value : null,
            camp.DayPrice, camp.HalfDayPrice, camp.AllowHalfDays,
            camp.StartDate.ToString(DateFormat), camp.EndDate.ToString(DateFormat),
            camp.RegistrationDeadline, camp.TennisClub?.Name ?? string.Empty,
            camp.MaxParticipants, participants, days,
            PublicTermsDto.From(await termsRepo.GetActiveAsync(camp.OrganizationId, ct)),
            camp.CancelledAt is not null));
    }

    public async Task<Result<CampEnrollmentFormDto?>> GetPublicFormAsync(Guid campId, CancellationToken ct = default)
    {
        CampEnrollmentForm? form = await forms.GetByCampIdReadOnlyAsync(campId, ct);
        if (form is null) return Result<CampEnrollmentFormDto?>.Ok(null);
        return Result<CampEnrollmentFormDto?>.Ok(new CampEnrollmentFormDto
        {
            Id = form.Id,
            CampId = form.CampId,
            Fields = form.Fields.OrderBy(f => f.Order).Select(f => new CampFormFieldDto
            {
                Id = f.Id, Label = f.Label, Type = (int)f.Type, IsRequired = f.IsRequired, Order = f.Order,
                Options = DeserializeOptions(f.Options),
            }).ToList(),
        });
    }

    public async Task<Result<SubmitCampEnrollmentResultDto>> SubmitAsync(
        Guid campId, SubmitCampEnrollmentRequest request, CancellationToken ct = default)
    {
        Camp? camp = await camps.GetByIdPublicAsync(campId, ct);
        if (camp is null)
            return Result<SubmitCampEnrollmentResultDto>.Fail(new Error(ErrorCodes.NotFound, "Kamp niet gevonden."));

        // Publiek formulier zonder tenant: de bevestigingsmail hoort bij de club van het kamp.
        mailOrganization.Use(camp.OrganizationId);

        if (camp.CancelledAt is not null)
            return Result<SubmitCampEnrollmentResultDto>.Fail(CampErrors.Cancelled);

        if (DateTime.UtcNow > camp.RegistrationDeadline)
            return Result<SubmitCampEnrollmentResultDto>.Fail(new Error(ErrorCodes.Validation, "De inschrijvingsdeadline is verstreken."));

        Guid? termsVersionId =
            (await orgSettings.GetByOrganizationReadOnlyAsync(camp.OrganizationId, ct))?.ActiveTermsVersionId;
        if (OrganizationTermsRules.Check(termsVersionId, request.AcceptedTermsVersionId) is { } terms)
            return Result<SubmitCampEnrollmentResultDto>.Fail(terms);
        DateTime? termsAcceptedAt = termsVersionId is null ? null : DateTime.UtcNow;

        CampEnrollmentForm? form = await forms.GetByCampIdReadOnlyAsync(campId, ct);
        // Altijd valideren, ook zonder formulier: dan is de veldenset leeg en wordt elk antwoord
        // met een onbekend veld-id (bv. uit een ander kamp) netjes geweigerd i.p.v. opgeslagen.
        Error? formError = FormResponseValidator.Validate(
            (form?.Fields ?? []).Select(f => (f.Id, f.IsRequired, f.Label)),
            request.Responses.Select(r => (r.CampFormFieldId, r.Value)));
        if (formError is not null)
            return Result<SubmitCampEnrollmentResultDto>.Fail(formError);

        Error? selectionError = CampDaySelectionRules.Validate(camp, request.Days);
        if (selectionError is not null)
            return Result<SubmitCampEnrollmentResultDto>.Fail(selectionError);
        decimal amount = CampPricing.AmountFor(camp, request.Days);

        // Elk groepslid beantwoordt dezelfde vragen als de leider (zelfde verplicht-regels).
        Error? memberFormError = ValidateGroupMemberResponses(form, request);
        if (memberFormError is not null)
            return Result<SubmitCampEnrollmentResultDto>.Fail(memberFormError);

        int groupSize = request.EnrollmentType == "group" && request.GroupMembers is not null
            ? request.GroupMembers.Count + 1
            : 1;

        // In-request duplicate check (cheap, no race concern): leader + members must have unique emails.
        if (request.EnrollmentType == "group" && request.GroupMembers is { Count: > 0 })
        {
            List<string> emails = new() { request.ParticipantEmail.Trim().ToLowerInvariant() };
            emails.AddRange(request.GroupMembers.Select(m => m.ParticipantEmail.Trim().ToLowerInvariant()));
            if (emails.Count != emails.Distinct().Count())
                return Result<SubmitCampEnrollmentResultDto>.Fail(
                    new Error(ErrorCodes.Conflict, "Een e-mailadres komt meerdere keren voor in deze inschrijving."));
        }

        bool isPaid = amount > 0m;
        EnrollmentStatus initialStatus = isPaid ? EnrollmentStatus.PendingPayment : EnrollmentStatus.Confirmed;

        CampEnrollment enrollment;
        try
        {
            await unitOfWork.BeginTransactionAsync(IsolationLevel.Serializable, ct);

            Dictionary<(Guid CampDayId, CampDayPart Part), int> perPart = await enrollments.CountActivePerDayPartAsync(campId, ct);
            string? fullMessage = CampCapacity.FirstFullPart(camp, perPart, request.Days, groupSize);
            if (fullMessage is not null)
            {
                await unitOfWork.RollbackTransactionAsync(ct);
                return Result<SubmitCampEnrollmentResultDto>.Fail(new Error(ErrorCodes.Conflict, fullMessage));
            }

            bool duplicate = await enrollments.IsDuplicateAsync(campId, request.ParticipantEmail, ct);
            if (duplicate)
            {
                await unitOfWork.RollbackTransactionAsync(ct);
                return Result<SubmitCampEnrollmentResultDto>.Fail(new Error(ErrorCodes.Conflict, "Je bent al ingeschreven voor dit kamp."));
            }

            if (request.EnrollmentType == "group" && request.GroupMembers is { Count: > 0 })
            {
                foreach (CampGroupMemberDto member in request.GroupMembers)
                {
                    bool memberDuplicate = await enrollments.IsDuplicateAsync(campId, member.ParticipantEmail, ct);
                    if (memberDuplicate)
                    {
                        await unitOfWork.RollbackTransactionAsync(ct);
                        return Result<SubmitCampEnrollmentResultDto>.Fail(new Error(ErrorCodes.Conflict, "Een van de groepsleden is al ingeschreven voor dit kamp."));
                    }
                }
            }

            enrollment = new CampEnrollment
            {
                OrganizationId = camp.OrganizationId,
                CampId = camp.Id,
                ParticipantName = request.ParticipantName,
                ParticipantEmail = request.ParticipantEmail,
                DateOfBirth = DateOfBirthRules.ParseOrNull(request.DateOfBirth),
                ParticipantPhone = request.ParticipantPhone,
                Status = initialStatus,
                EnrolledAt = DateTime.UtcNow,
                TotalAmount = amount,
                Days = CampCapacity.BuildEnrollmentDays(camp.OrganizationId, request.Days),
                AcceptedTermsVersionId = termsVersionId,
                TermsAcceptedAt = termsAcceptedAt,
            };
            await enrollments.AddAsync(enrollment, ct);

            foreach (CampFormResponseValueDto r in request.Responses)
                await enrollments.AddFormResponseAsync(new CampFormResponse
                {
                    CampEnrollmentId = enrollment.Id, CampFormFieldId = r.CampFormFieldId, Value = r.Value,
                }, ct);

            await unitOfWork.SaveChangesAsync(ct);

            if (request.EnrollmentType == "group" && request.GroupMembers is { Count: > 0 })
            {
                int existing = await enrollments.CountActiveByCampGroupsAsync(campId, camp.OrganizationId, ct);
                CampEnrollmentGroup group = new()
                {
                    OrganizationId = camp.OrganizationId,
                    CampId = camp.Id,
                    Name = $"Groep {BuildGroupName(existing)}",
                    LeaderEnrollmentId = enrollment.Id,
                };
                await enrollments.AddGroupAsync(group, ct);
                await unitOfWork.SaveChangesAsync(ct);

                enrollment.CampEnrollmentGroupId = group.Id;

                foreach (CampGroupMemberDto member in request.GroupMembers)
                {
                    CampEnrollment memberEnrollment = new()
                    {
                        OrganizationId = camp.OrganizationId,
                        CampId = camp.Id,
                        ParticipantName = member.ParticipantName,
                        ParticipantEmail = member.ParticipantEmail,
                        DateOfBirth = DateOfBirthRules.ParseOrNull(member.DateOfBirth),
                        ParticipantPhone = member.ParticipantPhone,
                        Status = initialStatus,
                        EnrolledAt = DateTime.UtcNow,
                        CampEnrollmentGroupId = group.Id,
                        TotalAmount = amount,
                        Days = CampCapacity.BuildEnrollmentDays(camp.OrganizationId, request.Days),
                        AcceptedTermsVersionId = termsVersionId,
                        TermsAcceptedAt = termsAcceptedAt,
                    };
                    await enrollments.AddAsync(memberEnrollment, ct);

                    if (member.Responses is { Count: > 0 })
                        foreach (CampFormResponseValueDto r in member.Responses)
                            await enrollments.AddFormResponseAsync(new CampFormResponse
                            {
                                CampEnrollmentId = memberEnrollment.Id, CampFormFieldId = r.CampFormFieldId, Value = r.Value,
                            }, ct);
                }
                await unitOfWork.SaveChangesAsync(ct);
            }

            await unitOfWork.CommitTransactionAsync(ct);
        }
        catch (Exception ex)
        {
            await unitOfWork.RollbackTransactionAsync(ct);
            logger.LogError(ex, "Kampinschrijving mislukt voor kamp {CampId}", campId);
            return Result<SubmitCampEnrollmentResultDto>.Fail(new Error(ErrorCodes.Unexpected, "Inschrijving mislukt. Probeer het opnieuw."));
        }

        // Mails na commit. Betaalde kampen maken hier GEEN payment aan: de deelnemer
        // kiest zelf cash of online op de betaalpagina (ChoosePaymentAsync). Gratis
        // kampen zijn direct bevestigd en krijgen meteen een bevestigingsmail.
        if (!isPaid)
        {
            await SafeSendAsync(() => emailService.SendCampEnrollmentConfirmedAsync(
                request.ParticipantEmail, request.ParticipantName, camp.Name,
                camp.StartDate, camp.EndDate, CampDaySummary.Describe(enrollment.Days, camp.Days), null, ct), enrollment.Id);
        }

        return Result<SubmitCampEnrollmentResultDto>.Ok(
            new SubmitCampEnrollmentResultDto(enrollment.Id, RequiresPayment: isPaid));
    }

    /// <summary>
    /// Valideert de antwoorden van elk groepslid tegen de velden van het kampformulier, net als die van
    /// de leider. Enkel bij een groepsinschrijving; bij solo worden meegestuurde leden genegeerd.
    /// </summary>
    private static Error? ValidateGroupMemberResponses(CampEnrollmentForm? form, SubmitCampEnrollmentRequest request)
    {
        if (request.EnrollmentType != "group" || request.GroupMembers is null)
            return null;

        List<(Guid Id, bool IsRequired, string Label)> fields =
            (form?.Fields ?? []).Select(f => (f.Id, f.IsRequired, f.Label)).ToList();

        foreach (CampGroupMemberDto member in request.GroupMembers)
        {
            Error? error = FormResponseValidator.Validate(
                fields,
                (member.Responses ?? []).Select(r => (r.CampFormFieldId, r.Value)));
            if (error is not null)
                return new Error(error.Code, $"{member.ParticipantName}: {error.Message}");
        }

        return null;
    }

    public async Task<Result<Guid>> CreateManualAsync(
        Guid campId, Guid organizationId, CreateManualCampEnrollmentRequest request,
        CancellationToken ct = default)
    {
        // GetByIdPublicAsync is niet tenant-gefilterd: controleer de organisatie expliciet.
        Camp? camp = await camps.GetByIdPublicAsync(campId, ct);
        if (camp is null || camp.OrganizationId != organizationId)
            return Result<Guid>.Fail(new Error(ErrorCodes.NotFound, "Kamp niet gevonden."));
        if (camp.CancelledAt is not null)
            return Result<Guid>.Fail(CampErrors.Cancelled);

        CampEnrollmentForm? form = await forms.GetByCampIdReadOnlyAsync(campId, ct);
        // Altijd valideren, ook zonder formulier: dan is de veldenset leeg en wordt elk antwoord
        // met een onbekend veld-id (bv. uit een ander kamp) netjes geweigerd i.p.v. opgeslagen.
        Error? formError = FormResponseValidator.Validate(
            (form?.Fields ?? []).Select(f => (f.Id, f.IsRequired, f.Label)),
            request.Responses.Select(r => (r.CampFormFieldId, r.Value)));
        if (formError is not null)
            return Result<Guid>.Fail(formError);

        Error? selectionError = CampDaySelectionRules.Validate(camp, request.Days);
        if (selectionError is not null)
            return Result<Guid>.Fail(selectionError);
        decimal amount = CampPricing.AmountFor(camp, request.Days);

        string email = request.ParticipantEmail.Trim();
        bool isPaidCamp = amount > 0m;
        CampEnrollment enrollment;

        await unitOfWork.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        try
        {
            Dictionary<(Guid CampDayId, CampDayPart Part), int> perPart = await enrollments.CountActivePerDayPartAsync(campId, ct);
            string? fullMessage = CampCapacity.FirstFullPart(camp, perPart, request.Days, 1);
            if (fullMessage is not null)
            {
                await unitOfWork.RollbackTransactionAsync(ct);
                return Result<Guid>.Fail(new Error(ErrorCodes.Conflict, fullMessage));
            }

            if (await enrollments.IsDuplicateAsync(campId, email, ct))
            {
                await unitOfWork.RollbackTransactionAsync(ct);
                return Result<Guid>.Fail(new Error(ErrorCodes.Conflict,
                    $"{email} is al ingeschreven voor dit kamp."));
            }

            enrollment = new CampEnrollment
            {
                OrganizationId = organizationId,
                CampId = campId,
                ParticipantName = request.ParticipantName.Trim(),
                ParticipantEmail = email,
                DateOfBirth = DateOfBirthRules.ParseOrNull(request.DateOfBirth),
                ParticipantPhone = string.IsNullOrWhiteSpace(request.ParticipantPhone)
                    ? null
                    : request.ParticipantPhone.Trim(),
                // Betaald kamp: pas bevestigd zodra de cash als betaald is gemarkeerd (zelfde regel
                // als de publieke flow). Gratis kamp: meteen bevestigd.
                Status = isPaidCamp ? EnrollmentStatus.PendingPayment : EnrollmentStatus.Confirmed,
                EnrolledAt = DateTime.UtcNow,
                TotalAmount = amount,
                Days = CampCapacity.BuildEnrollmentDays(organizationId, request.Days),
            };
            await enrollments.AddAsync(enrollment, ct);

            foreach (CampFormResponseValueDto r in request.Responses.Where(r => !string.IsNullOrWhiteSpace(r.Value)))
                await enrollments.AddFormResponseAsync(new CampFormResponse
                {
                    CampEnrollmentId = enrollment.Id, CampFormFieldId = r.CampFormFieldId, Value = r.Value,
                }, ct);

            await unitOfWork.SaveChangesAsync(ct);

            if (isPaidCamp)
            {
                // Openstaande cash-betaling (prijs × 1), zodat de beheerder ze kan afrekenen.
                Result recorded = await paymentService.RecordCampCashPaymentAsync(enrollment.Id, organizationId, ct);
                if (!recorded.IsSuccess)
                {
                    await unitOfWork.RollbackTransactionAsync(ct);
                    return Result<Guid>.Fail(recorded.Errors);
                }
            }

            await unitOfWork.CommitTransactionAsync(ct);
        }
        catch
        {
            await unitOfWork.RollbackTransactionAsync(ct);
            throw;
        }

        // Mails na commit (zelfde regel als de publieke flow): gratis meteen, betaald via "betaald markeren".
        if (!isPaidCamp)
        {
            await SafeSendAsync(() => emailService.SendCampEnrollmentConfirmedAsync(
                enrollment.ParticipantEmail, enrollment.ParticipantName, camp.Name,
                camp.StartDate, camp.EndDate, CampDaySummary.Describe(enrollment.Days, camp.Days), null, ct), enrollment.Id);
        }
        else if (request.Paid)
        {
            Result marked = await paymentService.MarkCampCashPaidAsync(campId, enrollment.Id, organizationId, ct);
            if (!marked.IsSuccess)
                logger.LogWarning(
                    "Manuele kampinschrijving {Id} aangemaakt maar niet als betaald gemarkeerd: {Error}",
                    enrollment.Id, marked.Errors.FirstOrDefault()?.Message);
        }

        return Result<Guid>.Ok(enrollment.Id);
    }

    public async Task<Result<CampPaymentOptionsDto>> GetPaymentOptionsAsync(
        Guid campId, Guid campEnrollmentId, CancellationToken ct = default)
    {
        Camp? camp = await camps.GetByIdPublicAsync(campId, ct);
        if (camp is null)
            return Result<CampPaymentOptionsDto>.Fail(new Error(ErrorCodes.NotFound, "Kamp niet gevonden."));

        CampEnrollment? enrollment = await enrollments.GetByIdWithGroupAsync(campEnrollmentId, ct);
        if (enrollment is null || enrollment.CampId != campId)
            return Result<CampPaymentOptionsDto>.Fail(new Error(ErrorCodes.NotFound, "Inschrijving niet gevonden."));
        IEnumerable<CampEnrollment> participants = enrollment.Group is not null ? enrollment.Group.Members : [enrollment];

        Result<MollieConnectionStatusDto> statusResult = await mollieConnect.GetStatusAsync(camp.OrganizationId, ct);
        // Online betalen: het kamp moet het aanbieden én Mollie moet gekoppeld zijn.
        bool onlineAvailable = camp.AcceptOnlinePayment && (statusResult.Value?.Connected ?? false);
        if (!statusResult.IsSuccess)
        {
            logger.LogWarning(
                "Kon Mollie-status niet ophalen voor org {OrgId}; online betaling wordt verborgen.",
                camp.OrganizationId);
            onlineAvailable = false;
        }

        return Result<CampPaymentOptionsDto>.Ok(
            new CampPaymentOptionsDto(CampPricing.Total(participants), onlineAvailable, camp.AcceptManualPayment));
    }

    public async Task<Result<ChooseCampPaymentResultDto>> ChoosePaymentAsync(
        Guid campEnrollmentId, int method, CancellationToken ct = default)
    {
        CampEnrollment? enrollment = await enrollments.GetByIdWithGroupAsync(campEnrollmentId, ct);
        if (enrollment is null)
            return Result<ChooseCampPaymentResultDto>.Fail(new Error(ErrorCodes.NotFound, "Inschrijving niet gevonden."));

        if (enrollment.Status == EnrollmentStatus.Confirmed)
            return Result<ChooseCampPaymentResultDto>.Fail(new Error(ErrorCodes.Conflict, "Al bevestigd."));

        // Geannuleerde inschrijving (los of via kamp annuleren): niet meer laten betalen.
        if (enrollment.Status == EnrollmentStatus.Cancelled)
            return Result<ChooseCampPaymentResultDto>.Fail(new Error(ErrorCodes.Conflict, "Deze inschrijving is geannuleerd."));

        // Voorkom dubbele betalingen: als er al een lopende (Pending) of geslaagde
        // (Paid) betaling bestaat, weiger een nieuwe keuze. Failed mag opnieuw.
        Payment? existing = await payments.GetLatestByCampEnrollmentIdAsync(campEnrollmentId, ct);
        if (existing is not null && existing.Status is PaymentStatus.Pending or PaymentStatus.Paid)
            return Result<ChooseCampPaymentResultDto>.Fail(new Error(ErrorCodes.Conflict, "Er loopt al een betaling."));

        // Expliciete guard: voorkom dat een onbekende int stilletjes als cash wordt
        // afgehandeld door de (PaymentMethod)-cast. Alleen gedefinieerde waarden mogen door.
        if (!Enum.IsDefined(typeof(PaymentMethod), method))
            return Result<ChooseCampPaymentResultDto>.Fail(new Error(ErrorCodes.Validation, "Ongeldige betaalmethode."));

        PaymentMethod chosen = (PaymentMethod)method;

        // De gekozen methode moet door het kamp aangeboden worden (de pagina toont enkel die, dit is de server-kant).
        Camp? camp = await camps.GetByIdPublicAsync(enrollment.CampId, ct);
        if (camp is not null
            && ((chosen == PaymentMethod.Online && !camp.AcceptOnlinePayment)
                || (chosen == PaymentMethod.Cash && !camp.AcceptManualPayment)))
            return Result<ChooseCampPaymentResultDto>.Fail(new Error(ErrorCodes.Validation,
                "Deze betaalmethode is voor dit kamp niet beschikbaar."));

        if (chosen == PaymentMethod.Online)
        {
            Result<CreatePaymentResultDto> paymentResult = await paymentService.CreatePaymentForCampEnrollmentAsync(
                campEnrollmentId, enrollment.OrganizationId, ct);
            if (!paymentResult.IsSuccess)
                return Result<ChooseCampPaymentResultDto>.Fail(paymentResult.Errors);

            return Result<ChooseCampPaymentResultDto>.Ok(
                new ChooseCampPaymentResultDto(paymentResult.Value!.CheckoutUrl));
        }

        if (chosen == PaymentMethod.Cash)
        {
            Result cashResult = await paymentService.RecordCampCashPaymentAsync(
                campEnrollmentId, enrollment.OrganizationId, ct);
            if (!cashResult.IsSuccess)
                return Result<ChooseCampPaymentResultDto>.Fail(cashResult.Errors);

            return Result<ChooseCampPaymentResultDto>.Ok(new ChooseCampPaymentResultDto(null));
        }

        // Gedefinieerd maar niet ondersteund als kamp-betaalkeuze.
        return Result<ChooseCampPaymentResultDto>.Fail(new Error(ErrorCodes.Validation, "Ongeldige betaalmethode."));
    }

    private async Task SafeSendAsync(Func<Task> send, Guid enrollmentId)
    {
        try { await send(); }
        catch (Exception ex) { logger.LogError(ex, "E-mail mislukt voor kampinschrijving {Id}", enrollmentId); }
    }

    private static string BuildGroupName(int index)
    {
        string name = string.Empty;
        int n = index;
        while (true)
        {
            name = (char)('A' + n % 26) + name;
            n = n / 26 - 1;
            if (n < 0) break;
        }
        return name;
    }

    private List<string>? DeserializeOptions(string? json)
    {
        if (string.IsNullOrEmpty(json)) return null;
        try { return JsonSerializer.Deserialize<List<string>>(json); }
        catch (JsonException ex)
        {
            logger.LogWarning(ex, "Ongeldige JSON in kamp-formulierveld opties: {Json}", json);
            return null;
        }
    }
}


namespace CoachOS.Application.Abstractions;

public interface IEmailService
{
    Task SendAccountEmailChangeAsync(string toEmail, string firstName, string confirmationUrl, CancellationToken ct = default);

    /// <summary>Notice to the previous address after an account email change.</summary>
    Task SendAccountEmailChangedNoticeAsync(string toEmail, string firstName, string newEmail, CancellationToken ct = default);

    /// <summary>Fixed platform waitlist template; never accepts an arbitrary URL/body.</summary>
    Task SendWebsiteWaitlistAsync(string email, string token, CancellationToken ct = default);

    /// <summary>Interne melding van een nieuw contactbericht naar het vaste websiteadres.</summary>
    Task SendWebsiteContactNotificationAsync(string toEmail, WebsiteContactNotification notification, CancellationToken ct = default);

    Task SendTrainerInviteAsync(string toEmail, string firstName, string inviteUrl, CancellationToken ct = default);

    Task SendAdminInviteAsync(string toEmail, string firstName, string organizationName, string inviteUrl, CancellationToken ct = default);

    Task SendEnrollmentConfirmationAsync(
        string studentEmail,
        string studentName,
        string seriesName,
        IReadOnlyList<string>? participantNames = null,
        CancellationToken ct = default);

    Task SendGroupMemberAddedAsync(
        string studentEmail,
        string studentName,
        string seriesName,
        string groupName,
        CancellationToken ct = default);

    Task SendEnrollmentPendingCashAsync(
        string studentEmail,
        string studentName,
        string seriesName,
        decimal amount,
        IReadOnlyList<string>? participantNames = null,
        CancellationToken ct = default);

    Task SendEnrollmentNotificationToTrainerAsync(
        string trainerEmail,
        string trainerName,
        string studentName,
        string studentEmail,
        string seriesName,
        List<(string FieldLabel, string Value)> responses,
        CancellationToken ct = default);

    Task SendScheduleConfirmationAsync(
        string studentEmail,
        string studentName,
        string seriesName,
        int dayOfWeek,
        string startTime,
        string endTime,
        string? courtName,
        string confirmationUrl,
        IReadOnlyList<string>? participantNames = null,
        CancellationToken ct = default);

    /// <summary>
    /// Eén mail voor meerdere deelnemers die hetzelfde contactadres delen. Elke
    /// deelnemer krijgt een eigen blok met een eigen bevestigingsknop.
    /// </summary>
    Task SendScheduleConfirmationBundleAsync(
        string contactEmail,
        string seriesName,
        IReadOnlyList<ScheduleConfirmationItem> items,
        CancellationToken ct = default);

    Task SendStudentMagicLinkAsync(
        string toEmail,
        string magicLinkUrl,
        CancellationToken ct = default);

    Task SendLessonCancellationAsync(
        string studentEmail,
        string studentName,
        string seriesName,
        DateOnly lessonDate,
        TimeOnly startTime,
        string? cancellationReason,
        CancellationToken ct = default);

    Task SendLessonRescheduledAsync(
        string toEmail,
        string toName,
        string? seriesName,
        DateOnly oldDate,
        TimeOnly oldStartTime,
        DateOnly newDate,
        TimeOnly newStartTime,
        TimeOnly newEndTime,
        string? courtName,
        string? reason,
        CancellationToken ct = default);

    /// <summary>
    /// Informatieve mail naar een groepslid met een eigen e-mailadres wanneer het
    /// wekelijkse lesmoment is ingepland. Puur ter info — géén bevestig-/betaalknop;
    /// de groepsleider bevestigt en betaalt voor de hele groep.
    /// </summary>
    Task SendScheduleInfoAsync(
        string toEmail,
        string toName,
        string seriesName,
        string groupName,
        int dayOfWeek,
        string startTime,
        string endTime,
        string? courtName,
        CancellationToken ct = default);

    /// <summary>
    /// Meldt een lesnemer (of groep) dat hun bevestigde wekelijkse lesmoment naar een
    /// ander tijdslot is verplaatst. Toont oud → nieuw moment. Betaling blijft geldig.
    /// </summary>
    Task SendAssignmentMovedAsync(
        string toEmail,
        string toName,
        string seriesName,
        int oldDayOfWeek,
        string oldStartTime,
        string oldEndTime,
        int newDayOfWeek,
        string newStartTime,
        string newEndTime,
        string? newCourtName,
        IReadOnlyList<string>? participantNames = null,
        CancellationToken ct = default);

    Task SendStandaloneLessonInvitationAsync(
        string toEmail,
        string? firstName,
        DateOnly date,
        TimeOnly startTime,
        TimeOnly endTime,
        string? courtName,
        string? levelText,
        string? notes,
        string invitationUrl,
        CancellationToken ct = default);

    Task SendPasswordResetAsync(
        string toEmail,
        string firstName,
        string resetUrl,
        CancellationToken ct = default);

    Task SendCampEnrollmentPaymentLinkAsync(
        string participantEmail,
        string participantName,
        string campName,
        DateOnly startDate,
        DateOnly endDate,
        string checkoutUrl,
        CancellationToken ct = default);

    /// <param name="daysSummary">Gekozen dagen/dagdelen, bv. "11/01 hele dag; 13/01 voormiddag"; null = niet tonen.</param>
    /// <param name="totalAmount">Te betalen of betaald bedrag; null of 0 = niet tonen (gratis kamp).</param>
    Task SendCampEnrollmentConfirmedAsync(
        string participantEmail,
        string participantName,
        string campName,
        DateOnly startDate,
        DateOnly endDate,
        string? daysSummary = null,
        decimal? totalAmount = null,
        CancellationToken ct = default);

    /// <summary>
    /// Annulatie van een kampinschrijving: het hele kamp gaat niet door (<paramref name="campCancelled"/>),
    /// of enkel deze inschrijving is geannuleerd.
    /// </summary>
    Task SendCampCancellationAsync(
        string participantEmail,
        string participantName,
        string campName,
        DateOnly startDate,
        DateOnly endDate,
        bool campCancelled,
        string? reason,
        CancellationToken ct = default);

    /// <summary>Verificatiecode waarmee een nieuwe gebruiker zijn e-mailadres bevestigt.</summary>
    Task SendEmailVerificationAsync(
        string toEmail,
        string firstName,
        string code,
        CancellationToken ct = default);

    /// <summary>
    /// Herinnering dat de gratis proef bijna of net afgelopen is. De inhoud volgt uit
    /// <paramref name="daysRemaining"/> (0 = proef loopt vandaag af of is voorbij).
    /// </summary>
    Task SendTrialReminderAsync(
        string toEmail,
        string organizationName,
        int daysRemaining,
        DateOnly trialEndsAt,
        string appUrl,
        CancellationToken ct = default);

    /// <summary>
    /// Waarschuwing dat de organisatie na de bewaartermijn verwijderd wordt, met de datum en een
    /// link naar de export. <paramref name="finalNotice"/> = de laatste mail (7 dagen vooraf).
    /// </summary>
    Task SendOrganizationDeletionNoticeAsync(
        string toEmail,
        string organizationName,
        DateOnly deletionDate,
        bool finalNotice,
        string exportUrl,
        CancellationToken ct = default);

    /// <summary>
    /// De eerder aangekondigde verwijdering van de organisatie gaat niet door (de club wordt
    /// manueel afgehandeld).
    /// </summary>
    Task SendOrganizationDeletionCancelledAsync(
        string toEmail,
        string organizationName,
        CancellationToken ct = default);

    /// <summary>
    /// Bevestiging dat een betaald abonnement is afgesloten (Mollie of overschrijving). De
    /// verlengprijs komt enkel in de mail als die afwijkt van het eerste bedrag.
    /// </summary>
    Task SendSubscriptionStartedAsync(
        string toEmail,
        string organizationName,
        string planName,
        string intervalLabel,
        decimal amountInclVat,
        DateOnly periodStart,
        bool bankTransfer,
        DateOnly? dueDate,
        string manageUrl,
        decimal? renewalAmountInclVat,
        CancellationToken ct = default);

    /// <summary>Een automatische verlenging is mislukt; bevat een link om alsnog te betalen.</summary>
    Task SendSubscriptionPaymentFailedAsync(
        string toEmail,
        string organizationName,
        decimal amountInclVat,
        string paymentUrl,
        CancellationToken ct = default);

    /// <summary>Uitnodiging aan een bestaande (legacy) klant om een abonnement te kiezen.</summary>
    Task SendSubscriptionInvitationAsync(
        string toEmail,
        string organizationName,
        string subscribeUrl,
        CancellationToken ct = default);

    /// <summary>Interne melding aan de superadmin over de facturatie (vrije tekst).</summary>
    Task SendBillingSuperAdminNoticeAsync(
        string toEmail,
        string subject,
        string body,
        string? link,
        CancellationToken ct = default);
}

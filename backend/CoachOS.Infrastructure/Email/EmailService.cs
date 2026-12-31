using CoachOS.Application.Abstractions;
using System.Globalization;
using System.Net;
using System.Net.Mail;
using System.Net.Mime;
using System.Text;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace CoachOS.Infrastructure.Email;

public class EmailService(
    IOptions<EmailOptions> options,
    IMjmlTemplateRenderer renderer,
    ILogger<EmailService> logger)
    : IEmailService
{
    private readonly EmailOptions _options = options.Value;
    private static readonly string[] DaysNl =
        ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"];

    // Logo wordt als inline resource (cid) meegestuurd, zodat de header-afbeelding
    // ook toont wanneer de client externe afbeeldingen blokkeert. Templates
    // verwijzen ernaar via src="cid:coachos-logo". Hergebruikt het embedded asset.
    private const string LogoContentId = "coachos-logo";
    private static readonly byte[] LogoBytes = LoadLogo();

    private static byte[] LoadLogo()
    {
        using Stream? s = typeof(EmailService).Assembly
            .GetManifestResourceStream("CoachOS.Infrastructure.Export.Assets.coachos-logo.png");
        if (s is null) return [];
        using var ms = new MemoryStream();
        s.CopyTo(ms);
        return ms.ToArray();
    }

    private const string PlatformFooterContact =
        " — vragen? <a href=\"mailto:info@coach-os.be\" style=\"color:#2D5016;text-decoration:none;font-weight:600\">info@coach-os.be</a>";

    /// <summary>Clubadres voor het bericht in behandeling; de outbox-worker zet het.</summary>
    internal string? ClubReplyTo { get; set; }

    /// <summary>
    /// Contacttekst voor mails aan spelers en ouders: met een clubadres kan er op de mail
    /// geantwoord worden, anders blijft de bestaande tekst met de CoachOS-footer staan.
    /// </summary>
    private Dictionary<string, string> WithClubContact(Dictionary<string, string> tokens, string fallback = "")
    {
        tokens["contactLine"] = ClubReplyTo is null
            ? fallback
            : $"Vragen? Antwoord gewoon op deze mail, dan komt je bericht bij je club ({ClubReplyTo}).";
        tokens["raw:footerContact"] = ClubReplyTo is null ? PlatformFooterContact : string.Empty;
        return tokens;
    }

    public async Task SendWebsiteWaitlistAsync(string email, string token, CancellationToken ct = default)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(token, "\\A[a-f0-9]{64}\\z"))
            throw new ArgumentException("Invalid waitlist capability");
        string html = renderer.Render("website-waitlist", new Dictionary<string, string>
        {
            ["unsubscribeUrl"] = $"https://coach-os.be/uitschrijven#{token}",
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        await SendAsync(email, "", "Je staat op de CoachOS-wachtlijst", html, ct, privateDelivery: true);
    }

    public async Task SendWebsiteContactNotificationAsync(
        string toEmail, WebsiteContactNotification notification, CancellationToken ct = default)
    {
        // Renderer HTML-encodeert elke token: de inhoud komt van een publiek formulier.
        string html = renderer.Render("website-contact-notification", new Dictionary<string, string>
        {
            ["name"] = notification.Name,
            ["email"] = notification.Email,
            ["organization"] = notification.Organization ?? "-",
            ["message"] = notification.Message,
            ["receivedAt"] = notification.ReceivedAtUtc.ToString("dd/MM/yyyy HH:mm", System.Globalization.CultureInfo.InvariantCulture),
        });
        // Onderwerp zonder persoonsgegevens: het verschijnt in de verzendlog.
        await SendAsync(toEmail, "CoachOS", "Nieuw contactbericht via coach-os.be", html, ct);
    }

    public async Task SendTrainerInviteAsync(
        string toEmail, string firstName, string inviteUrl, CancellationToken ct = default)
    {
        var html = renderer.Render("trainer-invite", new Dictionary<string, string>
        {
            ["firstName"] = firstName,
            ["organizationName"] = "CoachOS",
            ["inviteUrl"] = inviteUrl,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        await SendAsync(toEmail, firstName,
            $"Je bent uitgenodigd als trainer bij CoachOS", html, ct);
    }

    public async Task SendAdminInviteAsync(
        string toEmail, string firstName, string organizationName, string inviteUrl, CancellationToken ct = default)
    {
        var html = renderer.Render("admin-invite", new Dictionary<string, string>
        {
            ["firstName"] = firstName,
            ["organizationName"] = organizationName,
            ["inviteUrl"] = inviteUrl,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        await SendAsync(toEmail, firstName,
            $"Je bent uitgenodigd als beheerder van {organizationName}", html, ct);
    }

    /// <summary>
    /// "Ingeschreven: A, B, C"-regel voor een gedeeld contactadres. Leeg bij één
    /// deelnemer, zodat de contactpersoon bij een groep ziet wie er onder valt.
    /// </summary>
    private static string ParticipantsLine(IReadOnlyList<string>? names, string label)
        => names is { Count: > 1 } ? $"{label}: {string.Join(", ", names)}" : string.Empty;

    public async Task SendEnrollmentConfirmationAsync(
        string studentEmail, string studentName, string seriesName,
        IReadOnlyList<string>? participantNames = null, CancellationToken ct = default)
    {
        var html = renderer.Render("enrollment-confirmation", WithClubContact(new Dictionary<string, string>
        {
            ["studentName"] = studentName,
            ["seriesName"] = seriesName,
            ["participantsLine"] = ParticipantsLine(participantNames, "Ingeschreven"),
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }, "Vragen? Neem contact op met je trainer of club."));
        await SendAsync(studentEmail, studentName,
            $"Inschrijving bevestigd: {seriesName}", html, ct, clubReply: true);
    }

    public async Task SendGroupMemberAddedAsync(
        string studentEmail, string studentName, string seriesName, string groupName,
        CancellationToken ct = default)
    {
        var html = renderer.Render("group-member-added", WithClubContact(new Dictionary<string, string>
        {
            ["studentName"] = studentName,
            ["seriesName"] = seriesName,
            ["groupName"] = groupName,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }, "Vragen? Neem contact op met je trainer of club."));
        await SendAsync(studentEmail, studentName,
            $"Toegevoegd aan {groupName}: {seriesName}", html, ct, clubReply: true);
    }

    public async Task SendEnrollmentPendingCashAsync(
        string studentEmail, string studentName, string seriesName, decimal amount,
        IReadOnlyList<string>? participantNames = null, CancellationToken ct = default)
    {
        string html = renderer.Render("enrollment-pending-cash", WithClubContact(new Dictionary<string, string>
        {
            ["studentName"] = studentName,
            ["seriesName"] = seriesName,
            ["amount"] = $"€ {amount.ToString("0.00", System.Globalization.CultureInfo.GetCultureInfo("nl-BE"))}",
            ["participantsLine"] = ParticipantsLine(participantNames, "Ingeschreven"),
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }, "Vragen? Neem contact op met je trainer of club."));
        await SendAsync(studentEmail, studentName,
            $"Plek gereserveerd: {seriesName}", html, ct, clubReply: true);
    }

    public async Task SendScheduleConfirmationAsync(
        string studentEmail, string studentName, string seriesName,
        int dayOfWeek, string startTime, string endTime, string? courtName,
        string confirmationUrl, IReadOnlyList<string>? participantNames = null,
        CancellationToken ct = default)
    {
        // dayOfWeek arriveert in EU-conventie (0 = maandag, 6 = zondag) vanuit
        // WeeklyTemplateEntry. DaysNl is .NET-conventie (0 = zondag). Converteren
        // voor we indexeren — anders krijgt dinsdag bv. "maandag" in de mail.
        int safeEu = Math.Clamp(dayOfWeek, 0, 6);
        int netIndex = (safeEu + 1) % 7;
        var dayName = DaysNl[netIndex];
        var courtLine = string.IsNullOrWhiteSpace(courtName) ? string.Empty : $"Baan: {courtName}";

        var html = renderer.Render("schedule-confirmation", WithClubContact(new Dictionary<string, string>
        {
            ["studentName"] = studentName,
            ["seriesName"] = seriesName,
            ["dayName"] = dayName,
            ["startTime"] = startTime,
            ["endTime"] = endTime,
            ["courtLine"] = courtLine,
            ["participantsLine"] = ParticipantsLine(participantNames, "Deze les is voor"),
            ["confirmationUrl"] = confirmationUrl,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }));
        await SendAsync(studentEmail, studentName,
            $"Bevestig je lesmoment: {seriesName}", html, ct, clubReply: true);
    }

    public async Task SendScheduleConfirmationBundleAsync(
        string contactEmail, string seriesName,
        IReadOnlyList<ScheduleConfirmationItem> items, CancellationToken ct = default)
    {
        var blocks = new StringBuilder();
        foreach (ScheduleConfirmationItem item in items)
        {
            int safeEu = Math.Clamp(item.DayOfWeek, 0, 6);
            string dayName = DaysNl[(safeEu + 1) % 7];
            string courtLine = string.IsNullOrWhiteSpace(item.CourtName)
                ? string.Empty
                : $"Baan: {WebUtility.HtmlEncode(item.CourtName)}";

            // Handmatig encoderen: dit blok gaat als raw: token de renderer in,
            // dus de automatische encoding van Render() slaat het over.
            blocks.Append($"""
                <div style="background:#FAFAF8;border-left:4px solid #D0FF14;border-radius:8px;padding:16px 20px;margin:16px 0">
                  <div style="font-size:14px;font-weight:600;color:#111827">{WebUtility.HtmlEncode(item.ParticipantName)}</div>
                  <div style="font-size:14px;color:#111827;padding-top:4px">{dayName} {WebUtility.HtmlEncode(item.StartTime)} — {WebUtility.HtmlEncode(item.EndTime)}</div>
                  <div style="font-size:13px;color:#6b7280;padding-top:4px">{courtLine}</div>
                  <a href="{WebUtility.HtmlEncode(item.ConfirmationUrl)}" style="display:inline-block;margin-top:12px;background:#2D5016;color:#FFFFFF;border-radius:8px;font-weight:600;font-size:14px;padding:10px 20px;text-decoration:none">Bevestigen of wijzigen</a>
                </div>
                """);
        }

        string names = string.Join(", ", items.Select(i => i.ParticipantName));

        var html = renderer.Render("schedule-confirmation-multi", WithClubContact(new Dictionary<string, string>
        {
            ["seriesName"] = seriesName,
            ["participantNames"] = names,
            ["raw:participantBlocks"] = blocks.ToString(),
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }));

        await SendAsync(contactEmail, names,
            $"Bevestig de lesmomenten voor {names} — {seriesName}", html, ct, clubReply: true);
    }

    public async Task SendScheduleInfoAsync(
        string toEmail, string toName, string seriesName, string groupName,
        int dayOfWeek, string startTime, string endTime, string? courtName,
        CancellationToken ct = default)
    {
        // dayOfWeek in EU-conventie (0 = maandag) → DaysNl is .NET-conventie (0 = zondag).
        var dayName = DaysNl[(Math.Clamp(dayOfWeek, 0, 6) + 1) % 7];
        var courtLine = string.IsNullOrWhiteSpace(courtName) ? string.Empty : $"Baan: {courtName}";

        var html = renderer.Render("schedule-info", WithClubContact(new Dictionary<string, string>
        {
            ["studentName"] = toName,
            ["seriesName"] = seriesName,
            ["groupName"] = groupName,
            ["dayName"] = dayName,
            ["startTime"] = startTime,
            ["endTime"] = endTime,
            ["courtLine"] = courtLine,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }, "Klopt er iets niet? Neem dan contact op met je club."));
        await SendAsync(toEmail, toName,
            $"Je lesmoment is ingepland: {seriesName}", html, ct, clubReply: true);
    }

    public async Task SendAssignmentMovedAsync(
        string toEmail, string toName, string seriesName,
        int oldDayOfWeek, string oldStartTime, string oldEndTime,
        int newDayOfWeek, string newStartTime, string newEndTime, string? newCourtName,
        IReadOnlyList<string>? participantNames = null, CancellationToken ct = default)
    {
        // dayOfWeek in EU-conventie (0 = maandag) → DaysNl is .NET-conventie (0 = zondag).
        string OldDay() => DaysNl[(Math.Clamp(oldDayOfWeek, 0, 6) + 1) % 7];
        string NewDay() => DaysNl[(Math.Clamp(newDayOfWeek, 0, 6) + 1) % 7];
        var courtLine = string.IsNullOrWhiteSpace(newCourtName) ? string.Empty : $"Baan: {newCourtName}";

        var html = renderer.Render("assignment-moved", WithClubContact(new Dictionary<string, string>
        {
            ["studentName"] = toName,
            ["seriesName"] = seriesName,
            ["oldMoment"] = $"{OldDay()} {oldStartTime} — {oldEndTime}",
            ["newMoment"] = $"{NewDay()} {newStartTime} — {newEndTime}",
            ["courtLine"] = courtLine,
            ["participantsLine"] = ParticipantsLine(participantNames, "Deze les is voor"),
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }, "Klopt dit nieuwe moment niet voor jou? Neem dan contact op met je club."));
        await SendAsync(toEmail, toName,
            $"Je lesmoment is verplaatst: {seriesName}", html, ct, clubReply: true);
    }

    public async Task SendStudentMagicLinkAsync(
        string toEmail, string magicLinkUrl, CancellationToken ct = default)
    {
        var html = renderer.Render("student-magic-link", new Dictionary<string, string>
        {
            ["magicLinkUrl"] = magicLinkUrl,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        await SendAsync(toEmail, toEmail, "Je inloglink voor CoachOS", html, ct);
    }

    public async Task SendEnrollmentNotificationToTrainerAsync(
        string trainerEmail, string trainerName,
        string studentName, string studentEmail, string seriesName,
        List<(string FieldLabel, string Value)> responses,
        CancellationToken ct = default)
    {
        string responsesLabel;
        string responsesHtml;
        if (responses.Count > 0)
        {
            responsesLabel = "Antwoorden formulier";
            // Elke waarde HTML-encoden: FieldLabel en Value zijn student-invoer en kunnen
            // anders HTML/script bevatten dat in de trainer-inbox gerenderd wordt.
            var rows = string.Join("",
                responses.Select(r =>
                    $"<div style=\"padding:8px 0;border-bottom:1px solid #f3f4f6\">" +
                    $"<span style=\"color:#6b7280;display:inline-block;width:40%\">{WebUtility.HtmlEncode(r.FieldLabel)}</span>" +
                    $"<span style=\"color:#111827\">{WebUtility.HtmlEncode(r.Value)}</span></div>"));
            responsesHtml = rows;
        }
        else
        {
            responsesLabel = string.Empty;
            responsesHtml = string.Empty;
        }

        // responsesHtml is door ons zelf gebouwde HTML (reeds geëncodeerde waarden) →
        // gebruik "raw:" prefix zodat de renderer niet nogmaals encodeert.
        var html = renderer.Render("enrollment-notification-trainer", new Dictionary<string, string>
        {
            ["trainerName"] = trainerName,
            ["studentName"] = studentName,
            ["studentEmail"] = studentEmail,
            ["seriesName"] = seriesName,
            ["responsesLabel"] = responsesLabel,
            ["raw:responsesHtml"] = responsesHtml,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        await SendAsync(trainerEmail, trainerName,
            $"Nieuwe inschrijving: {studentName} voor {seriesName}", html, ct);
    }

    public async Task SendLessonCancellationAsync(
        string studentEmail, string studentName, string seriesName,
        DateOnly lessonDate, TimeOnly startTime, string? cancellationReason,
        CancellationToken ct = default)
    {
        string dayName = DaysNl[(int)lessonDate.DayOfWeek];
        string dateText = lessonDate.ToString("dd/MM/yyyy");
        string reasonBlock = string.IsNullOrWhiteSpace(cancellationReason)
            ? string.Empty
            : $"<em>Reden: {WebUtility.HtmlEncode(cancellationReason)}</em>";

        string html = renderer.Render("lesson-cancellation", WithClubContact(new Dictionary<string, string>
        {
            ["studentName"] = studentName,
            ["seriesName"] = seriesName,
            ["dayName"] = dayName,
            ["dateText"] = dateText,
            ["startTime"] = startTime.ToString("HH:mm"),
            ["raw:reasonBlock"] = reasonBlock,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }, "Neem contact op met je trainer of club voor meer informatie of om een inhaalles in te plannen."));
        await SendAsync(studentEmail, studentName,
            $"Lesannulatie: {seriesName} op {dateText}", html, ct, clubReply: true);
    }

    public async Task SendLessonRescheduledAsync(
        string toEmail, string toName, string? seriesName,
        DateOnly oldDate, TimeOnly oldStartTime,
        DateOnly newDate, TimeOnly newStartTime, TimeOnly newEndTime,
        string? courtName, string? reason,
        CancellationToken ct = default)
    {
        string oldDayName = DaysNl[(int)oldDate.DayOfWeek];
        string newDayName = DaysNl[(int)newDate.DayOfWeek];
        string oldDateText = oldDate.ToString("dd/MM/yyyy");
        string newDateText = newDate.ToString("dd/MM/yyyy");
        string lessonLabel = string.IsNullOrWhiteSpace(seriesName) ? "Je les" : seriesName!;
        string courtLine = string.IsNullOrWhiteSpace(courtName) ? string.Empty : $"Baan: {courtName}";
        string reasonBlock = string.IsNullOrWhiteSpace(reason)
            ? string.Empty
            : $"<em>Reden: {WebUtility.HtmlEncode(reason)}</em>";

        string html = renderer.Render("lesson-rescheduled", WithClubContact(new Dictionary<string, string>
        {
            ["recipientName"] = toName,
            ["lessonLabel"] = lessonLabel,
            ["oldDayName"] = oldDayName,
            ["oldDateText"] = oldDateText,
            ["oldStartTime"] = oldStartTime.ToString("HH:mm"),
            ["newDayName"] = newDayName,
            ["newDateText"] = newDateText,
            ["newStartTime"] = newStartTime.ToString("HH:mm"),
            ["newEndTime"] = newEndTime.ToString("HH:mm"),
            ["courtLine"] = courtLine,
            ["raw:reasonBlock"] = reasonBlock,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }, "Noteer de nieuwe datum in je agenda. Heb je vragen, neem contact op met je trainer of club."));
        await SendAsync(toEmail, toName,
            $"Lesmoment verplaatst naar {newDateText}", html, ct, clubReply: true);
    }

    public async Task SendStandaloneLessonInvitationAsync(
        string toEmail,
        string? firstName,
        DateOnly date,
        TimeOnly startTime,
        TimeOnly endTime,
        string? courtName,
        string? levelText,
        string? notes,
        string invitationUrl,
        CancellationToken ct = default)
    {
        string greetingName = string.IsNullOrWhiteSpace(firstName) ? string.Empty : $" {firstName}";
        string dayName = DaysNl[(int)date.DayOfWeek];
        string dateText = date.ToString("dd/MM/yyyy");
        string courtSuffix = string.IsNullOrWhiteSpace(courtName) ? string.Empty : $" · Baan: {courtName}";
        string levelLine = string.IsNullOrWhiteSpace(levelText) ? string.Empty : $"Niveau: {levelText}";
        string notesLine = string.IsNullOrWhiteSpace(notes) ? string.Empty : notes!;
        string toName = string.IsNullOrWhiteSpace(firstName) ? toEmail : firstName!;

        string html = renderer.Render("standalone-lesson-invitation", WithClubContact(new Dictionary<string, string>
        {
            ["greetingName"] = greetingName,
            ["dayName"] = dayName,
            ["dateText"] = dateText,
            ["startTime"] = startTime.ToString("HH:mm"),
            ["endTime"] = endTime.ToString("HH:mm"),
            ["courtSuffix"] = courtSuffix,
            ["levelLine"] = levelLine,
            ["notesLine"] = notesLine,
            ["invitationUrl"] = invitationUrl,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }));

        await SendAsync(toEmail, toName,
            $"Uitnodiging tennisles op {dateText}", html, ct, clubReply: true);
    }

    public async Task SendAccountEmailChangeAsync(
        string toEmail, string firstName, string confirmationUrl, CancellationToken ct = default)
    {
        string html = renderer.Render("account-email-change", new Dictionary<string, string>
        {
            ["firstName"] = firstName,
            ["confirmationUrl"] = confirmationUrl,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        await SendAsync(toEmail, firstName, "Bevestig je nieuwe e-mailadres — CoachOS", html, ct);
    }

    public async Task SendAccountEmailChangedNoticeAsync(
        string toEmail, string firstName, string newEmail, CancellationToken ct = default)
    {
        var html = renderer.Render("account-email-changed", new Dictionary<string, string>
        {
            ["firstName"] = firstName,
            ["newEmail"] = newEmail,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        await SendAsync(toEmail, firstName, "Je e-mailadres is gewijzigd — CoachOS", html, ct);
    }

    public async Task SendPasswordResetAsync(
        string toEmail, string firstName, string resetUrl, CancellationToken ct = default)
    {
        var html = renderer.Render("password-reset", new Dictionary<string, string>
        {
            ["firstName"] = firstName,
            ["resetUrl"] = resetUrl,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        await SendAsync(toEmail, firstName, "Wachtwoord opnieuw instellen — CoachOS", html, ct);
    }

    public async Task SendCampEnrollmentPaymentLinkAsync(
        string participantEmail, string participantName, string campName,
        DateOnly startDate, DateOnly endDate, string checkoutUrl, CancellationToken ct = default)
    {
        string period = $"{startDate:dd/MM/yyyy} tot {endDate:dd/MM/yyyy}";
        string html = renderer.Render("camp-enrollment-payment", WithClubContact(new Dictionary<string, string>
        {
            ["participantName"] = participantName,
            ["campName"] = campName,
            ["period"] = period,
            ["checkoutUrl"] = checkoutUrl,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }, "Vragen? Neem contact op met je club."));
        await SendAsync(participantEmail, participantName,
            $"Inschrijving ontvangen: {campName}", html, ct, clubReply: true);
    }

    public async Task SendCampEnrollmentConfirmedAsync(
        string participantEmail, string participantName, string campName,
        DateOnly startDate, DateOnly endDate, string? daysSummary = null, decimal? totalAmount = null,
        CancellationToken ct = default)
    {
        string period = $"{startDate:dd/MM/yyyy} tot {endDate:dd/MM/yyyy}";
        string html = renderer.Render("camp-enrollment-confirmed", WithClubContact(new Dictionary<string, string>
        {
            ["participantName"] = participantName,
            ["campName"] = campName,
            ["period"] = period,
            ["daysLine"] = string.IsNullOrWhiteSpace(daysSummary) ? string.Empty : $"Dagen: {daysSummary}",
            ["amountLine"] = totalAmount is > 0
                ? $"Bedrag: €{totalAmount.Value.ToString("0.00", CultureInfo.GetCultureInfo("nl-BE"))}"
                : string.Empty,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }, "Vragen? Neem contact op met je club."));
        await SendAsync(participantEmail, participantName,
            $"Inschrijving bevestigd: {campName}", html, ct, clubReply: true);
    }

    public async Task SendCampCancellationAsync(
        string participantEmail, string participantName, string campName,
        DateOnly startDate, DateOnly endDate, bool campCancelled, string? reason,
        CancellationToken ct = default)
    {
        string camp = $"<strong style=\"color:#111827\">{WebUtility.HtmlEncode(campName)}</strong>";
        string message = campCancelled
            ? $"helaas gaat {camp} niet door. Het kamp is geannuleerd en je inschrijving vervalt."
            : $"Je inschrijving voor {camp} is geannuleerd.";
        string reasonBlock = string.IsNullOrWhiteSpace(reason)
            ? string.Empty
            : $"<em>Reden: {WebUtility.HtmlEncode(reason)}</em>";

        string html = renderer.Render("camp-cancellation", WithClubContact(new Dictionary<string, string>
        {
            ["participantName"] = participantName,
            ["campName"] = campName,
            ["heading"] = campCancelled ? "Het kamp gaat niet door" : "Je inschrijving is geannuleerd",
            ["raw:message"] = message,
            ["raw:reasonBlock"] = reasonBlock,
            ["period"] = $"{startDate:dd/MM/yyyy} tot {endDate:dd/MM/yyyy}",
            ["year"] = DateTime.UtcNow.Year.ToString(),
        }, "Vragen? Neem contact op met je club."));
        string subject = campCancelled ? $"Kamp geannuleerd: {campName}" : $"Inschrijving geannuleerd: {campName}";
        await SendAsync(participantEmail, participantName, subject, html, ct, clubReply: true);
    }

    public async Task SendEmailVerificationAsync(
        string toEmail, string firstName, string code, CancellationToken ct = default)
    {
        string html = renderer.Render("email-verification", new Dictionary<string, string>
        {
            ["firstName"] = firstName,
            ["code"] = code,
            ["validMinutes"] = ((int)Application.Auth.EmailVerificationCodes.Lifetime.TotalMinutes).ToString(),
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        // Bewust géén code in het onderwerp: SendAsync logt elk onderwerp.
        await SendAsync(toEmail, firstName, "Je verificatiecode voor CoachOS", html, ct);
    }

    public async Task SendTrialReminderAsync(
        string toEmail, string organizationName, int daysRemaining, DateOnly trialEndsAt,
        string appUrl, CancellationToken ct = default)
    {
        (string subject, string heading, string body) = daysRemaining switch
        {
            // Vertrekt op de laatste proefdag, of later als de job een tijd stillag — de tekst
            // noemt daarom de einddatum in plaats van "vandaag" of "voorbij".
            <= 0 => (
                "Je gratis proef van CoachOS loopt af",
                "Je proefperiode loopt af",
                $"Je gratis proef eindigt op {trialEndsAt:dd/MM/yyyy}. Kies een abonnement om CoachOS verder te gebruiken; je account en al je gegevens blijven gewoon bewaard."),
            1 => (
                "Nog 1 dag in je gratis proef van CoachOS",
                "Nog 1 dag proef",
                $"Je gratis proef loopt nog tot en met {trialEndsAt:dd/MM/yyyy}. Kies nu al een abonnement: je betaalde periode start pas na je proef, dus je verliest geen gratis dagen."),
            _ => (
                $"Nog {daysRemaining} dagen in je gratis proef van CoachOS",
                $"Nog {daysRemaining} dagen proef",
                $"Je gratis proef loopt nog tot en met {trialEndsAt:dd/MM/yyyy}. Kies nu al een abonnement: je betaalde periode start pas na je proef, dus je verliest geen gratis dagen."),
        };

        string html = renderer.Render("trial-reminder", new Dictionary<string, string>
        {
            ["organizationName"] = organizationName,
            ["heading"] = heading,
            ["body"] = body,
            ["appUrl"] = $"{appUrl.TrimEnd('/')}/dashboard/settings/subscription",
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        await SendAsync(toEmail, organizationName, subject, html, ct);
    }

    public async Task SendOrganizationDeletionNoticeAsync(
        string toEmail, string organizationName, DateOnly deletionDate, bool finalNotice,
        string exportUrl, CancellationToken ct = default)
    {
        string date = deletionDate.ToString("dd/MM/yyyy");
        string subject = finalNotice
            ? $"Laatste herinnering: je CoachOS-gegevens worden verwijderd op {date}"
            : $"Je CoachOS-gegevens worden verwijderd op {date}";

        string html = renderer.Render("organization-deletion-notice", new Dictionary<string, string>
        {
            ["organizationName"] = organizationName,
            ["heading"] = $"Je gegevens worden verwijderd op {date}",
            ["deletionDate"] = date,
            ["exportUrl"] = exportUrl,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        await SendAsync(toEmail, organizationName, subject, html, ct);
    }

    public async Task SendOrganizationDeletionCancelledAsync(
        string toEmail, string organizationName, CancellationToken ct = default)
    {
        string html = renderer.Render("organization-deletion-cancelled", new Dictionary<string, string>
        {
            ["organizationName"] = organizationName,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        await SendAsync(toEmail, organizationName, "Je CoachOS-gegevens worden niet verwijderd", html, ct);
    }

    public Task SendSubscriptionStartedAsync(
        string toEmail, string organizationName, string planName, string intervalLabel,
        decimal amountInclVat, DateOnly periodStart, bool bankTransfer, DateOnly? dueDate,
        string manageUrl, decimal? renewalAmountInclVat, CancellationToken ct = default)
        => SendBillingNoticeAsync(toEmail, organizationName,
            BillingEmails.SubscriptionStarted(planName, intervalLabel, amountInclVat, periodStart, bankTransfer, dueDate,
                renewalAmountInclVat),
            manageUrl, ct);

    public Task SendSubscriptionPaymentFailedAsync(
        string toEmail, string organizationName, decimal amountInclVat, string paymentUrl,
        CancellationToken ct = default)
        => SendBillingNoticeAsync(toEmail, organizationName, BillingEmails.PaymentFailed(amountInclVat), paymentUrl, ct);

    public Task SendSubscriptionInvitationAsync(
        string toEmail, string organizationName, string subscribeUrl, CancellationToken ct = default)
        => SendBillingNoticeAsync(toEmail, organizationName, BillingEmails.Invitation(), subscribeUrl, ct);

    public Task SendBillingSuperAdminNoticeAsync(
        string toEmail, string subject, string body, string? link, CancellationToken ct = default)
        => SendBillingNoticeAsync(toEmail, "superadmin",
            new BillingEmailContent($"[CoachOS facturatie] {subject}", subject, body, "Openen"),
            link ?? "https://app.coach-os.be/super-admin", ct);

    private async Task SendBillingNoticeAsync(
        string toEmail, string organizationName, BillingEmailContent content, string buttonUrl, CancellationToken ct)
    {
        string html = renderer.Render("billing-notice", new Dictionary<string, string>
        {
            ["organizationName"] = organizationName,
            ["heading"] = content.Heading,
            ["body"] = content.Body,
            ["buttonLabel"] = content.ButtonLabel,
            ["buttonUrl"] = buttonUrl,
            ["year"] = DateTime.UtcNow.Year.ToString(),
        });
        await SendAsync(toEmail, organizationName, content.Subject, html, ct);
    }

    // ── Core send method (reused by all email types) ──────────────────────────

    /// <summary>
    /// Bouwt de MIME-structuur: multipart/alternative met eerst text/plain en als
    /// laatste de HTML. Omdat de HTML-view LinkedResources heeft, maakt System.Net.Mail
    /// daar zelf een multipart/related (HTML + cid-logo) van.
    /// </summary>
    internal MailMessage BuildMessage(
        string toEmail, string toName, string subject, string htmlBody, string? replyTo = null)
    {
        MailMessage message = new()
        {
            From = new MailAddress(_options.FromAddress, _options.FromName),
            Subject = subject,
        };

        message.To.Add(new MailAddress(toEmail, toName));
        if (replyTo is not null)
            message.ReplyToList.Add(new MailAddress(replyTo));

        // Platte-tekstvariant tegen MIME_HTML_ONLY. Volgorde telt: in
        // multipart/alternative staat de eenvoudigste variant eerst, de HTML laatst.
        AlternateView plainView = AlternateView.CreateAlternateViewFromString(
            HtmlToPlainText.Convert(htmlBody), Encoding.UTF8, MediaTypeNames.Text.Plain);
        plainView.TransferEncoding = TransferEncoding.QuotedPrintable;
        message.AlternateViews.Add(plainView);

        // HTML als AlternateView zodat we het logo als inline (cid) resource kunnen
        // koppelen; message.Body/IsBodyHtml vervalt daarmee.
        AlternateView htmlView = AlternateView.CreateAlternateViewFromString(
            htmlBody, Encoding.UTF8, MediaTypeNames.Text.Html);
        if (LogoBytes.Length > 0)
        {
            LinkedResource logo = new(new MemoryStream(LogoBytes), new ContentType(MediaTypeNames.Image.Png))
            {
                ContentId = LogoContentId,
                TransferEncoding = TransferEncoding.Base64,
            };
            htmlView.LinkedResources.Add(logo);
        }
        message.AlternateViews.Add(htmlView);

        return message;
    }

    private async Task SendAsync(
        string toEmail, string toName, string subject, string htmlBody,
        CancellationToken ct = default, bool privateDelivery = false, bool clubReply = false)
    {
        using SmtpClient smtp = new(_options.SmtpHost, _options.SmtpPort)
        {
            EnableSsl = _options.EnableSsl,
            Credentials = new NetworkCredential(_options.Username, _options.Password),
            DeliveryMethod = SmtpDeliveryMethod.Network
        };

        using MailMessage message = BuildMessage(
            toEmail, toName, subject, htmlBody, clubReply ? ClubReplyTo : null);

        try
        {
            await smtp.SendMailAsync(message, ct);
            if (!privateDelivery)
                logger.LogInformation("E-mail verstuurd naar {Email} — onderwerp: {Subject}", toEmail, subject);
        }
        catch (SmtpException ex)
        {
            if (!privateDelivery)
                logger.LogError(ex, "Versturen mislukt naar {Email} — {Message}", toEmail, ex.Message);
            throw;
        }
    }
}

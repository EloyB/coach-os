using CoachOS.Application.Common;
using CoachOS.Application.Planning;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Common;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Models;

namespace CoachOS.Application.Enrollments.Submit;

/// <summary>Eén voorwaarde voor een publieke inschrijving. Puur: geen database, geen klok.</summary>
internal interface ISubmissionRule
{
    /// <summary>De fout als de inschrijving niet mag, anders null.</summary>
    Error? Check(Submission submission);
}

internal static class SubmissionRules
{
    /// <summary>
    /// De volgorde is de voorrang tussen fouten: de deelnemer ziet de eerste die faalt.
    /// Een nieuwe regel is een klasse hieronder plus een plek in deze lijst.
    /// </summary>
    public static readonly IReadOnlyList<ISubmissionRule> All =
    [
        new FormResponsesRule(),
        new MemberFormResponsesRule(),
        new EnrollmentModeRule(),
        new PriceOptionRule(),
        new AgeLimitRule(),
        new SlotAgeRule(),
        new MinimumAvailableSlotsRule(),
        new MaxGroupSizeRule(),
    ];

    public static Error? FirstViolation(Submission submission)
        => All.Select(rule => rule.Check(submission)).FirstOrDefault(error => error is not null);
}

/// <summary>De antwoorden passen bij de velden van het formulier: verplichte ingevuld, geen onbekende.</summary>
internal sealed class FormResponsesRule : ISubmissionRule
{
    // Enkel de antwoorden van de leider: groepsleden sturen er vandaag geen mee (#411).
    public Error? Check(Submission submission)
        => submission.Form is null
            ? null
            : FormResponseValidator.Validate(
                submission.Form.Fields.Select(f => (f.Id, f.IsRequired, f.Label)),
                submission.Leader.Responses.Select(r => (r.FormFieldId, r.Value)));
}

/// <summary>
/// Elk groepslid beantwoordt dezelfde vragen als de leider (zelfde verplicht-regels, #411). Ook zonder formulier,
/// zodat een antwoord op een veld dat niet bestaat een nette fout geeft in plaats van een opslagfout. Bij een
/// solo-aanvraag zijn er geen leden en valt er niets te toetsen.
/// </summary>
internal sealed class MemberFormResponsesRule : ISubmissionRule
{
    public Error? Check(Submission submission)
    {
        // Algemene vragen (één keer per inschrijving) beantwoordt enkel de leider: een lid dat er een beantwoordt, krijgt
        // dezelfde fout als bij een onbekend veld.
        var fields = (submission.Form?.Fields ?? [])
            .Where(f => f.Scope == FormFieldScope.PerParticipant)
            .Select(f => (f.Id, f.IsRequired, f.Label)).ToList();

        foreach (var member in submission.Members)
        {
            var error = FormResponseValidator.Validate(fields, member.Responses.Select(r => (r.FormFieldId, r.Value)));
            if (error is not null)
                return new Error(error.Code, $"{member.Name}: {error.Message}");
        }

        return null;
    }
}

/// <summary>De admin bepaalt per reeks of solo, groep of beide toegelaten zijn.</summary>
internal sealed class EnrollmentModeRule : ISubmissionRule
{
    public Error? Check(Submission submission)
    {
        if (submission.IsGroupRequest && !submission.Series.AllowGroupEnrollment)
            return new Error(ErrorCodes.Validation, "Inschrijven in groep is niet mogelijk voor deze lessenreeks.");
        if (!submission.IsGroupRequest && !submission.Series.AllowSoloEnrollment)
            return new Error(ErrorCodes.Validation, "Solo inschrijven is niet mogelijk voor deze lessenreeks.");
        return null;
    }
}

/// <summary>
/// Elke gekozen prijsoptie is er een van deze reeks en is publiek, en zodra iemand er een heeft, heeft iedereen er
/// een: anders is de groepsprijs niet te berekenen.
/// </summary>
internal sealed class PriceOptionRule : ISubmissionRule
{
    public Error? Check(Submission submission)
    {
        var chosen = submission.Participants.Select(p => p.PriceOptionId).ToList();
        if (chosen.All(id => id is null))
            return null;

        return chosen.All(id => submission.Series.Prices.Any(p => p.Id == id && p.IsPublic))
            ? null
            : new Error(ErrorCodes.Validation, "Geselecteerde prijsoptie is niet geldig voor deze lessenreeks.");
    }
}

/// <summary>Elke deelnemer valt op de startdatum binnen de leeftijdsgrens van de reeks.</summary>
internal sealed class AgeLimitRule : ISubmissionRule
{
    public Error? Check(Submission submission)
        => EnrollmentAgeRules.CheckSeriesAgeLimit(
            submission.Series, submission.Participants.Select(p => (p.Name, p.DateOfBirth)));
}

/// <summary>Het hele slot is voor een bepaalde leeftijd: iedereen in de inschrijving moet erin passen (#418).</summary>
internal static class SlotAgeEligibility
{
    public static bool FitsEveryone(Submission submission, WeeklyTemplateEntry slot)
        => submission.Participants.All(p =>
            SlotAgeChecks.Fits(slot, SlotAgeChecks.ParseDateOfBirth(p.DateOfBirth), submission.Series.StartDate));
}

/// <summary>
/// Een tijdvak waarvoor iemand in de inschrijving te jong of te oud is, kan niet als "beschikbaar" of "voorkeur" gekozen
/// worden. Dat blokkeert de pagina niet: die toont zulke tijdvakken grijs.
/// </summary>
internal sealed class SlotAgeRule : ISubmissionRule
{
    public Error? Check(Submission submission)
    {
        Dictionary<Guid, WeeklyTemplateEntry> slots = submission.Series.WeeklyTemplate.ToDictionary(s => s.Id);

        foreach (var preference in submission.Request.TimeSlotPreferences ?? [])
        {
            bool wanted = preference.Preference == (int)SlotPreference.Available
                          || preference.Preference == (int)SlotPreference.Preferred;
            if (!wanted || !slots.TryGetValue(preference.WeeklyTemplateEntryId, out WeeklyTemplateEntry? slot)) continue;

            Error? error = SlotAgeChecks.Check(
                slot,
                submission.Participants.Select(p => (p.Name, SlotAgeChecks.ParseDateOfBirth(p.DateOfBirth))),
                submission.Series.StartDate);
            if (error is not null) return error;
        }

        return null;
    }
}

/// <summary>
/// Minimum aantal tijdvakken waarop de deelnemer kan. Enkel unieke weekslots van deze reeks met voorkeur
/// Beschikbaar of Voorkeur tellen mee. De eis is begrensd door het aantal weekslots (zonder weekslots geen eis).
/// Alleen voor de publieke inschrijving; handmatige inschrijvingen door de admin zijn vrijgesteld.
/// </summary>
internal sealed class MinimumAvailableSlotsRule : ISubmissionRule
{
    public Error? Check(Submission submission)
    {
        var series = submission.Series;
        if (series.WeeklyTemplate.Count == 0)
            return null;

        // Tijdvakken waar iemand door de leeftijd niet in past tellen niet mee: de eis kan nooit hoger zijn dan wat
        // er voor deze inschrijving te kiezen valt, anders komt iemand niet meer verder.
        var eligibleCount = series.WeeklyTemplate.Count(s => SlotAgeEligibility.FitsEveryone(submission, s));
        var required = Math.Min(series.MinimumAvailableSlots, eligibleCount);
        var seriesSlotIds = series.WeeklyTemplate.Where(s => SlotAgeEligibility.FitsEveryone(submission, s)).Select(w => w.Id).ToHashSet();
        var available = (submission.Request.TimeSlotPreferences ?? [])
            .Where(p => (p.Preference == (int)SlotPreference.Available || p.Preference == (int)SlotPreference.Preferred)
                        && seriesSlotIds.Contains(p.WeeklyTemplateEntryId))
            .Select(p => p.WeeklyTemplateEntryId)
            .Distinct()
            .Count();

        return available >= required
            ? null
            : new Error(ErrorCodes.Validation,
                $"Kies minstens {required} tijdvak{(required == 1 ? "" : "ken")} waarop je kunt.");
    }
}

/// <summary>Het gekozen maximum aantal personen per tijdslot: tussen de eigen groepsgrootte en wat de reeks toelaat.</summary>
internal sealed class MaxGroupSizeRule : ISubmissionRule
{
    public Error? Check(Submission submission)
        => GroupSizeRules.Validate(
            Submission.ResolveMaxGroupSize(submission.Request),
            submission.Participants.Count,
            GroupSizeRules.SeriesMax(submission.Series.WeeklyTemplate.Select(w => w.MaxStudents)));
}

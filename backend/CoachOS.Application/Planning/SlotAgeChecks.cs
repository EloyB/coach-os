using CoachOS.Application.Common;
using CoachOS.Domain.Common;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Models;

namespace CoachOS.Application.Planning;

/// <summary>
/// Past een deelnemer bij de leeftijdsgrenzen van een weekslot? De leeftijd geldt op de startdatum van de reeks.
/// Zonder bruikbare geboortedatum wordt niets geblokkeerd, consistent met de leeftijdsgrens van de reeks.
/// </summary>
internal static class SlotAgeChecks
{
    public static int? AgeOn(DateOnly? dateOfBirth, DateOnly referenceDate)
        => dateOfBirth is DateOnly dob ? ParticipantCategoryResolver.CalculateAge(dob, referenceDate) : null;

    /// <summary>Voor de publieke inschrijving, waar de geboortedatum nog als tekst binnenkomt.</summary>
    public static DateOnly? ParseDateOfBirth(string? dateOfBirth)
        => DateOfBirthRules.TryParse(dateOfBirth, out DateOnly dob) ? dob : null;

    public static bool Fits(WeeklyTemplateEntry slot, DateOnly? dateOfBirth, DateOnly referenceDate)
        => SlotAgeRules.Fits(slot.MinAge, slot.MaxAge, AgeOn(dateOfBirth, referenceDate));

    /// <summary>De eerste deelnemer die niet past, als fout. Voor een groep moet het slot voor elk lid passen.</summary>
    public static Error? Check(
        WeeklyTemplateEntry slot, IEnumerable<(string Name, DateOnly? DateOfBirth)> people, DateOnly referenceDate)
    {
        foreach ((string name, DateOnly? dob) in people)
        {
            int? age = AgeOn(dob, referenceDate);
            if (SlotAgeRules.Fits(slot.MinAge, slot.MaxAge, age)) continue;

            return new Error(ErrorCodes.Validation,
                $"{name} ({age} jaar) past niet bij dit tijdslot, dat is voor {SlotAgeRules.Describe(slot.MinAge, slot.MaxAge)}.");
        }

        return null;
    }

    public static IEnumerable<Enrollment> ParticipantsOf(ScheduleAssignment assignment)
        => assignment.EnrollmentGroup is not null && assignment.EnrollmentGroup.Members.Count > 0
            ? assignment.EnrollmentGroup.Members.Where(m => m.Status != EnrollmentStatus.Cancelled)
            : assignment.Enrollment is not null ? [assignment.Enrollment] : [];
}

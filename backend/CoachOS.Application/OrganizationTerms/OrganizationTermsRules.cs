using CoachOS.Domain.Common;
using CoachOS.Domain.Models;

namespace CoachOS.Application.OrganizationTerms;

public static class OrganizationTermsRules
{
    /// <summary>
    /// Null als de inschrijving door mag. Een verouderde versie wordt geweigerd, zodat niemand
    /// ongemerkt akkoord gaat met iets anders dan wat nu geldt.
    /// </summary>
    public static Error? Check(Guid? activeVersionId, Guid? acceptedVersionId)
    {
        if (activeVersionId is null || activeVersionId == acceptedVersionId) return null;

        return acceptedVersionId is null
            ? new Error(ErrorCodes.Validation, "Je moet akkoord gaan met de algemene voorwaarden.")
            : new Error(ErrorCodes.Conflict,
                "De algemene voorwaarden zijn intussen gewijzigd. Lees ze opnieuw en ga akkoord.");
    }
}

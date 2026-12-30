using CoachOS.Domain.Models;

namespace CoachOS.Application.Camps;

public static class CampErrors
{
    public static readonly Error Cancelled = new(ErrorCodes.Validation, "Dit kamp is geannuleerd.");
}

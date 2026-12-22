using CoachOS.Domain.Models;

namespace CoachOS.Domain.Common;

/// <summary>
/// Regels voor het maximum aantal personen waarmee een deelnemer (of groep) in één tijdslot wil zitten
/// (<c>Enrollment.MaxGroupSize</c>): 1 = solo, 2 = duo, 3 = trio, 4 = groep van vier.
/// </summary>
public static class GroupSizeRules
{
    /// <summary>Hoogste keuze die een deelnemer kan maken.</summary>
    public const int AbsoluteMax = 4;

    /// <summary>
    /// Het maximum zoals de planner het leest. De hoogste keuze (<see cref="AbsoluteMax"/>) betekent "4 of meer":
    /// zonder persoonlijke limiet, zodat een slot groter dan 4 (bv. een groepsles voor 20) toch gevuld kan worden.
    /// Bij een reeks waar geen slot groter is dan 4 maakt dat geen verschil, want de capaciteit van het slot begrenst
    /// dan al. Let op: dit wordt niet apart opgeslagen. Dezelfde waarde 4 leest als "harde 4" zolang alle slots
    /// hoogstens 4 groot zijn, en als "4 of meer" zodra de reeks een groter slot krijgt (en omgekeerd).
    /// </summary>
    public static int Effective(int maxGroupSize)
        => maxGroupSize >= AbsoluteMax ? int.MaxValue : maxGroupSize;

    /// <summary>True als de reeks een slot heeft dat groter is dan <see cref="AbsoluteMax"/>: daar betekent de hoogste keuze "4 of meer".</summary>
    public static bool HasLargeSlots(IEnumerable<int> slotCapacities)
        => slotCapacities.DefaultIfEmpty(0).Max() > AbsoluteMax;

    /// <summary>
    /// Hoogste keuze voor een reeks: de grootste capaciteit van een weekslot, begrensd tot <see cref="AbsoluteMax"/>.
    /// Zonder weekslots (nog) of zonder bruikbare capaciteit is dat <see cref="AbsoluteMax"/>.
    /// </summary>
    public static int SeriesMax(IEnumerable<int> slotCapacities)
    {
        int largest = slotCapacities.DefaultIfEmpty(0).Max();
        return largest < 1 ? AbsoluteMax : Math.Min(AbsoluteMax, largest);
    }

    /// <summary>
    /// Controleert een gekozen maximum. De ondergrens is de eigen groepsgrootte (een groep van 2 kan geen
    /// maximum van 1 kiezen). De bovengrens is het maximum van de reeks, maar nooit lager dan de eigen groep:
    /// een bestaande groep mag niet geblokkeerd worden door een kleiner slot.
    /// </summary>
    public static Error? Validate(int maxGroupSize, int ownSize, int seriesMax)
    {
        if (maxGroupSize < 1 || maxGroupSize > AbsoluteMax)
            return new Error(ErrorCodes.Validation, $"Het maximum aantal personen moet tussen 1 en {AbsoluteMax} liggen.");

        if (maxGroupSize < ownSize)
            return new Error(ErrorCodes.Validation,
                $"Het maximum ({maxGroupSize}) kan niet lager zijn dan de eigen groepsgrootte ({ownSize}).");

        int upper = Math.Max(seriesMax, ownSize);
        if (maxGroupSize > upper)
            return new Error(ErrorCodes.Validation,
                $"Het maximum ({maxGroupSize}) is hoger dan wat deze reeks toelaat ({upper}).");

        return null;
    }
}

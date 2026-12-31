using System.Globalization;
using CoachOS.Domain.Entities;

namespace CoachOS.Application.Camps;

/// <summary>Leesbare samenvatting van de gekozen dagdelen, bv. voor in een mail: "11/01 hele dag; 13/01 voormiddag".</summary>
public static class CampDaySummary
{
    public static string Describe(IEnumerable<CampEnrollmentDay> selection, IEnumerable<CampDay> campDays)
    {
        Dictionary<Guid, CampDay> byId = campDays.ToDictionary(d => d.Id);
        IEnumerable<string> parts = selection
            .Where(s => byId.ContainsKey(s.CampDayId) && (s.Morning || s.Afternoon))
            .OrderBy(s => byId[s.CampDayId].Date)
            .Select(s =>
            {
                string date = byId[s.CampDayId].Date.ToString("dd/MM", CultureInfo.InvariantCulture);
                string part = s.Morning && s.Afternoon ? "hele dag" : s.Morning ? "voormiddag" : "namiddag";
                return $"{date} {part}";
            });
        return string.Join("; ", parts);
    }
}

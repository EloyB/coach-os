using CoachOS.Domain.Common;
using CoachOS.Application.Planning.DTOs;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;

namespace CoachOS.Application.Planning;

/// <summary>
/// Pure-function helpers for assembling a schedule proposal:
/// preference lookup tables, group/solo enrollment units, and conflict detection.
/// Kept separate from PlanningService so the service stays focused on orchestration.
/// </summary>
internal static class PlanningProposalBuilder
{
    public static Dictionary<Guid, Dictionary<Guid, SlotPreference>> BuildPreferencesLookup(
        IEnumerable<TimeSlotPreference> preferences)
        => preferences
            .GroupBy(p => p.EnrollmentId)
            .ToDictionary(
                g => g.Key,
                g => g.ToDictionary(p => p.WeeklyTemplateEntryId, p => p.Preference));

    /// <summary>
    /// Sloten waar iemand niet in past (leeftijdsgrenzen van het slot) worden voor die persoon Unavailable. De planner
    /// ziet dat als elke andere onbeschikbaarheid, ook voor een groep (het slot moet voor elk lid passen).
    /// Geeft een nieuwe lookup terug; de invoer blijft ongewijzigd.
    /// </summary>
    public static Dictionary<Guid, Dictionary<Guid, SlotPreference>> ApplyAgeLimits(
        Dictionary<Guid, Dictionary<Guid, SlotPreference>> prefsByEnrollment,
        IEnumerable<Enrollment> enrollments,
        IReadOnlyCollection<WeeklyTemplateEntry> slots,
        DateOnly referenceDate)
    {
        List<WeeklyTemplateEntry> limited = slots.Where(s => s.MinAge is not null || s.MaxAge is not null).ToList();
        if (limited.Count == 0) return prefsByEnrollment;

        Dictionary<Guid, Dictionary<Guid, SlotPreference>> result = prefsByEnrollment
            .ToDictionary(kv => kv.Key, kv => new Dictionary<Guid, SlotPreference>(kv.Value));

        foreach (Enrollment enrollment in enrollments)
        {
            if (!result.TryGetValue(enrollment.Id, out Dictionary<Guid, SlotPreference>? prefs)) continue;
            foreach (WeeklyTemplateEntry slot in limited)
            {
                if (prefs.ContainsKey(slot.Id) && !SlotAgeChecks.Fits(slot, enrollment.DateOfBirth, referenceDate))
                    prefs[slot.Id] = SlotPreference.Unavailable;
            }
        }

        return result;
    }

    public static (
        List<EnrollmentUnit> units,
        HashSet<Guid> groupedEnrollmentIds)
    BuildUnits(
        IReadOnlyList<Enrollment> activeEnrollments,
        IReadOnlyList<EnrollmentGroup> groups,
        Dictionary<Guid, Dictionary<Guid, SlotPreference>> prefsByEnrollment,
        HashSet<Guid> lockedGroupIds,
        HashSet<Guid> lockedEnrollmentIds)
    {
        var units = new List<EnrollmentUnit>();
        var groupedEnrollmentIds = new HashSet<Guid>();

        foreach (var group in groups)
        {
            var memberEnrollments = activeEnrollments
                .Where(e => e.EnrollmentGroupId == group.Id)
                .ToList();

            if (memberEnrollments.Count == 0) continue;

            // Skip locked groups: they stay where the admin put them.
            if (lockedGroupIds.Contains(group.Id))
            {
                foreach (var e in memberEnrollments)
                    groupedEnrollmentIds.Add(e.Id);
                continue;
            }

            var membersWithPrefs = memberEnrollments
                .Where(e => prefsByEnrollment.ContainsKey(e.Id))
                .ToList();

            Dictionary<Guid, SlotPreference> groupPrefs = membersWithPrefs.Count switch
            {
                0 => new(),
                1 => prefsByEnrollment[membersWithPrefs[0].Id],
                _ => IntersectPreferences(membersWithPrefs.Select(e => prefsByEnrollment[e.Id]).ToList()),
            };

            var leaderEnrollment = memberEnrollments.FirstOrDefault(e => e.Id == group.LeaderEnrollmentId);
            units.Add(new EnrollmentUnit(
                Id: group.Id,
                IsGroup: true,
                GroupId: group.Id,
                EnrollmentIds: memberEnrollments.Select(e => e.Id).ToList(),
                StudentNames: memberEnrollments.Select(e => e.StudentName).ToList(),
                Size: memberEnrollments.Count,
                // Een groep kiest één maximum voor iedereen. Zijn er toch verschillende waarden (bv. een groep die de
                // admin zelf vormde, of oudere data), dan telt het strengste: niemands keuze wordt genegeerd.
                MaxGroupSize: memberEnrollments.Min(e => e.MaxGroupSize),
                Preferences: groupPrefs));

            foreach (var e in memberEnrollments)
                groupedEnrollmentIds.Add(e.Id);
        }

        foreach (var enrollment in activeEnrollments.Where(e =>
            !groupedEnrollmentIds.Contains(e.Id) && !lockedEnrollmentIds.Contains(e.Id)))
        {
            var prefs = prefsByEnrollment.GetValueOrDefault(enrollment.Id, new());
            units.Add(new EnrollmentUnit(
                Id: enrollment.Id,
                IsGroup: false,
                GroupId: null,
                EnrollmentIds: [enrollment.Id],
                StudentNames: [enrollment.StudentName],
                Size: 1,
                MaxGroupSize: enrollment.MaxGroupSize,
                Preferences: prefs));
        }

        return (units, groupedEnrollmentIds);
    }

    public static List<PlanningConflictDto> BuildConflicts(
        IReadOnlyList<Enrollment> activeEnrollments,
        IReadOnlyList<ScheduleAssignment> assignments,
        IReadOnlyList<WeeklyTemplateEntry> slots,
        Dictionary<Guid, Dictionary<Guid, SlotPreference>> prefsByEnrollment,
        DateOnly? ageReferenceDate = null)
    {
        var conflicts = new List<PlanningConflictDto>();

        // 0. Staat al op een tijdslot waarvan de leeftijdsgrenzen niet (meer) passen, bv. na het aanpassen van het slot
        //    of de geboortedatum. Wordt niet stilzwijgend aangepast: de admin ziet het hier.
        if (ageReferenceDate is DateOnly referenceDate)
        {
            Dictionary<Guid, WeeklyTemplateEntry> slotsById = slots.ToDictionary(s => s.Id);
            foreach (ScheduleAssignment assignment in assignments.Where(a => a.Status != ScheduleAssignmentStatus.Declined))
            {
                if (!slotsById.TryGetValue(assignment.WeeklyTemplateEntryId, out WeeklyTemplateEntry? slot)) continue;
                if (slot.MinAge is null && slot.MaxAge is null) continue;

                foreach (Enrollment person in SlotAgeChecks.ParticipantsOf(assignment))
                {
                    if (SlotAgeChecks.Fits(slot, person.DateOfBirth, referenceDate)) continue;
                    conflicts.Add(new PlanningConflictDto
                    {
                        EnrollmentId = person.Id,
                        Type = "age_outside_slot",
                        Message = $"{person.StudentName} ({SlotAgeChecks.AgeOn(person.DateOfBirth, referenceDate)} jaar) staat op een tijdslot voor {SlotAgeRules.Describe(slot.MinAge, slot.MaxAge)}.",
                    });
                }
            }
        }

        var assignedEnrollmentIds = assignments
            .Where(a => a.Status != ScheduleAssignmentStatus.Declined)
            .SelectMany(a => a.EnrollmentGroup is not null
                ? a.EnrollmentGroup.Members.Select(m => m.Id)
                : a.EnrollmentId.HasValue ? [a.EnrollmentId.Value] : Array.Empty<Guid>())
            .ToHashSet();

        // 1. No viable slot — unassigned + every slot is Unavailable (or missing from prefs)
        foreach (var enrollment in activeEnrollments)
        {
            if (assignedEnrollmentIds.Contains(enrollment.Id)) continue;

            var prefs = prefsByEnrollment.GetValueOrDefault(enrollment.Id, new());
            bool hasViable = slots.Any(s =>
                prefs.TryGetValue(s.Id, out var p) &&
                (p == SlotPreference.Preferred || p == SlotPreference.Available));

            if (!hasViable)
                conflicts.Add(new PlanningConflictDto
                {
                    EnrollmentId = enrollment.Id,
                    Type = "no_viable_slot",
                    Message = $"{enrollment.StudentName} heeft geen beschikbaar tijdslot.",
                });
        }

        // 2. Oversubscribed slot — assigned count exceeds MaxStudents
        foreach (var slot in slots)
        {
            var count = assignments
                .Where(a => a.WeeklyTemplateEntryId == slot.Id)
                .Sum(GetEffectiveAssignmentSize);

            if (count > slot.MaxStudents)
                conflicts.Add(new PlanningConflictDto
                {
                    TimeSlotId = slot.Id,
                    Type = "oversubscribed",
                    Message = $"Tijdslot overboekt ({count}/{slot.MaxStudents}).",
                });
        }

        return conflicts;
    }

    public static int GetEffectiveAssignmentSize(ScheduleAssignment assignment)
    {
        if (assignment.Status == ScheduleAssignmentStatus.Declined)
            return 0;

        if (assignment.EnrollmentGroup is not null)
            return assignment.EnrollmentGroup.Members.Count(IsActiveEnrollment);

        return assignment.Enrollment is not null && IsActiveEnrollment(assignment.Enrollment)
            ? 1
            : 0;
    }

    /// <summary>
    /// Het strengste maximum van wie in deze toewijzing zit (een groep telt als één: het kleinste van haar leden).
    /// <see cref="int.MaxValue"/> als er niemand actief in zit (bv. een geweigerde toewijzing).
    /// </summary>
    public static int GetAssignmentMaxGroupSize(ScheduleAssignment assignment)
    {
        if (assignment.Status == ScheduleAssignmentStatus.Declined)
            return int.MaxValue;

        if (assignment.EnrollmentGroup is not null)
        {
            List<int> maxima = assignment.EnrollmentGroup.Members
                .Where(IsActiveEnrollment)
                .Select(m => m.MaxGroupSize)
                .ToList();
            return maxima.Count > 0 ? Math.Max(GroupSizeRules.Effective(maxima.Min()), maxima.Count) : int.MaxValue;
        }

        return assignment.Enrollment is not null && IsActiveEnrollment(assignment.Enrollment)
            ? Math.Max(GroupSizeRules.Effective(assignment.Enrollment.MaxGroupSize), 1)
            : int.MaxValue;
    }

    private static bool IsActiveEnrollment(Enrollment enrollment)
        => enrollment.Status is EnrollmentStatus.Confirmed
            or EnrollmentStatus.Pending
            or EnrollmentStatus.PendingPayment;

    private static Dictionary<Guid, SlotPreference> IntersectPreferences(
        List<Dictionary<Guid, SlotPreference>> memberPrefs)
    {
        if (memberPrefs.Count == 0) return new();
        if (memberPrefs.Count == 1) return memberPrefs[0];

        var allSlotIds = memberPrefs.SelectMany(p => p.Keys).Distinct();
        var result = new Dictionary<Guid, SlotPreference>();

        foreach (var slotId in allSlotIds)
        {
            // Take worst preference among members (most restrictive).
            var worstPref = SlotPreference.Preferred;
            var allHave = true;

            foreach (var memberPref in memberPrefs)
            {
                if (!memberPref.TryGetValue(slotId, out var pref))
                {
                    allHave = false;
                    break;
                }

                if (pref == SlotPreference.Unavailable)
                {
                    worstPref = SlotPreference.Unavailable;
                    break;
                }

                if (pref == SlotPreference.Available && worstPref == SlotPreference.Preferred)
                    worstPref = SlotPreference.Available;
            }

            result[slotId] = allHave ? worstPref : SlotPreference.Unavailable;
        }

        return result;
    }
}

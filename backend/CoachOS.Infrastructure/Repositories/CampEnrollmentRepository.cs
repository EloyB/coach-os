using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Interfaces;
using CoachOS.Domain.Models;
using CoachOS.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CoachOS.Infrastructure.Repositories;

public class CampEnrollmentRepository(ApplicationDbContext context) : ICampEnrollmentRepository
{
    public async Task<CampEnrollment?> GetByIdAsync(
        Guid id, Guid organizationId, CancellationToken ct = default)
    {
        return await context.CampEnrollments
            .FirstOrDefaultAsync(e => e.Id == id && e.OrganizationId == organizationId, ct);
    }

    public async Task<CampEnrollment?> GetByIdWithGroupAsync(Guid id, CancellationToken ct = default)
    {
        // Publieke webhook-context heeft geen tenant; tracked omdat de caller zowel
        // het betaalbedrag leest als de status muteert.
        return await context.CampEnrollments
            .IgnoreQueryFilters()
            .Include(e => e.Group!)
                .ThenInclude(g => g.Members)
            .Include(e => e.Days)
            .Include(e => e.Camp)
                .ThenInclude(c => c!.Days)
            .FirstOrDefaultAsync(e => e.Id == id, ct);
    }

    public async Task<int> CountActiveByCampAsync(Guid campId, CancellationToken ct = default)
    {
        return await context.CampEnrollments
            .AsNoTracking()
            .CountAsync(e =>
                e.CampId == campId &&
                (e.Status == EnrollmentStatus.Pending || e.Status == EnrollmentStatus.Confirmed || e.Status == EnrollmentStatus.PendingPayment), ct);
    }

    public async Task<Dictionary<(Guid CampDayId, CampDayPart Part), int>> CountActivePerDayPartAsync(
        Guid campId, CancellationToken ct = default)
    {
        List<DayPartRow> rows = await context.CampEnrollmentDays
            .AsNoTracking()
            .Where(d => d.CampEnrollment.CampId == campId
                && (d.CampEnrollment.Status == EnrollmentStatus.Pending
                    || d.CampEnrollment.Status == EnrollmentStatus.Confirmed
                    || d.CampEnrollment.Status == EnrollmentStatus.PendingPayment))
            .Select(d => new DayPartRow(d.CampDayId, d.Morning, d.Afternoon))
            .ToListAsync(ct);

        Dictionary<(Guid CampDayId, CampDayPart Part), int> counts = new();
        foreach (DayPartRow row in rows)
        {
            if (row.Morning)
                counts[(row.CampDayId, CampDayPart.Morning)] = counts.GetValueOrDefault((row.CampDayId, CampDayPart.Morning)) + 1;
            if (row.Afternoon)
                counts[(row.CampDayId, CampDayPart.Afternoon)] = counts.GetValueOrDefault((row.CampDayId, CampDayPart.Afternoon)) + 1;
        }
        return counts;
    }

    public async Task<Dictionary<Guid, int>> PeakPartCountByCampsAsync(
        IEnumerable<Guid> campIds, CancellationToken ct = default)
    {
        List<Guid> ids = campIds.ToList();
        List<CampPartRow> rows = await context.CampEnrollmentDays
            .AsNoTracking()
            .Where(d => ids.Contains(d.CampEnrollment.CampId)
                && (d.CampEnrollment.Status == EnrollmentStatus.Pending
                    || d.CampEnrollment.Status == EnrollmentStatus.Confirmed
                    || d.CampEnrollment.Status == EnrollmentStatus.PendingPayment))
            .Select(d => new CampPartRow(d.CampEnrollment.CampId, d.CampDayId, d.Morning, d.Afternoon))
            .ToListAsync(ct);

        Dictionary<(Guid CampId, Guid DayId, bool Morning), int> counts = new();
        foreach (CampPartRow row in rows)
        {
            if (row.Morning)
                counts[(row.CampId, row.DayId, true)] = counts.GetValueOrDefault((row.CampId, row.DayId, true)) + 1;
            if (row.Afternoon)
                counts[(row.CampId, row.DayId, false)] = counts.GetValueOrDefault((row.CampId, row.DayId, false)) + 1;
        }
        return counts.GroupBy(c => c.Key.CampId).ToDictionary(g => g.Key, g => g.Max(c => c.Value));
    }

    public async Task<Dictionary<Guid, int>> CountActiveByCampsAsync(
        IEnumerable<Guid> campIds, CancellationToken ct = default)
    {
        List<Guid> ids = campIds.ToList();
        return await context.CampEnrollments
            .AsNoTracking()
            .Where(e =>
                ids.Contains(e.CampId) &&
                (e.Status == EnrollmentStatus.Pending || e.Status == EnrollmentStatus.Confirmed || e.Status == EnrollmentStatus.PendingPayment))
            .GroupBy(e => e.CampId)
            .ToDictionaryAsync(g => g.Key, g => g.Count(), ct);
    }

    public async Task<bool> IsDuplicateAsync(
        Guid campId, string participantEmail, CancellationToken ct = default)
    {
        string normalized = participantEmail.Trim().ToLower();
        return await context.CampEnrollments
            .AsNoTracking()
            .AnyAsync(e =>
                e.CampId == campId &&
                e.ParticipantEmail.ToLower() == normalized &&
                (e.Status == EnrollmentStatus.Confirmed || e.Status == EnrollmentStatus.Pending || e.Status == EnrollmentStatus.PendingPayment), ct);
    }

    public async Task<bool> IsDuplicateExceptAsync(
        Guid campId, string participantEmail, Guid exceptEnrollmentId, CancellationToken ct = default)
    {
        string normalized = participantEmail.Trim().ToLower();
        return await context.CampEnrollments
            .AsNoTracking()
            .AnyAsync(e =>
                e.CampId == campId &&
                e.Id != exceptEnrollmentId &&
                e.ParticipantEmail.ToLower() == normalized &&
                (e.Status == EnrollmentStatus.Confirmed || e.Status == EnrollmentStatus.Pending || e.Status == EnrollmentStatus.PendingPayment), ct);
    }

    public async Task<CampEnrollment?> GetByIdWithResponsesAsync(
        Guid id, Guid organizationId, CancellationToken ct = default)
    {
        return await context.CampEnrollments
            .Include(e => e.FormResponses)
            .Include(e => e.Days)
            .FirstOrDefaultAsync(e => e.Id == id && e.OrganizationId == organizationId, ct);
    }

    public void RemoveFormResponse(CampFormResponse response)
    {
        context.CampFormResponses.Remove(response);
    }

    public void RemoveEnrollmentDays(IEnumerable<CampEnrollmentDay> days)
    {
        context.CampEnrollmentDays.RemoveRange(days);
    }

    public async Task<int> CountActiveByCampGroupsAsync(
        Guid campId, Guid organizationId, CancellationToken ct = default)
    {
        return await context.CampEnrollmentGroups
            .AsNoTracking()
            .CountAsync(g => g.CampId == campId && g.OrganizationId == organizationId, ct);
    }

    public async Task<List<CampEnrollment>> GetByCampWithResponsesAsync(
        Guid campId, Guid organizationId, CancellationToken ct = default)
    {
        return await context.CampEnrollments
            .AsNoTracking()
            .Include(e => e.FormResponses)
                .ThenInclude(r => r.CampFormField)
            .Include(e => e.Group)
            .Include(e => e.Days)
            .Include(e => e.AcceptedTermsVersion)
            .Where(e => e.CampId == campId && e.OrganizationId == organizationId)
            .OrderByDescending(e => e.EnrolledAt)
            .ToListAsync(ct);
    }

    public async Task<List<CampEnrollment>> GetActiveByCampAsync(
        Guid campId, Guid organizationId, CancellationToken ct = default)
        => await context.CampEnrollments
            .Where(e => e.CampId == campId && e.OrganizationId == organizationId
                && e.Status != EnrollmentStatus.Cancelled)
            .ToListAsync(ct);

    public async Task<CampEnrollmentGroup?> GetGroupWithMembersAsync(
        Guid groupId, Guid organizationId, CancellationToken ct = default)
    {
        return await context.CampEnrollmentGroups
            .Include(g => g.Members)
                .ThenInclude(m => m.Days)
            .FirstOrDefaultAsync(g => g.Id == groupId && g.OrganizationId == organizationId, ct);
    }

    public async Task<IReadOnlyList<StudentIdentityKey>> GetConfirmedStudentKeysAsync(
        Guid organizationId, DateTime fromUtc, DateTime toUtcExclusive, CancellationToken ct = default)
    {
        return await context.CampEnrollments
            .AsNoTracking()
            .Where(e => e.OrganizationId == organizationId
                && (e.Status == EnrollmentStatus.Confirmed || e.Status == EnrollmentStatus.PendingPayment)
                && e.AnonymizedAt == null
                && e.ActiveSince >= fromUtc && e.ActiveSince < toUtcExclusive)
            .Select(e => new StudentIdentityKey(
                e.ParticipantName.Trim().ToLower(),
                e.DateOfBirth,
                e.ParticipantEmail.Trim().ToLower(),
                null))
            .Distinct()
            .ToListAsync(ct);
    }

    public async Task AddAsync(CampEnrollment enrollment, CancellationToken ct = default)
    {
        await context.CampEnrollments.AddAsync(enrollment, ct);
    }

    public async Task AddGroupAsync(CampEnrollmentGroup group, CancellationToken ct = default)
    {
        await context.CampEnrollmentGroups.AddAsync(group, ct);
    }

    public async Task AddFormResponseAsync(CampFormResponse response, CancellationToken ct = default)
    {
        await context.CampFormResponses.AddAsync(response, ct);
    }

    private sealed record DayPartRow(Guid CampDayId, bool Morning, bool Afternoon);
    private sealed record CampPartRow(Guid CampId, Guid DayId, bool Morning, bool Afternoon);
}

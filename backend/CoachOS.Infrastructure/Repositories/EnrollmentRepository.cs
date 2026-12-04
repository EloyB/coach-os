using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Interfaces;
using CoachOS.Domain.Models;
using CoachOS.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CoachOS.Infrastructure.Repositories;

public class EnrollmentRepository(ApplicationDbContext context) : IEnrollmentRepository
{
    public async Task<Enrollment?> GetByIdAsync(
        Guid id, Guid organizationId, CancellationToken ct = default)
    {
        return await context.Enrollments
            .FirstOrDefaultAsync(e => e.Id == id && e.OrganizationId == organizationId, ct);
    }

    public async Task<Enrollment?> GetByIdWithGroupAsync(
        Guid id, Guid organizationId, CancellationToken ct = default)
    {
        return await context.Enrollments
            .Include(e => e.EnrollmentGroup)
                .ThenInclude(g => g!.Members)
            .FirstOrDefaultAsync(e => e.Id == id && e.OrganizationId == organizationId, ct);
    }

    public async Task<int> ReassignLessonLinkAsync(
        Guid fromLessonId, Guid toLessonId, CancellationToken ct = default)
    {
        DateTime now = DateTime.UtcNow;
        return await context.Enrollments
            .Where(e => e.LessonId == fromLessonId)
            .ExecuteUpdateAsync(s => s
                    .SetProperty(e => e.LessonId, toLessonId)
                    .SetProperty(e => e.UpdatedAt, now),
                ct);
    }

    public async Task<bool> AnyByLessonIdsAsync(
        IReadOnlyCollection<Guid> lessonIds, CancellationToken ct = default)
    {
        if (lessonIds.Count == 0)
            return false;

        return await context.Enrollments
            .AsNoTracking()
            .AnyAsync(e => e.LessonId != null && lessonIds.Contains(e.LessonId.Value), ct);
    }

    public async Task<List<Enrollment>> GetBySeriesAsync(
        Guid lessonSeriesId, Guid organizationId, CancellationToken ct = default)
    {
        return await context.Enrollments
            .AsNoTracking()
            .Include(e => e.FormResponses)
                .ThenInclude(r => r.FormField)
            .Include(e => e.AcceptedTermsVersion)
            .Where(e => e.LessonSerieId == lessonSeriesId && e.OrganizationId == organizationId)
            .OrderByDescending(e => e.EnrolledAt)
            .ToListAsync(ct);
    }

    public async Task<bool> IsDuplicateParticipantAsync(
        Guid lessonSeriesId, string contactEmail, string studentName,
        DateOnly? dateOfBirth, CancellationToken ct = default)
    {
        return await IsDuplicateParticipantQuery(
                lessonSeriesId, contactEmail, studentName, dateOfBirth)
            .AnyAsync(ct);
    }

    public async Task<bool> IsDuplicateParticipantExceptAsync(
        Guid lessonSeriesId, Guid excludedEnrollmentId, string contactEmail,
        string studentName, DateOnly? dateOfBirth, CancellationToken ct = default)
    {
        return await IsDuplicateParticipantQuery(
                lessonSeriesId, contactEmail, studentName, dateOfBirth)
            .Where(e => e.Id != excludedEnrollmentId)
            .AnyAsync(ct);
    }

    private IQueryable<Enrollment> IsDuplicateParticipantQuery(
        Guid lessonSeriesId, string contactEmail, string studentName, DateOnly? dateOfBirth)
    {
        if (dateOfBirth is null) return context.Enrollments.Where(_ => false);

        string normalizedEmail = contactEmail.Trim().ToLower();
        string normalizedName = studentName.Trim().ToLower();

        return context.Enrollments
            .AsNoTracking()
            .Where(e =>
                e.LessonSerieId == lessonSeriesId &&
                e.ContactEmail.ToLower() == normalizedEmail &&
                e.StudentName.ToLower() == normalizedName &&
                e.DateOfBirth == dateOfBirth &&
                (e.Status == EnrollmentStatus.Confirmed
                    || e.Status == EnrollmentStatus.Pending
                    || e.Status == EnrollmentStatus.PendingPayment));
    }

    public async Task<int> CountActiveBySeriesAsync(Guid lessonSeriesId, CancellationToken ct = default)
    {
        return await context.Enrollments
            .AsNoTracking()
            .CountAsync(e =>
                e.LessonSerieId == lessonSeriesId &&
                (e.Status == EnrollmentStatus.Confirmed || e.Status == EnrollmentStatus.Pending || e.Status == EnrollmentStatus.PendingPayment), ct);
    }

    public async Task<Dictionary<Guid, int>> CountActiveBySeriesIdsAsync(
        IEnumerable<Guid> seriesIds, CancellationToken ct = default)
    {
        List<Guid> ids = seriesIds.ToList();
        return await context.Enrollments
            .AsNoTracking()
            .Where(e =>
                e.LessonSerieId.HasValue &&
                ids.Contains(e.LessonSerieId.Value) &&
                (e.Status == EnrollmentStatus.Confirmed || e.Status == EnrollmentStatus.Pending || e.Status == EnrollmentStatus.PendingPayment))
            .GroupBy(e => e.LessonSerieId!.Value)
            .ToDictionaryAsync(g => g.Key, g => g.Count(), ct);
    }

    public async Task<int> CountActiveByOrganizationAsync(Guid organizationId, CancellationToken ct = default)
    {
        return await context.Enrollments
            .AsNoTracking()
            .CountAsync(e =>
                e.OrganizationId == organizationId &&
                (e.Status == EnrollmentStatus.Confirmed || e.Status == EnrollmentStatus.Pending || e.Status == EnrollmentStatus.PendingPayment), ct);
    }

    public async Task<IReadOnlyList<StudentIdentityKey>> GetConfirmedStudentKeysAsync(
        Guid organizationId, DateTime fromUtc, DateTime toUtcExclusive, CancellationToken ct = default)
    {
        return await context.Enrollments
            .AsNoTracking()
            .Where(e => e.OrganizationId == organizationId
                && (e.Status == EnrollmentStatus.Confirmed || e.Status == EnrollmentStatus.PendingPayment)
                && e.AnonymizedAt == null
                && e.ActiveSince >= fromUtc && e.ActiveSince < toUtcExclusive)
            .Select(e => new StudentIdentityKey(
                e.StudentName.Trim().ToLower(),
                e.DateOfBirth,
                e.StudentEmail == null ? null : e.StudentEmail.Trim().ToLower(),
                e.ContactEmail.Trim().ToLower()))
            .Distinct()
            .ToListAsync(ct);
    }

    public async Task AddAsync(Enrollment enrollment, CancellationToken ct = default)
    {
        await context.Enrollments.AddAsync(enrollment, ct);
    }

    public async Task AddFormResponseAsync(FormResponse response, CancellationToken ct = default)
    {
        await context.FormResponses.AddAsync(response, ct);
    }
}

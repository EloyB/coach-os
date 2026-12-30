using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Interfaces;
using CoachOS.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CoachOS.Infrastructure.Repositories;

public class CampRepository(ApplicationDbContext db) : ICampRepository
{
    public async Task<IReadOnlyList<Camp>> GetByOrganizationAsync(Guid organizationId, CancellationToken ct = default)
        => await db.Camps
            .AsNoTracking()
            .Include(c => c.Days)
            .Include(c => c.TennisClub)
            .Where(c => c.OrganizationId == organizationId && c.IsActive)
            .OrderByDescending(c => c.StartDate)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<CampDay>> GetDaysByOrganizationAsync(
        Guid organizationId, DateOnly from, DateOnly to, CancellationToken ct = default)
        => await db.CampDays
            .AsNoTracking()
            .Include(d => d.Camp)
                .ThenInclude(c => c.TennisClub)
            .Where(d => d.OrganizationId == organizationId
                && d.Date >= from && d.Date <= to
                && d.Camp.IsActive && d.Camp.CancelledAt == null)
            .OrderBy(d => d.Date)
            .ThenBy(d => d.MorningStart ?? d.AfternoonStart)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<CampDayTrainer>> GetTrainerDaysAsync(
        Guid trainerId, Guid organizationId, DateOnly from, DateOnly to, CancellationToken ct = default)
        => await db.CampDayTrainers
            .AsNoTracking()
            .Include(a => a.CampDay)
                .ThenInclude(d => d.Camp)
                    .ThenInclude(c => c.TennisClub)
            .Where(a => a.OrganizationId == organizationId
                && a.TrainerId == trainerId
                && a.CampDay.Date >= from && a.CampDay.Date <= to
                && a.CampDay.Camp.IsActive && a.CampDay.Camp.CancelledAt == null)
            .OrderBy(a => a.CampDay.Date)
            .ThenBy(a => a.StartTime)
            .ToListAsync(ct);

    public async Task<Camp?> GetByIdWithDetailsAsync(Guid id, Guid organizationId, CancellationToken ct = default)
        => await db.Camps
            .Include(c => c.Days).ThenInclude(d => d.TrainerAssignments)
            .Include(c => c.EnrollmentForm!).ThenInclude(f => f.Fields)
            .Include(c => c.TennisClub)
            .FirstOrDefaultAsync(c => c.Id == id && c.OrganizationId == organizationId && c.IsActive, ct);

    public async Task<Camp?> GetByIdPublicAsync(Guid id, CancellationToken ct = default)
        => await db.Camps
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Include(c => c.Days).ThenInclude(d => d.TrainerAssignments)
            .Include(c => c.TennisClub)
            .FirstOrDefaultAsync(c => c.Id == id && c.IsActive, ct);

    public async Task<bool> ExistsAsync(Guid id, Guid organizationId, CancellationToken ct = default)
        => await db.Camps.AnyAsync(c => c.Id == id && c.OrganizationId == organizationId && c.IsActive, ct);

    public async Task AddAsync(Camp camp, CancellationToken ct = default)
        => await db.Camps.AddAsync(camp, ct);

    public void Remove(Camp camp) => db.Camps.Remove(camp);

    public void RemoveDays(IEnumerable<CampDay> days)
    {
        List<CampDay> dayList = days.ToList();
        db.CampDayTrainers.RemoveRange(dayList.SelectMany(d => d.TrainerAssignments));
        db.CampDays.RemoveRange(dayList);
    }

    public void RemoveDayTrainers(IEnumerable<CampDayTrainer> trainers) => db.CampDayTrainers.RemoveRange(trainers);

    public async Task<bool> DayHasEnrollmentsAsync(Guid campDayId, CancellationToken ct = default)
        => await db.CampEnrollmentDays.AnyAsync(d => d.CampDayId == campDayId, ct);

    public async Task<bool> AnyEnrollmentUsesPartAsync(Guid campDayId, CampDayPart part, CancellationToken ct = default)
        => await db.CampEnrollmentDays.AnyAsync(
            d => d.CampDayId == campDayId && (part == CampDayPart.Morning ? d.Morning : d.Afternoon), ct);

    public async Task<bool> AnyHalfDayEnrollmentAsync(Guid campId, CancellationToken ct = default)
        => await db.CampEnrollmentDays.AnyAsync(
            d => d.CampDay.CampId == campId
                && (d.Morning != d.CampDay.MorningStart.HasValue
                    || d.Afternoon != d.CampDay.AfternoonStart.HasValue), ct);
}

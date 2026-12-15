using CoachOS.Domain.Entities;
using CoachOS.Domain.Enums;
using CoachOS.Domain.Interfaces;
using CoachOS.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace CoachOS.Infrastructure.Repositories;

public class LessonSeriePriceRepository(ApplicationDbContext context) : ILessonSeriePriceRepository
{
    public async Task<IReadOnlyList<LessonSeriePrice>> GetBySeriesAsync(
        Guid lessonSerieId, Guid organizationId, CancellationToken ct = default)
    {
        return await context.LessonSeriePrices
            .AsNoTracking()
            .Where(p => p.LessonSerieId == lessonSerieId && p.OrganizationId == organizationId)
            .OrderBy(p => p.SortOrder)
            .ThenBy(p => p.Label)
            .ToListAsync(ct);
    }

    public async Task<IReadOnlyList<LessonSeriePrice>> GetBySeriesPublicAsync(
        Guid lessonSerieId, CancellationToken ct = default)
    {
        return await context.LessonSeriePrices
            .AsNoTracking()
            .Where(p => p.LessonSerieId == lessonSerieId)
            .OrderBy(p => p.SortOrder)
            .ThenBy(p => p.Label)
            .ToListAsync(ct);
    }

    public Task<bool> IsAnyInUseAsync(
        IReadOnlyCollection<Guid> priceOptionIds, Guid organizationId, CancellationToken ct = default)
        => context.Enrollments.AnyAsync(e => e.OrganizationId == organizationId
            && e.Status != EnrollmentStatus.Cancelled
            && e.SelectedPriceOptionId != null
            && priceOptionIds.Contains(e.SelectedPriceOptionId.Value), ct);

    public async Task ReplaceForSeriesAsync(
        Guid lessonSerieId, Guid organizationId, IEnumerable<LessonSeriePrice> prices,
        CancellationToken ct = default)
    {
        List<LessonSeriePrice> existing = await context.LessonSeriePrices
            .Where(p => p.LessonSerieId == lessonSerieId && p.OrganizationId == organizationId)
            .ToListAsync(ct);

        var byId = existing.ToDictionary(p => p.Id);
        foreach (var price in prices)
        {
            if (!byId.Remove(price.Id, out var current))
            {
                await context.LessonSeriePrices.AddAsync(price, ct);
                continue;
            }

            current.Label = price.Label;
            current.Description = price.Description;
            current.TotalPrice = price.TotalPrice;
            current.SortOrder = price.SortOrder;
            current.ReusableKey = price.ReusableKey;
            current.IsPublic = price.IsPublic;
            current.UpdatedAt = DateTime.UtcNow;
        }

        context.LessonSeriePrices.RemoveRange(byId.Values);
    }
}

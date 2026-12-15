using CoachOS.Application.Abstractions;
using CoachOS.Application.Common;
using CoachOS.Application.LessonSerie.DTOs;
using CoachOS.Domain.Entities;
using CoachOS.Domain.Interfaces;
using CoachOS.Domain.Models;

using LessonSerieEntity = CoachOS.Domain.Entities.LessonSerie;

namespace CoachOS.Application.Pricing;

public class LessonSeriePricingService(
    ILessonSerieRepository lessonSeries,
    ILessonSeriePriceRepository prices,
    IUnitOfWork unitOfWork,
    IRichTextSanitizer sanitizer) : ILessonSeriePricingService
{
    public async Task<Result<List<LessonSeriePriceDto>>> GetPricesAsync(
        Guid lessonSerieId, Guid organizationId, CancellationToken ct = default)
    {
        LessonSerieEntity? series = await lessonSeries.GetByIdAsync(lessonSerieId, organizationId, ct);
        if (series is null)
        {
            return Result<List<LessonSeriePriceDto>>.Fail(
                new Error(ErrorCodes.NotFound, "Lessenreeks niet gevonden."));
        }

        IReadOnlyList<LessonSeriePrice> rows = await prices.GetBySeriesAsync(lessonSerieId, organizationId, ct);
        return Result<List<LessonSeriePriceDto>>.Ok(rows.Select(ToDto).ToList());
    }

    public async Task<Result<List<LessonSeriePriceDto>>> SavePricesAsync(
        Guid lessonSerieId, Guid organizationId, SaveLessonSeriePricesRequest request,
        CancellationToken ct = default)
    {
        LessonSerieEntity? series = await lessonSeries.GetByIdAsync(lessonSerieId, organizationId, ct);
        if (series is null)
        {
            return Result<List<LessonSeriePriceDto>>.Fail(
                new Error(ErrorCodes.NotFound, "Lessenreeks niet gevonden."));
        }

        // Een Id telt enkel als het al bij deze reeks hoort, en maar één keer.
        var existing = await prices.GetBySeriesAsync(lessonSerieId, organizationId, ct);
        var unclaimed = existing.Select(p => p.Id).ToHashSet();

        List<LessonSeriePrice> rows = request.Prices
            .Select((p, index) => new LessonSeriePrice
            {
                Id = p.Id is Guid id && unclaimed.Remove(id) ? id : Guid.NewGuid(),
                OrganizationId = organizationId,
                LessonSerieId = lessonSerieId,
                Label = p.Label.Trim(),
                Description = sanitizer.CleanDescription(p.Description),
                TotalPrice = p.TotalPrice,
                SortOrder = p.SortOrder == 0 ? index : p.SortOrder,
                ReusableKey = string.IsNullOrWhiteSpace(p.ReusableKey) ? null : p.ReusableKey.Trim(),
                IsPublic = p.IsPublic,
            }).ToList();

        if (rows.Any(r => r.Description?.Length > RichTextDescription.MaxPriceLength))
            return Result<List<LessonSeriePriceDto>>.Fail(RichTextDescription.TooLong);

        // Wat overblijft verdwijnt. Zolang er opties overblijven, faalt de prijsberekening op een verwijderde
        // keuze; een volledig lege lijst valt terug op de standaardprijs en mag dus wel.
        if (rows.Count > 0 && unclaimed.Count > 0 && await prices.IsAnyInUseAsync(unclaimed, organizationId, ct))
        {
            return Result<List<LessonSeriePriceDto>>.Fail(new Error(ErrorCodes.Conflict,
                "Een prijsoptie die al aan een inschrijving gekoppeld is, kan niet verwijderd worden. Zet ze op alleen voor beheerder."));
        }

        await prices.ReplaceForSeriesAsync(lessonSerieId, organizationId, rows, ct);
        await unitOfWork.SaveChangesAsync(ct);

        IReadOnlyList<LessonSeriePrice> saved = await prices.GetBySeriesAsync(lessonSerieId, organizationId, ct);
        return Result<List<LessonSeriePriceDto>>.Ok(saved.Select(ToDto).ToList());
    }

    public static LessonSeriePriceDto ToDto(LessonSeriePrice p) => new()
    {
        Id = p.Id,
        Label = string.IsNullOrWhiteSpace(p.Label) ? "Prijsoptie" : p.Label,
        Description = p.Description,
        TotalPrice = p.TotalPrice,
        SortOrder = p.SortOrder,
        ReusableKey = p.ReusableKey,
        IsPublic = p.IsPublic,
    };
}

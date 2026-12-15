using CoachOS.Domain.Entities;

namespace CoachOS.Domain.Interfaces;

public interface ILessonSeriePriceRepository
{
    /// <summary>Alle prijscellen van een reeks, org-gefilterd.</summary>
    Task<IReadOnlyList<LessonSeriePrice>> GetBySeriesAsync(
        Guid lessonSerieId, Guid organizationId, CancellationToken ct = default);

    /// <summary>
    /// Prijscellen zonder org-filter, voor gebruik in publieke/token-flows waar geen
    /// ingelogde organisatie beschikbaar is (bv. de student-bevestigingspagina).
    /// </summary>
    Task<IReadOnlyList<LessonSeriePrice>> GetBySeriesPublicAsync(
        Guid lessonSerieId, CancellationToken ct = default);

    /// <summary>Heeft een niet-geannuleerde inschrijving een van deze opties gekozen?</summary>
    Task<bool> IsAnyInUseAsync(
        IReadOnlyCollection<Guid> priceOptionIds, Guid organizationId, CancellationToken ct = default);

    /// <summary>
    /// Maakt de opties van een reeks gelijk aan de lijst: bestaande Id's worden bijgewerkt, onbekende
    /// toegevoegd en ontbrekende verwijderd. Bewaart niet zelf.
    /// </summary>
    Task ReplaceForSeriesAsync(
        Guid lessonSerieId, Guid organizationId, IEnumerable<LessonSeriePrice> prices,
        CancellationToken ct = default);
}

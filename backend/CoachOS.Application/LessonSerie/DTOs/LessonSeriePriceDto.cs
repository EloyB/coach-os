namespace CoachOS.Application.LessonSerie.DTOs;

public record LessonSeriePriceDto
{
    public Guid Id { get; init; }
    public string Label { get; init; } = string.Empty;
    public string? Description { get; init; }
    public decimal TotalPrice { get; init; }
    public int SortOrder { get; init; }
    public string? ReusableKey { get; init; }
    public bool IsPublic { get; init; } = true;
}

public record LessonSeriePriceRequest
{
    /// <summary>Gevuld = bestaande optie bijwerken (inschrijvingen blijven eraan hangen), leeg = nieuwe optie.</summary>
    public Guid? Id { get; init; }
    public string Label { get; init; } = string.Empty;
    public string? Description { get; init; }
    public decimal TotalPrice { get; init; }
    public int SortOrder { get; init; }
    public string? ReusableKey { get; init; }
    public bool IsPublic { get; init; } = true;
}

/// <summary>
/// Vervangt alle prijsopties van een reeks. Een lege lijst wist de opties, waarna
/// de reeks terugvalt op het legacy prijsveld.
/// </summary>
public record SaveLessonSeriePricesRequest
{
    public List<LessonSeriePriceRequest> Prices { get; init; } = new();
}

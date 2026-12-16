using CoachOS.Application.OrganizationTerms.DTOs;

namespace CoachOS.Application.Enrollments.DTOs;

public class LessonSerieEnrollmentDto
{
    public Guid Id { get; set; }
    public string StudentName { get; set; } = string.Empty;
    public string? StudentEmail { get; set; }
    public string? StudentPhone { get; set; }

    /// <summary>Adres waar de communicatie voor deze inschrijving heen gaat.</summary>
    public string ContactEmail { get; set; } = string.Empty;

    /// <summary>False = communicatie loopt via de contactpersoon van de groep.</summary>
    public bool HasOwnEmail { get; set; }
    public string Status { get; set; } = string.Empty;
    public DateTime EnrolledAt { get; set; }
    public string? Notes { get; set; }

    /// <summary>Geboortedatum als yyyy-MM-dd, null voor inschrijvingen van vóór deze feature.</summary>
    public string? DateOfBirth { get; set; }

    /// <summary>1 = volwassenen, 2 = jeugd, null = onbekend.</summary>
    public int? Category { get; set; }

    public string? CategoryLabel { get; set; }

    /// <summary>Null = solo-inschrijving; anders de groep waartoe deze inschrijving hoort.</summary>
    public Guid? EnrollmentGroupId { get; set; }

    /// <summary>True als deze inschrijving de groepsleider is (draagt de gedeelde betaling).</summary>
    public bool IsGroupLeader { get; set; }

    /// <summary>Maximum aantal personen waarmee deze inschrijving (of groep) in één tijdslot wil zitten.</summary>
    public int MaxGroupSize { get; set; }

    /// <summary>Gekozen prijsoptie (null = geen optie/legacy prijs). Voor de aanpas-dialog.</summary>
    public Guid? SelectedPriceOptionId { get; set; }

    /// <summary>
    /// Betaalmethode van de eigen (laatste) betaling: "Online" of "Cash", of null als
    /// deze inschrijving nog geen eigen betaling heeft. Bij per-lid cash-betalingen
    /// heeft elk groepslid een eigen methode; bij een online-groep enkel de leider.
    /// </summary>
    public string? PaymentMethod { get; set; }

    /// <summary>
    /// Status van de eigen (laatste) betaling: "Pending", "Paid", ..., of null zonder
    /// eigen betaling. Voedt de per-lid- en hele-groep-markeerknoppen.
    /// </summary>
    public string? PaymentStatus { get; set; }

    /// <summary>Bedrag van de eigen (laatste) betaling; bij een online-groep het groepstotaal.</summary>
    public decimal? PaymentAmount { get; set; }

    /// <summary>Tijdstip waarop de eigen (laatste) betaling betaald werd, of null.</summary>
    public DateTime? PaidAt { get; set; }

    /// <summary>Mollie-referentie (tr_...) om de betaling in het Mollie-dashboard terug te vinden.</summary>
    public string? MolliePaymentId { get; set; }

    /// <summary>
    /// True als deze inschrijving (of haar groep) een aangeboden lesmoment heeft dat nog
    /// op bevestiging van de leerling wacht. "Markeer als betaald" bevestigt het dan
    /// namens de leerling, ook al bestaat er nog geen betaling.
    /// </summary>
    public bool IsAwaitingConfirmation { get; set; }

    /// <summary>Aanvaarde algemene voorwaarden van de organisatie; null als er niets aanvaard is.</summary>
    public AcceptedTermsDto? AcceptedTerms { get; set; }

    public List<EnrollmentResponseItemDto> FormResponses { get; set; } = new();
}

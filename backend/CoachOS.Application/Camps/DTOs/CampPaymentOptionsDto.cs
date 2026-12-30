namespace CoachOS.Application.Camps.DTOs;

/// <summary>
/// Betaalopties voor een kamp, getoond op de publieke betaalpagina. <see cref="Price"/>
/// is de prijs per deelnemer; <see cref="OnlineAvailable"/> is true wanneer het kamp online betalen
/// aanbiedt en de organisatie aan Mollie gekoppeld is; <see cref="ManualAvailable"/> is true wanneer het kamp
/// overschrijving/cash aanbiedt.
/// </summary>
public record CampPaymentOptionsDto(decimal Price, bool OnlineAvailable, bool ManualAvailable = true);

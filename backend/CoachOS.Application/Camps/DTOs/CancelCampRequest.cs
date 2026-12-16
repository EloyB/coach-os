namespace CoachOS.Application.Camps.DTOs;

/// <summary>Kamp annuleren; de reden komt in de annulatiemail naar de deelnemers.</summary>
public record CancelCampRequest(string? Reason);

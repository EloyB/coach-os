using System.Globalization;
using System.Text.RegularExpressions;
using CoachOS.Application.Camps.DTOs;
using FluentValidation;

namespace CoachOS.Application.Camps.Validators;

/// <summary>
/// Mirror van <see cref="CreateCampRequestValidator"/>: zelfde regels, maar voor
/// het Update-contract waar <c>IsActive</c> vrij is (geen aparte validatie nodig).
/// </summary>
public class UpdateCampRequestValidator : AbstractValidator<UpdateCampRequest>
{
    private static readonly Regex TimePattern = new(@"^([01]\d|2[0-3]):[0-5]\d$", RegexOptions.Compiled);
    private const string DateFormat = "yyyy-MM-dd";

    public UpdateCampRequestValidator()
    {
        // Ruime grens op de ruwe invoer; de echte limiet geldt na het saneren (CampService).
        RuleFor(x => x.Description)
            .MaximumLength(20_000).WithMessage("De omschrijving is te lang.");

        RuleFor(x => x.Name)
            .NotEmpty().WithMessage("Naam is verplicht")
            .MaximumLength(200).WithMessage("Naam mag maximaal 200 karakters zijn");

        RuleFor(x => x.TennisClubId)
            .NotEmpty().WithMessage("Club is verplicht");

        RuleFor(x => x.Price)
            .GreaterThanOrEqualTo(0m).WithMessage("Prijs mag niet negatief zijn");

        RuleFor(x => x.Prices)
            .Must(p => p is null || p.Count <= SaveCampPriceRequestValidator.MaxPrices)
            .WithMessage($"Een kamp heeft maximaal {SaveCampPriceRequestValidator.MaxPrices} prijsopties");
        RuleForEach(x => x.Prices).SetValidator(new SaveCampPriceRequestValidator());

        RuleFor(x => x.StartDate)
            .Must(BeValidDate).WithMessage("Ongeldige startdatum (yyyy-MM-dd)");

        RuleFor(x => x.EndDate)
            .Must(BeValidDate).WithMessage("Ongeldige einddatum (yyyy-MM-dd)");

        RuleFor(x => x)
            .Must(x => ParseDate(x.EndDate) >= ParseDate(x.StartDate))
            .WithMessage("Einddatum moet op of na de startdatum liggen")
            .When(x => BeValidDate(x.StartDate) && BeValidDate(x.EndDate));

        RuleFor(x => x)
            .Must(x => x.AcceptOnlinePayment != false || x.AcceptManualPayment != false)
            .WithMessage("Kies minstens één betaalmethode")
            .OverridePropertyName(nameof(CreateCampRequest.AcceptManualPayment));

        RuleFor(x => x.Days)
            .NotEmpty().WithMessage("Een kamp heeft minstens één dag nodig");

        RuleForEach(x => x.Days).ChildRules(day =>
        {
            day.RuleFor(d => d.Date).Must(BeValidDate).WithMessage("Ongeldige datum (yyyy-MM-dd)");
            day.RuleFor(d => d.StartTime).Must(BeValidTime).WithMessage("Ongeldige starttijd (HH:mm)");
            day.RuleFor(d => d.EndTime).Must(BeValidTime).WithMessage("Ongeldige eindtijd (HH:mm)");
            day.RuleFor(d => d)
                .Must(d => string.Compare(d.EndTime, d.StartTime, StringComparison.Ordinal) > 0)
                .WithMessage("Eindtijd moet na starttijd zijn")
                .When(d => BeValidTime(d.StartTime) && BeValidTime(d.EndTime));

            day.RuleForEach(d => d.Trainers)
                .Must(trainer => string.Compare(trainer.EndTime, trainer.StartTime, StringComparison.Ordinal) > 0)
                .WithMessage("Eindtijd van een shift moet na de starttijd liggen");

            day.RuleFor(d => d.Trainers)
                .Must(trainers => !CampShiftRules.HasOverlappingShifts(trainers))
                .WithMessage(CampShiftRules.OverlapMessage)
                .When(d => d.Trainers.All(t => BeValidTime(t.StartTime) && BeValidTime(t.EndTime)));
        });
    }

    private static bool BeValidTime(string? t) => t is not null && TimePattern.IsMatch(t);
    private static bool BeValidDate(string? d) =>
        d is not null && DateOnly.TryParseExact(d, DateFormat, CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
    private static DateOnly ParseDate(string d) => DateOnly.ParseExact(d, DateFormat, CultureInfo.InvariantCulture);
}

using CoachOS.Application.AgeGroups.DTOs;
using CoachOS.Domain.Entities;
using FluentValidation;

namespace CoachOS.Application.AgeGroups.Validators;

public class SaveAgeGroupsRequestValidator : AbstractValidator<SaveAgeGroupsRequest>
{
    public const int MaxGroups = 12;
    public const int MaxNameLength = 40;
    public const int MaxAgeValue = 99;

    public SaveAgeGroupsRequestValidator()
    {
        RuleFor(r => r.Groups).NotNull().WithMessage("Geef de leeftijdsgroepen mee.");

        RuleFor(r => r.Groups.Count).LessThanOrEqualTo(MaxGroups)
            .When(r => r.Groups is not null)
            .WithMessage($"Je kunt maximaal {MaxGroups} leeftijdsgroepen maken.");

        RuleForEach(r => r.Groups).SetValidator(new AgeGroupDtoValidator()).When(r => r.Groups is not null);

        RuleFor(r => r.Groups)
            .Must(g => g.Select(x => x.Name.Trim().ToLowerInvariant()).Distinct().Count() == g.Count)
            .When(r => r.Groups is not null && r.Groups.All(g => g.Name is not null))
            .WithMessage("Elke leeftijdsgroep heeft een eigen naam.");

        RuleFor(r => r.Groups)
            .Must(g => g.Select(x => (x.MinAge, x.MaxAge)).Distinct().Count() == g.Count)
            .When(r => r.Groups is not null)
            .WithMessage("Twee leeftijdsgroepen kunnen niet dezelfde leeftijden hebben.");
    }
}

public class AgeGroupDtoValidator : AbstractValidator<AgeGroupDto>
{
    public AgeGroupDtoValidator()
    {
        RuleFor(g => g.Name).NotEmpty().WithMessage("Geef de groep een naam.")
            .MaximumLength(SaveAgeGroupsRequestValidator.MaxNameLength).WithMessage("De naam is te lang.");

        RuleFor(g => g).Must(g => g.MinAge is not null || g.MaxAge is not null)
            .WithMessage("Vul minstens één leeftijd in.");

        RuleFor(g => g.MinAge).InclusiveBetween(0, SaveAgeGroupsRequestValidator.MaxAgeValue)
            .When(g => g.MinAge is not null).WithMessage("Kies een leeftijd tussen 0 en 99.");
        RuleFor(g => g.MaxAge).InclusiveBetween(0, SaveAgeGroupsRequestValidator.MaxAgeValue)
            .When(g => g.MaxAge is not null).WithMessage("Kies een leeftijd tussen 0 en 99.");

        RuleFor(g => g).Must(g => g.MinAge <= g.MaxAge)
            .When(g => g.MinAge is not null && g.MaxAge is not null)
            .WithMessage("Vanaf mag niet hoger zijn dan tot en met.");

        RuleFor(g => g.Color).Must(c => c is not null && AgeGroupColors.All.Contains(c))
            .WithMessage("Kies een kleur uit de lijst.");
    }
}

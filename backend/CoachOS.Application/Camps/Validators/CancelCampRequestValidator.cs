using CoachOS.Application.Camps.DTOs;
using FluentValidation;

namespace CoachOS.Application.Camps.Validators;

public class CancelCampRequestValidator : AbstractValidator<CancelCampRequest>
{
    public CancelCampRequestValidator()
    {
        RuleFor(x => x.Reason)
            .MaximumLength(500).WithMessage("De reden mag maximaal 500 tekens zijn.");
    }
}
